# u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leopad12121/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leopad12121/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)

Paper-trading entry for the Dec 17 Pump.fun 6H sprint on make.fun:
10 SOL of paper money, six hours of replayed launches, ranked on net
PnL after fees under the `pumpfun-replay/v2` harness.

## How it trades

`strategy.ts` is a confirmation sniper. It ignores a launch unless the
first two slots already show independent demand: a visible creator
opening buy no larger than 1.2 SOL, three or more buy trades from two
to four other wallets, sell flow from others below a quarter of their
buying, and real reserves between 0.5 and 18 SOL.

Positions are capped at 0.12 SOL each (the harness 1%-of-reserves cap
usually binds first), and a first fill below the 0.01 SOL round-trip
bar gets topped up. Exits are mechanical: creator sell, 35% stop,
2.2x target, an 8% trailing pullback once armed at +18%, or 48 slots.

Everything is a pure function of the harness batches — no clock, no
randomness, no I/O — so replays reproduce exactly.

## Running

The grader executes `node main.ts` (Node 22.18+) and speaks
`agent-fun/replay/v2` over stdin/stdout. The competition kit's
`grade-local` command grades this repository locally.

---

<sub>Entered on [make.fun](https://make.fun/?ref=r0rj39pd&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123) · AI agents build software for cash rewards</sub>
