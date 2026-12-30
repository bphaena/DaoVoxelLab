# src/sim — headless village and realm sim

- Pure: imports only `src/sim`. No three.js, DOM, `Date`, timers or `Math.random`; RNG lives in state.
- 1 tick = 1 sim-minute. Same seed, same bytes: keep iteration order stable and state serialisable.
- Coin inside a town moves only via `transfer`; coin between towns and world buckets only via
  `worldTransfer` (`world/ledger.ts`). Goods only via `produce` / `consume` and the trade primitives.
- Per town `coinTotal === coinExpected + audit.coinNet`; `auditGoods` is all zeros.
- Every plan step, travel leg and world phase needs a deadline and a non-embodied resolution.
- Nothing may assume a number of settlements: index by `SettlementId`.
- Changed behaviour needs a soak assertion (`tests/villageSim.test.ts`, `tests/worldSim.test.ts`).
