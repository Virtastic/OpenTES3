// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1439: THE GUILDS MATRIX SLICE FOR THE MAGES AND THE THIEVES (mg_ and tg_), PAIR MODE. OT3-1046: the matrix's guilds
// preset (fg_ mg_ tg_ mt_ plus the rank-ups and readmissions) never ran for mg_ (34 plans) and tg_ (31 plans), solo or
// pair, and OT3-1035 fixed the Mages and Legion rank-up plans it would have blocked on. This is s710 (the quest matrix)
// with its two knobs preset: QUEST_MODE=pair and QUEST_FILTER='^(mg|tg)_' (the plan ids of those two guilds; the rank-ups
// and readmissions are the slice s1123 plays by hand and `QUEST_PRESET=guilds` plays whole). Like s710 it SKIPs unless
// QUEST_MATRIX=1 (hours of play: an OT3-407 gate run needs the machine idle and this never belongs in it), and every
// QUEST_* variable the caller sets still wins (QUEST_MODE=solo, QUEST_FILTER=..., QUEST_BUDGET_MIN, QUEST_OUT, ...):
//   QUEST_MATRIX=1 SCENARIOS=s1439 HARNESS_LANES=1 HARNESS_RETRY=0 ... bash ci/jenkins/run-harness.sh
// The module is s710's, imported under its own URL so the defaults below are read by an instance of its own (a sweep
// that also loads s710 keeps that one's environment), and the environment is put back as soon as it has loaded.
// Output: quest-matrix/<run id>-pair.json as for s710, one "MATRIX" log line per plan. RETAIL DATA + managed peer +
// TEST_HOOKS (everything s710 uses). Unrun at commit time.
const DEFAULTS = { QUEST_MODE: 'pair', QUEST_FILTER: '^(mg|tg)_' };
const saved = {};
for (const [k, v] of Object.entries(DEFAULTS)) { saved[k] = process.env[k]; if (!process.env[k]) process.env[k] = v; }
let m;
try { m = await import('./s710-quest-matrix.mjs?s1439'); } finally {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
}
export const { managedPeer, serverRules, bootTimeoutMs, timeoutMs } = m;
export default m.default;
