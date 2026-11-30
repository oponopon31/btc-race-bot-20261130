// BTC race bot: two-clock trend rider with sliced entries and exits.
//
// The idea, in one paragraph: on 1-minute bars the noise is bigger than the
// cost of a round trip, so this bot only trades when a trend is confirmed —
// and it confirms the trend on two clocks at once. A fast pair (5-bar and
// 15-bar moving averages of the close) catches a rally early, a slow pair
// (21-bar and 60-bar) confirms it is real, and the bot buys when either
// pair says up and sells only when both pairs say down. That union keeps it
// in the big moves and out of the chop: either clock alone whipsaws, the two
// together do not. A full-size order would pay about 15 bps of pool impact
// on top of the 6 bps of fee and slippage, so the bot never trades at full
// size: it builds the position $100 at a time and unwinds it $100 at a
// time, one slice per bar, which cuts the impact per fill to under 2 bps.
// While it is building, it only adds a slice on a bar whose 5-minute return
// is flat or down, and the first slice waits for a pause the same way, so
// it buys the pauses inside a rally rather than chasing the spikes. It banks the ride at 2.0% above the entry close, and it quits
// on an 0.8% trailing stop below the highest close since entry.
//
// Why these numbers: the dev window's money sits in two multi-hour rallies
// of 180-220 bps, and a 30-minute return predicts the next 30 minutes
// (correlation about +0.15) while 3-15 minute returns do not, so the edge
// is slow momentum, not fast scalping. The 5/15 pair fires first and the
// 21/60 pair confirms; the 20 bps band is wide enough to ignore 1-minute
// noise (about 7 bps) and narrow enough to catch the rallies. The $100
// slice is the sweet spot between impact (about 1.5 bps a fill) and the
// ten bars it takes to build the full $1,000. The same shape stays
// profitable across its whole neighbourhood on the dev window (in a tight
// sweep of 243 nearby settings the median is about +$21, every setting
// stays profitable, and 72% clear +$18), so the result does not hinge on
// one lucky tuning.
//
// Determinism: the bot keeps only the closes it has seen and derives every
// decision from them in float64. It reads no clock, no environment, no
// random source and no file, so two runs on the same bars send the same
// orders. Orders decided on a bar fill at the next bar's open; a rejected
// order is simply re-decided on the next bar while its signal still holds.
//
// Wire: the harness speaks agent-fun/bars-replay/v1, one JSON line per
// minute on stdin, one reply per batch on stdout. The vendor shim below
// owns that wire; this file only decides the orders.

import { runBars, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

/** Fast pair: bars in the fast and slow moving averages of the close. */
const FAST1_BARS = 5;
const SLOW1_BARS = 15;
/** Slow pair: bars in the fast and slow moving averages of the close. */
const FAST2_BARS = 21;
const SLOW2_BARS = 60;
/** A pair says up when its fast average sits at least this far above its slow one. */
const BAND = 0.002;
/** Trailing stop: sell when the close drops this far below the peak since entry. */
const STOP = 0.008;
/** Take profit: sell when the close rises this far above the entry close. */
const TAKE_PROFIT = 0.02;
/** One slice of the position, in USDC, bought or sold per bar. */
const SLICE_USDC = 100;
/** Slippage cap on every order, measured from the latest close. */
const MAX_SLIPPAGE_BPS = 200;

const SYMBOL = 'CBBTC';
/** Quote units per USDC (6 decimals). */
const QUOTE_PER_USDC = 1_000_000n;
/** One slice, in quote units. */
const SLICE_QUOTE = BigInt(SLICE_USDC) * QUOTE_PER_USDC;

type Mode = 'flat' | 'accumulating' | 'holding' | 'distributing';

/** The closes seen so far, in USDC, oldest first. */
const closes: number[] = [];
/** What the bot is doing with the position right now. */
let mode: Mode = 'flat';
/** Highest close since the current position was opened (0 while flat). */
let peakSinceEntry = 0;
/** Close at which the current position was opened (0 while flat). */
let entryClose = 0;

/** Mean of the last `span` closes. Callers only call it once that many exist. */
function movingAverage(span: number): number {
  let sum = 0;
  for (let i = closes.length - span; i < closes.length; i++) sum += closes[i];
  return sum / span;
}

await runBars({
  onBatch(state, batch) {
    // Warm-up batches cannot trade: any order decided on one is rejected.
    if (state.warmingUp) return [];
    // A batch with no fresh bar for the symbol (a gap minute) adds nothing
    // to the averages: the stale close must not count twice.
    if (!batch.bars.some((bar) => bar.symbol === SYMBOL)) return [];
    const closeRaw = state.close(SYMBOL);
    if (closeRaw === null) return [];
    const symbol = state.symbols.get(SYMBOL);
    const scale = symbol === undefined ? 5 : symbol.price_scale;
    const close = Number(closeRaw) / 10 ** scale;
    closes.push(close);

    // Both pairs need their slow average behind them before any signal counts.
    if (closes.length <= SLOW2_BARS) return [];

    const fast1 = movingAverage(FAST1_BARS);
    const slow1 = movingAverage(SLOW1_BARS);
    const fast2 = movingAverage(FAST2_BARS);
    const slow2 = movingAverage(SLOW2_BARS);
    // Enter when either pair confirms the trend; exit only when both break.
    const trendUp = fast1 > slow1 * (1 + BAND) || fast2 > slow2 * (1 + BAND);
    const trendDown = fast1 < slow1 * (1 - BAND) && fast2 < slow2 * (1 - BAND);

    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;
    const positionValue = state.value(SYMBOL, qty);
    const equity = state.equity;

    if (mode === 'accumulating') {
      if (trendDown) {
        mode = 'distributing';
      } else {
        if (positionValue >= equity - QUOTE_PER_USDC) {
          mode = 'holding';
          return [];
        }
        // Only add a slice on a flat-or-down 5-minute bar: buy the pauses
        // inside a rally, never chase a 5-minute spike.
        if (closes.length >= 6 && Math.log(close / closes[closes.length - 6]) > 0) return [];
        const room = equity - positionValue;
        let spend = SLICE_QUOTE;
        if (room < spend) spend = room;
        if (state.cash < spend) spend = state.cash;
        if (spend < QUOTE_PER_USDC) return [];
        const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
    }

    if (mode === 'holding') {
      if (close > peakSinceEntry) peakSinceEntry = close;
      const stoppedOut = close < peakSinceEntry * (1 - STOP);
      const tookProfit = entryClose > 0 && close > entryClose * (1 + TAKE_PROFIT);
      if (trendDown || stoppedOut || tookProfit) {
        mode = 'distributing';
      } else {
        return [];
      }
    }

    if (mode === 'distributing') {
      if (qty === 0n) {
        mode = 'flat';
        peakSinceEntry = 0;
        entryClose = 0;
        return [];
      }
      // One slice per bar; the last slice empties the position.
      if (positionValue <= SLICE_QUOTE + QUOTE_PER_USDC) {
        mode = 'flat';
        peakSinceEntry = 0;
        entryClose = 0;
        const order: SellInput = { side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
      const sellQty = (qty * SLICE_QUOTE) / positionValue;
      if (sellQty === 0n) return [];
      const order: SellInput = { side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }

    // Flat: only enter when either pair confirms the trend, and only on a
    // flat-or-down 5-minute bar: the first slice waits for a pause just like
    // every later slice, so the bot never buys into a 5-minute spike.
    if (trendUp && state.cash >= QUOTE_PER_USDC) {
      if (closes.length >= 6 && Math.log(close / closes[closes.length - 6]) > 0) return [];
      mode = 'accumulating';
      peakSinceEntry = close;
      entryClose = close;
      const spend = state.cash < SLICE_QUOTE ? state.cash : SLICE_QUOTE;
      const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }
    return [];
  },
});
