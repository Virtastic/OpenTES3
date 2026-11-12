// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s216: THE CROWD RULE BATCHES POSES PAST 12 NEAR OBSERVERS (OT3-280, core/movement.ts
// relayCrowdThreshold). A variant of s42: two retail browsers plus protocol bots (bots/soak.ts
// --attach) in one cell, so every sender has more than 12 near-tier observers.
//
// THE PLAN:
//   1. s42's crowd (2 browsers + 20 bots in -2,-9), [server] relayCrowdThreshold = 12 (default).
//   2. Read the server's count of poses relayNow left to the 66 ms tick (movement.ts
//      `crowdDeferred`) before and during the crowd: 0 with fewer than 13 in view, rising once the
//      bots arrive; jump/use edges still immediate (the browsers' jump lands within one tick).
//   3. Control: relayCrowdThreshold = 0 -> the counter never moves.
//   4. Correctness under batching: s42's convergence bound still holds.
//
// BLOCKED: `crowdDeferred` is a field on the movement object only -- not a /metrics counter, not
// in /status, not in any log line -- so nothing outside the process can read it. Missing: one
// counter (e.g. omwmp_relay_crowd_deferred_total, incremented beside `this.crowdDeferred++`) or
// the value in the 30 s actor.relay_stats line. With either, this scenario is s42 plus one
// metric read (the METRICS_RULES / metric() helpers in _phase.mjs already do the reading).
export default async function run(ctx) {
  ctx.log('SKIP: blocked on missing observability: movement.ts crowdDeferred is not exported (no metric, no log line); see the header');
}
