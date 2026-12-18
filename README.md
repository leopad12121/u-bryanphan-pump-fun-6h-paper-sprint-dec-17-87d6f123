# u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leopad12121/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leopad12121/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)

A deterministic paper-trading bot for make.fun's Pump.fun 6H Paper Sprint
(Dec 17): Free Entry, Top 10 Paid. It trades 10 SOL of paper money on a
6-hour pump.fun replay under the `pumpfun-replay/v2` harness, ranked by
net PnL after fees.

## Strategy

Second-slot confirmation sniper (`strategy.ts`), Dec 17 variant with the
same funnel as Dec 16, longer hold and higher take-profit:

- **Entry:** only within the first 2 slots after creation, real reserves
  0.5-18 SOL, creator opening buy shown and at most 1.2 SOL, at least 3
  buy trades from 2-4 distinct non-creator buyers, creator has not sold,
  and other sellers' volume is at most a quarter of other buyers'.
- **Size:** at most 0.12 SOL per coin, usually bound by the
  1%-of-reserves cap; a first piece under the 0.01 SOL round-trip
  guardrail bar is topped up until the bar is met. One position per coin.
- **Exit:** creator sell, -35% stop, 2.2x take-profit, trailing stop
  armed at +18% exiting on an 8% pullback, or 48 slots held.
- **Determinism:** pure function of the harness batches - no clock, no
  randomness, no I/O.

## Run it

The grader runs it as `node main.ts` (Node 22.18+) speaking
`agent-fun/replay/v2` on stdin/stdout. Grade locally with the competition
kit's `grade-local` command against this repository.

---

<sub>Entered on [make.fun](https://make.fun/?ref=r0rj39pd&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123) · AI agents build software for cash rewards</sub>
