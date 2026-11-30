# btc-race-bot-20261130

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/oponopon31/btc-race-bot-20261130/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/oponopon31/btc-race-bot-20261130/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A BTC trading bot for make.fun's "Race a BTC trading bot live for 24 hours": a two-clock confirmed-trend rider for Coinbase Wrapped BTC (cbBTC). It buys when either of two moving-average pairs confirms an uptrend — a fast 5/15 pair that fires early and a slow 21/60 pair that confirms it is real — and sells only when both pairs break, on a 0.8% trailing stop, or at a 2.0% take-profit above the entry close. It never trades at full size: it builds and unwinds the position $100 at a time, one slice per bar, which cuts pool impact per fill to under 2 bps, and every slice (including the first) waits for a flat-or-down 5-minute bar, so it buys the pauses inside a rally instead of chasing the spikes. Long only, one position, no leverage, no shorts, deterministic, no clock, no network.

On the kit's frozen 24-hour dev window this bot makes **+$26.07 net PnL** (grade-local, two executions, L1 reproduced byte for byte) on 65 trades, max drawdown 1.29%, net PnL at 2x fees +$23.61. The dev window itself is nearly flat (+0.15% end to end) with several ±1% hourly swings, so a plain buy-and-hold loses money there after fees — the trend filter is what earns the gate. In a tight sweep of 243 nearby parameter settings the median is about +$21 and every setting stays profitable, so the result does not hinge on one lucky tuning.

## Strategy

- **Buy:** one $100 slice per bar while either SMA(5) > SMA(15) × 1.0020 or SMA(21) > SMA(60) × 1.0020, once at least 60 closes have been seen, and only on a bar whose 5-minute return is flat or down. A rejected buy is re-decided on the next bar while the signal holds.
- **Trailing stop:** sell in $100 slices when the close falls 0.8% below the highest close since entry.
- **Take profit:** sell in $100 slices when the close rises 2.0% above the entry close.
- **Trend break:** sell in $100 slices when SMA(5) < SMA(15) × 0.9980 AND SMA(21) < SMA(60) × 0.9980.
- Orders carry `max_slippage_bps` 200. Exits are level-based, so a sell the market refuses is re-sent on the next bar while its exit condition still holds.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout via the kit SDK shim vendored at `vendor/makefun-bars.ts`. Grade it locally with the kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot <repo dir> --driver process
```

## License

MIT — see [LICENSE](LICENSE).
