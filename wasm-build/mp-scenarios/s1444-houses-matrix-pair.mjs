// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1444: THE HOUSES SLICE OF THE QUEST MATRIX, FOR TWO PLAYERS, AS ITS OWN SCENARIO ID (OT3-1044).
// s710 plays the matrix and takes its slice from the environment (QUEST_MATRIX=1 QUEST_PRESET=houses
// QUEST_MODE=pair), so the Great House quests (hh_ hr_ ht_ tt_: 102 hh_/hr_/ht_ plans, 80 of them seam
// plans) have been a command line nobody ran: no qm-*.out holds a hh_/hr_/ht_ row except the B-chain
// seams. This file runs s710 with that slice and mode already chosen, so a sweep can name it
// (SCENARIOS="s1444") and the houses slice cannot be started with the wrong preset.
//   HOUSES_MATRIX=1 SCENARIOS=s1444 HARNESS_LANES=1 HARNESS_RETRY=0 QUEST_OUT=<json> bash ci/jenkins/run-harness.sh
// It SKIPs without HOUSES_MATRIX=1: a measurement of hours (QUESTBOT.md "The matrix": about 4 h for the
// pair run of this slice) that a full sweep must not start. Anything set in the environment wins
// (QUEST_PRESET, QUEST_MODE, QUEST_FILTER, QUEST_OUT, QUEST_LIMIT, QUEST_BUDGET_MIN). The solo run is
// the same command with QUEST_MODE=solo on s710. Each blocked row becomes a ticket (OT3-1044).
// s710's module constants read the environment when the module LOADS, so the environment is set,
// s710 imported under its own URL (a copy, so a sweep that also runs s710 is not affected), and the
// environment put back.
export const managedPeer = true;
export const serverRules = '\n[rules]\nrestSky = "personal"\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = Number(process.env.QUEST_BUDGET_MIN ?? 720) * 60_000;

const ON = /^(1|true|on|yes)$/i.test(process.env.HOUSES_MATRIX ?? '');
export const DEFAULTS = { QUEST_MATRIX: '1', QUEST_PRESET: 'houses', QUEST_MODE: 'pair' };

export default async function run(ctx) {
  if (!ON) { ctx.log('SKIP: the houses matrix is a measurement of hours (set HOUSES_MATRIX=1; QUESTBOT.md "The matrix")'); return; }
  const saved = {};
  for (const [k, v] of Object.entries(DEFAULTS)) { saved[k] = process.env[k]; if (k === 'QUEST_MATRIX' || !process.env[k]) process.env[k] = v; }
  let m;
  try {
    const url = new URL('./s710-quest-matrix.mjs', import.meta.url);
    url.searchParams.set('houses', '1');
    m = await import(url.href);
    ctx.log(`s1444: s710 loaded with QUEST_PRESET=${process.env.QUEST_PRESET} QUEST_MODE=${process.env.QUEST_MODE}`);
    await m.default(ctx);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}
