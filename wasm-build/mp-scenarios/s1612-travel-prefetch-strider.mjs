// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1612 (OT3-1697, OT3-1065 note loading-cell-travel-transitions.md, T0+T1+T2): A STRIDER TRIP MUST
// NOT LAND COLD. Before the change, a travel service named nothing: the destination is known the
// moment the Travel window opens, but every file of Balmora was read on the click, behind the
// loading screen (live 2026-12-01: 493 of 500 slow reads never named by the prefetch).
//
// Two passes, each a fresh client (its own browser profile, so the chunk store is cold) in Seyda Neen:
//   "pf"    the page as it ships;
//   "nopf"  the same bake with &pftravel=0 (the page drops the engine's mode-3 names): the A/B.
// Each pass opens the strider's Travel window (svc:open:Travel, s1565's seam), holds it DWELL_S
// (default 20 s, the player reading the list) while the page streams, then clicks a destination
// (s1565's click scan) and, after the landing, reads:
//   cellLoad  the engine's T0 line '[cell] load to=... ms=... sfsStallMs=...' for the trip
//             (none = T0 not in this build: FAIL 'T0 not in this build');
//   misses    StreamFS.missLog since the click: reads over 50 ms (the telemetry's "slow"), named or not.
//   screen    OT3-3175: the trip's longest frame, and whether the page's loading screen stood in the frame before it
//             (before: never, the picture froze with the list on it). A trip under 300 ms needs none, as a door (s189).
// VERDICT (pass "pf"): the screen stood before the freeze; zero unnamed slow reads in the trip, and the trip's ms under LOAD_MS_MAX
// (default 15000). "nopf" is logged only (the before). Result JSON beside s905's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: each launchClient is a fresh profile (cold store); the
// click scan reaches Balmora or another strider port (any landing counts: the destination was named).
// Needs an engine bake with OT3-1697. Unrun at commit time.
//
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
//     SCENARIOS="s1612" LOG=/tmp/s1612.log bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { num, writeResult } from './_measure.mjs';
import { BOOT, RETAIL } from './_phase.mjs';
import { draftMissing } from './_draft.mjs';
import { cellOf, dist, give, poseOf } from './_journey.mjs';

export const CARAVANER = 'darvame hleran', PURSE = 200; // Seyda Neen's silt strider
export const PASSES = ['pf', 'nopf'];
export const SLOW_MS = 50; // streamfs.js: a read over 50 ms is "slow"
export const DWELL_S = num('S1612_DWELL_S', 20);
export const LOAD_MS_MAX = num('S1612_LOAD_MS_MAX', 15_000);
export const CELL_LOAD_RE = /\[cell\] load to=(.*?) ms=(\d+) sfsStallMs=(\d+)/;

export const timeoutMs = 30 * 60_000;

/** The T0 lines, parsed. */
export function cellLoadsOf(lines) {
  const out = [];
  for (const l of lines) {
    const m = CELL_LOAD_RE.exec(l);
    if (m) out.push({ to: m[1], ms: Number(m[2]), sfsStallMs: Number(m[3]) });
  }
  return out;
}

/** StreamFS.missLog rows [t0, waited, file, start, bytes, named] -> slow reads, named and unnamed. */
export function slowOf(rows) {
  const slow = rows.filter((m) => m[1] > SLOW_MS);
  return { slow: slow.length, named: slow.filter((m) => m[5]).length, unnamed: slow.filter((m) => !m[5]).length,
    unnamedFiles: [...new Set(slow.filter((m) => !m[5]).map((m) => String(m[2]).split('/').pop()))].slice(0, 12) };
}

/** On the page: the longest frame since, and whether the loading screen was up (still see-through counts: it fades in
 *  while the page is held) at the end of the frame before it. */
export const SCREEN_WATCH = `(function(){ var w = window.__s1612 = { gap: 0, up: null }, el = document.getElementById('loading'), up = false, t0 = 0;
  (function f(t){ if (window.__s1612 !== w) return;
    if (t && t0 && t - t0 > w.gap) { w.gap = t - t0; w.up = up; }
    t0 = t; up = !!el && el.style.display !== 'none' && !el.classList.contains('hide'); requestAnimationFrame(f); })(0); return 1; })()`;

/** null when the pass proves the trip landed warm, else why not. */
export function verdict(p) {
  if (!p.cellLoad) return 'T0 not in this build (no [cell] load line for the trip)';
  if (p.screen && p.screen.gap >= 300 && p.screen.up !== true) return `the page stood still ${Math.round(p.screen.gap)} ms with no loading screen (OT3-3175)`;
  if (p.misses.unnamed > 0) return `${p.misses.unnamed} unnamed slow reads in the trip: ${p.misses.unnamedFiles.join(', ')}`;
  if (p.cellLoad.ms > LOAD_MS_MAX) return `the trip's load took ${p.cellLoad.ms} ms (limit ${LOAD_MS_MAX})`;
  return null;
}

async function onePass(ctx, pass) {
  const c = await ctx.launchClient(`tp-${pass}`, pass === 'nopf' ? '&pftravel=0' : '', BOOT);
  try {
    await c.dismissTour().catch(() => {});
    await c.waitFor('window.omw.state.journalSynced === "true"', 120_000, `${pass}: JournalSync consumed`);
    const cell0 = await cellOf(c), pose0 = await poseOf(c);
    const store0 = await c.eval('JSON.stringify((window.StreamFS && StreamFS.stats) ? (StreamFS.stats().store || null) : null)');
    ctx.log(`${pass}: in ${cell0}, store at start ${store0}`);
    await give(ctx, c, 'gold_001', PURSE); // the fare: without it every click is refused (60271e3a, 12-23)
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', 30_000, `${pass}: the server has the purse`);
    await c.cmd(`svc:open:Travel:${CARAVANER}`);
    await c.waitFor(`window.omw.state.uiMode === 'Travel' || window.omw.state.barterGold === 'no-npc'`, 15_000, `${pass}: the Travel window never opened`);
    assert.notEqual(await c.eval('window.omw.state.barterGold'), 'no-npc', `${pass}: no living ${CARAVANER} near the player`);
    await ctx.sleep(DWELL_S * 1000); // the player reads the list; the page streams what it was named
    const loads0 = c.logMatches(CELL_LOAD_RE).length;
    const t0 = await c.eval('performance.now()');
    let travelled = false;
    for (let attempt = 0; attempt < 12 && !travelled; attempt++) {
      if (String(await c.eval('window.omw.state.uiMode||""')) !== 'Travel') {
        await c.cmd(`svc:open:Travel:${CARAVANER}`);
        await c.waitFor(`window.omw.state.uiMode === 'Travel'`, 15_000, `${pass}: the Travel window reopened`);
        await ctx.sleep(600);
      }
      const at = await c.eval(`(function(){ var c = document.getElementById('canvas'), r = c.getBoundingClientRect();
        var sx = r.width / c.width, sy = r.height / c.height;
        var top = (c.height - 250) / 2, y = top + 40 + ${attempt} * 5;
        return { x: r.left + (c.width / 2) * sx, y: r.top + y * sy }; })()`);
      await c.eval(`document.getElementById('canvas').focus()`);
      await c.eval(SCREEN_WATCH);
      await c.clickAt(at.x, at.y);
      await ctx.sleep(2_500);
      const p = await poseOf(c);
      if ((await cellOf(c)) !== cell0 || (p && dist(p, pose0) > 4096)) travelled = true;
    }
    assert.ok(travelled, `${pass}: no click on the destination list took the strider`);
    await ctx.sleep(8_000); // the landing's first seconds belong to this load
    const to = await cellOf(c);
    const screen = JSON.parse(await c.eval('JSON.stringify(window.__s1612)'));
    const cellLoad = cellLoadsOf(c.logMatches(CELL_LOAD_RE).slice(loads0)).pop() ?? null;
    const misses = slowOf(JSON.parse(await c.eval(`JSON.stringify(StreamFS.missLog(${Number(t0)}))`)));
    ctx.log(`${pass}: ${cell0} -> ${to}: [cell] load ${JSON.stringify(cellLoad)}; slow reads ${JSON.stringify(misses)}; longest frame and the screen before it ${JSON.stringify(screen)}`);
    return { pass, from: cell0, to, cellLoad, misses, screen };
  } finally {
    try { c.close(); } catch { /* gone */ }
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (draftMissing(ctx, 'openmw/apps/openmw/mwworld/scene.cpp', '[cell] load to=', 'the travel prefetch (OT3-1697)')) return;
  const passes = [];
  for (const pass of PASSES) passes.push(await onePass(ctx, pass));
  const file = writeResult('measure-travel-prefetch', { measure: 'strider-seyda-balmora', ticket: 'OT3-1697', dwellS: DWELL_S, passes });
  for (const p of passes) ctx.log(`RESULT ${p.pass}: ${p.from} -> ${p.to} ${p.cellLoad?.ms ?? '?'} ms (sfs ${p.cellLoad?.sfsStallMs ?? '?'} ms); slow ${p.misses.slow}, unnamed ${p.misses.unnamed}`);
  ctx.log(`RESULT: measured -> ${file}`);
  const pf = passes.find((p) => p.pass === 'pf');
  const why = verdict(pf);
  assert.equal(why, null, `s1612 pf: ${why}`);
}
