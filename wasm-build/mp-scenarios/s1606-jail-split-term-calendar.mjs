// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1606 (OT3-1694, sp-with-friends finding 198): A JAIL TERM OVER 30 DAYS NEVER MOVES THE CALENDAR BACK.
// A bounty over 3000 jails for more than the server's 720 h per request, so the client's jump
// detector sends the term in parts (finding 126: 4000 -> 40 days -> 720 + 240). The server answers
// each part with its own TimeOffset. Before 8491bf15b the first answer dropped ALL in-flight hours
// and added back only its 720, so between the two answers the slew snapped the prisoner's calendar
// back ten days and forward again: day counters (rent, WaitOneDay, the smiths) saw extra days.
// Asserted:
//   1. The sentence is taken in a held guard conversation (s182's path: bounty:, dlg:, jail).
//   2. From before the jail until 20 s after release, Day/Month/Year and the absolute hour are
//      sampled every SAMPLE_MS (200 ms): the absolute hour never goes back by more than BACK_SLOP_H,
//      and the calendar (year, month, day) never goes back at all.
//   3. The term went out as at least two time requests (timeRequests +2), and the clock ends at
//      least DAYS*24 - 1 h past where it started (the whole term kept).
//   4. No Lua error.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the two answers land in different frames often enough
// for a pre-fix engine to show the snap (the Lua runner proves the arithmetic either way); the
// 200 ms page eval keeps up while the jail screen runs.
// RETAIL DATA REQUIRED (prison markers, guard greeting). Client Lua fix: engine rebake first.
// Unrun at commit time (node --check and the plan test only).
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 HARNESS_LANES=1 \
//     SCENARIOS="s1606" LOG=<file> bash ci/jenkins/run-harness.sh
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const BOUNTY = 4000; // iDaysinPrisonMod 100 -> 40 days, over the 720 h cap: two requests
export const DAYS = BOUNTY / 100;
export const SAMPLE_MS = 200;
export const BACK_SLOP_H = 0.05; // rounding of the mirrored hour (0.01) and one frame's jitter
const GUARD = 'imperial guard';

/** Year/month/day as one ordinal (months are 0-based, at most 31 days). */
export const dateKey = (t) => (Number(t.year) * 12 + Number(t.month)) * 32 + Number(t.day);

/** Every backwards step in a list of gameTime samples ({ abs, day, month, year, at }). */
export function backSteps(samples, slop = BACK_SLOP_H) {
  const out = [];
  for (let i = 1; i < samples.length; i++) {
    const p = samples[i - 1], s = samples[i];
    if (s.abs < p.abs - slop || dateKey(s) < dateKey(p)) out.push({ from: p, to: s });
  }
  return out;
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const a = await ctx.launchClient('longterm', '', BOOT);
  await a.dismissTour();
  await a.cmd(`bounty:${BOUNTY}`);
  await a.waitFor(`window.omw.state.bounty === "${BOUNTY}"`, 30_000, 'the bounty is on record');
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}]`, 120_000, `a ${GUARD} is near`);
  const g = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[GUARD];
  await a.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
  await ctx.sleep(3_000);

  // --- 2. the sampler runs from here to 20 s after release.
  const samples = [];
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      try {
        const t = JSON.parse(await a.eval('window.omw.state.gameTime||"{}"'));
        if (typeof t.abs === 'number') samples.push({ ...t, at: Date.now() });
      } catch { /* a page busy with the jail screen: next sample */ }
      await ctx.sleep(SAMPLE_MS);
    }
  })();
  await ctx.sleep(1_000);
  const req0 = Number(await a.eval('window.omw.state.timeRequests||0'));

  // --- 1. the sentence.
  await a.cmd(`dlg:${GUARD}`);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', 30_000, 'the server granted the conversation with the guard');
  await a.cmd('jail');
  await a.waitFor(`String(window.omw.state.uiMode||'') === 'Jail'`, 30_000, 'the jail screen opened');
  await a.waitFor(`String(window.omw.state.uiMode||'') !== 'Jail'`, 180_000, 'the sentence was served');
  await ctx.sleep(20_000);
  sampling = false;
  await sampler;
  const req1 = Number(await a.eval('window.omw.state.timeRequests||0'));

  const errs = [];
  const t0 = samples[0], t1 = samples.at(-1);
  ctx.log(`${samples.length} samples; ${JSON.stringify(t0)} -> ${JSON.stringify(t1)}; timeRequests ${req0}->${req1}`);
  if (!t0 || samples.length < 50) errs.push(`too few clock samples (${samples.length})`);
  const back = backSteps(samples);
  for (const b of back.slice(0, 5)) {
    errs.push(`the calendar went back: ${b.from.year}/${b.from.month}/${b.from.day} ${b.from.abs} h -> ${b.to.year}/${b.to.month}/${b.to.day} ${b.to.abs} h (${b.to.at - samples[0].at} ms in)`);
  }
  if (back.length > 5) errs.push(`... ${back.length - 5} more backward steps`);
  // --- 3.
  if (req1 - req0 < 2) errs.push(`the ${DAYS}-day term went out as ${req1 - req0} time request(s), not in parts`);
  if (t0 && t1 && t1.abs - t0.abs < DAYS * 24 - 1) errs.push(`the clock kept ${(t1.abs - t0.abs).toFixed(1)} h of a ${DAYS * 24} h term`);
  // --- 4.
  const lua = a.luaErrors();
  if (lua.length) errs.push(`Lua errors:\n${lua.join('\n')}`);
  if (errs.length) throw new Error(`s1606 a split jail term moves the calendar back or loses days:\n  ${errs.join('\n  ')}`);
  ctx.log(`PASS: ${DAYS} days in ${req1 - req0} requests, ${samples.length} samples, never backwards`);
}
