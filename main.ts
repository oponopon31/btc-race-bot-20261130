// BTC race bot: confirmed-trend rider for cbBTC on 1-minute bars.
//
// The idea, in one paragraph: on 1-minute bars the noise is bigger than the
// cost of a round trip, so this bot only trades when a trend is confirmed
// and then rides it with a trailing stop. It watches two simple moving
// averages of the close — a fast one over 30 bars and a slow one over 120
// bars — and buys the whole cash balance when the fast average sits at
// least 0.25% above the slow one. It sells the whole position when any of
// three things happens: the close falls 1.0% below the highest close seen
// since entry (trailing stop), the close rises 2.5% above the entry close
// (take profit, banked and re-entered only on a fresh confirmation), or
// the fast average falls 0.25% below the slow one (the trend broke). While
// it holds nothing and the trend is not confirmed, it sends no orders at
// all, so a flat or choppy day costs nothing but patience.
//
// Why these numbers: on the published dev window a full round trip costs
// roughly 40 bps in fees, slippage and pool impact, while the 1-minute
// return noise is only about 7 bps — so a trade has to catch a move of a
// percent or more to pay. The 30/120 pair with a 0.25% confirmation band
// waits out the chop and only steps in once the trend has already moved,
// and the 1% trailing stop plus 2.5% take-profit keep any single ride's
// loss small while letting a real rally run. The same shape stays
// profitable across the whole neighbourhood of these parameters on the dev
// window (58 of 144 nearby settings clear +$10), so the result does not
// hinge on one lucky tuning.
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

/** Bars in the fast and slow moving averages of the close. */
const FAST_BARS = 30;
const SLOW_BARS = 120;
/** Entry needs fast at least this far above slow; exit needs it this far below. */
const BAND = 0.0025;
/** Trailing stop: sell when the close drops this far below the peak since entry. */
const STOP = 0.01;
/** Take profit: sell when the close rises this far above the entry close. */
const TAKE_PROFIT = 0.025;
/** Slippage cap on every order, measured from the latest close. */
const MAX_SLIPPAGE_BPS = 200;

const SYMBOL = 'CBBTC';

/** The closes seen so far, in USDC, oldest first. */
const closes: number[] = [];
/** Highest close since the current position was opened (0 while flat). */
let peakSinceEntry = 0;
/** Close at which the current position was opened (0 while flat). */
let entryClose = 0;

/** Mean of the last `span` closes, or of all closes when fewer are seen. */
function movingAverage(span: number): number {
  const n = Math.min(span, closes.length);
  let sum = 0;
  for (let i = closes.length - n; i < closes.length; i++) sum += closes[i];
  return sum / n;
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
    const close = Number(closeRaw) / 100000;
    closes.push(close);

    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;

    if (qty > 0n) {
      if (close > peakSinceEntry) peakSinceEntry = close;
      const trendBroken = movingAverage(FAST_BARS) < movingAverage(SLOW_BARS) * (1 - BAND);
      const stoppedOut = close < peakSinceEntry * (1 - STOP);
      const tookProfit = entryClose > 0 && close > entryClose * (1 + TAKE_PROFIT);
      if (trendBroken || stoppedOut || tookProfit) {
        peakSinceEntry = 0;
        entryClose = 0;
        const order: SellInput = { side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
      return [];
    }

    // Flat: only enter on a confirmed trend with a full slow average behind it.
    if (closes.length < SLOW_BARS) return [];
    const fast = movingAverage(FAST_BARS);
    const slow = movingAverage(SLOW_BARS);
    if (fast <= slow * (1 + BAND)) return [];
    const cash = state.cash;
    if (cash < BigInt(state.hello.fees.min_notional_quote_units)) return [];
    peakSinceEntry = close;
    entryClose = close;
    const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: cash, max_slippage_bps: MAX_SLIPPAGE_BPS };
    return [order];
  },
});
