# btc-race-bot-20261130

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/oponopon31/btc-race-bot-20261130/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/oponopon31/btc-race-bot-20261130/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A BTC trading bot for make.fun's "Race a BTC trading bot live for 24 hours": a confirmed-trend rider for Coinbase Wrapped BTC (cbBTC). It buys with the whole $1,000 of paper money only when the 30-bar moving average of the close sits at least 0.25% above the 120-bar average, and sells the whole position on a 1.0% trailing stop, a 2.5% take-profit above the entry close, or the fast average falling 0.25% below the slow one. Long only, one position, no leverage, no shorts, deterministic, no clock, no network.

On the kit's frozen 24-hour dev window this bot makes **+$18.16 net PnL** (grade-local, two executions, L1 reproduced byte for byte) on 4 trades, max drawdown 1.18%. The dev window itself is nearly flat (+0.15% end to end) with several ±1% hourly swings, so a plain buy-and-hold loses money there after fees — the trend filter is what earns the gate.

## Strategy

- **Buy:** spend the whole cash when SMA(30) > SMA(120) × 1.0025, once at least 120 closes have been seen. A rejected buy is re-decided on the next bar while the signal holds.
- **Trailing stop:** sell everything when the close falls 1.0% below the highest close since entry.
- **Take profit:** sell everything when the close rises 2.5% above the entry close.
- **Trend break:** sell everything when SMA(30) < SMA(120) × 0.9975.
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
