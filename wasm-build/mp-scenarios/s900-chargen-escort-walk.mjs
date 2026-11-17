// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s900: THE PRISON SHIP'S ESCORT WALKS THE RIGHT WAY FROM HIS FIRST STEP (OT3-761).
// Reported live (2026-11-17): after the name window, the guard who comes to fetch the player
// ("chargen boat guard 2", script CharGenWalkNPC) walked the wrong way for a while, then turned
// round and came the right way. His script counts 8 s outside menus, then AiTravel 90,-90,-88
// (beside the player on the lower deck); he starts on the middle deck at (34,806,134), and the
// way down is the stairs at the bow (Morrowind.esm PGRD "Imperial Prison Ship": 5 (7,1470,107)
// -> 18 (9,1286,36) -> 4 (17,1015,-107)), so the right first leg is NORTH, away from the player,
// then back south along the lower deck. The web build never waited for the ship's navmesh
// (AsyncNavMeshUpdater::wait is a no-op there), so his first plan met tiles still being built;
// since OT3-761 an interior actor plans by the pathgrid while its tiles are pending.
//
// A real new game (s183's boot: #mpnew, a provisional id), the name typed into the name window;
// from the moment the window closes the guard's position is read off the actor probe every half
// second. The remaining route to his destination is measured along the cell's pathgrid
// (straight to the best node, then the graph): asserted, once he has started walking, it never
// rises more than SLACK above its lowest so far in the first WINDOW_S seconds (a wrong-way leg
// raises it by hundreds), and it falls by at least MIN_GAIN over that window.
//
// RETAIL DATA REQUIRED. Engine with OT3-761 (C++ rebake).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const windowSize = '1280,720';
export const bootTimeoutMs = 420_000;
const NAME = 'Escort';
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };
const GUARD = 'chargen boat guard 2';
const DEST = [90, -90, -88]; // CharGenWalkNPC state 5: AITravel 90, -90, -88
const WINDOW_S = 12;         // judged from his first step
const SLACK = 128;           // u: a corner cut differently from the pathgrid, not a wrong-way leg
const MIN_GAIN = 300;        // u of route covered in WINDOW_S (he walks ~100 u/s)
const START_MOVE = 24;       // u from where he stood: he has started

// Morrowind.esm PGRD "Imperial Prison Ship" (interior: local = world coordinates), read with
// server/tools/esm-reader.mjs: [x, y, z] per point, then the edges.
const PG = [[95, 27, -107], [89, -105, -107], [84, 290, -107], [79, 724, -107], [17, 1015, -107],
  [7, 1470, 107], [-118, 1393, 107], [-112, 1110, 107], [15, 1102, 107], [99, 589, 107],
  [192, 209, 107], [-79, 616, 107], [-96, 221, 107], [-20, 867, 107], [215, -42, 107],
  [-64, -180, 107], [17, -426, 107], [-77, 15, 107], [9, 1286, 36]];
const EDGES = [[0, 1], [0, 2], [2, 3], [3, 4], [4, 18], [5, 6], [5, 18], [6, 7], [7, 8], [8, 9], [8, 13],
  [9, 10], [9, 11], [9, 13], [10, 12], [10, 14], [11, 12], [11, 13], [12, 17], [15, 16], [15, 17]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Graph distance from every point to the point nearest DEST, plus that last straight leg.
function toDest() {
  const end = PG.reduce((best, p, i) => (dist(p, DEST) < dist(PG[best], DEST) ? i : best), 0);
  const d = PG.map(() => Infinity);
  d[end] = dist(PG[end], DEST);
  const todo = new Set(PG.keys());
  while (todo.size) {
    let u = -1;
    for (const i of todo) if (u < 0 || d[i] < d[u]) u = i;
    todo.delete(u);
    if (d[u] === Infinity) break;
    for (const [a, b] of EDGES) {
      const v = a === u ? b : b === u ? a : -1;
      if (v >= 0 && d[u] + dist(PG[u], PG[v]) < d[v]) d[v] = d[u] + dist(PG[u], PG[v]);
    }
  }
  return d;
}
const D = toDest();
// Remaining route from a position: the best node to walk to straight ON HIS OWN LEVEL (the decks
// are 214 u apart; a straight line through a deck is no route), then the graph.
const LEVEL = 90;
const remaining = (p) => Math.min(dist(p, DEST) < 150 && Math.abs(p[2] - DEST[2]) <= LEVEL ? dist(p, DEST) : Infinity,
  ...PG.map((n, i) => (Math.abs(p[2] - n[2]) <= LEVEL ? dist(p, n) + D[i] : Infinity)));

const modeOf = async (c) => String(await c.eval('window.omw.state.uiMode||"none"'));
const guardPos = async (c) => {
  const probe = JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')));
  const g = probe[GUARD];
  return g && (g.n || 1) === 1 ? [g.x, g.y, g.z] : null;
};

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const charId = 'c' + randomBytes(12).toString('hex');
  const a = await ctx.launchClient('escort', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId });
  await a.dismissTour(15_000);
  const cell0 = String(await a.eval('window.omw.state.cell||""'));
  assert.equal(cell0.toLowerCase(), 'imperial prison ship', `a new game starts on the prison ship (got "${cell0}")`);
  assert.notEqual(await a.eval('window.omw.state.chargenDone'), '1', 'a fresh slot must start IN character creation');
  const before = await guardPos(a);
  assert.ok(before, `the escort (${GUARD}) is in the actor probe`);
  ctx.log(`escort at boot: ${before.map(Math.round)} (route left ${Math.round(remaining(before))} u)`);

  // The name window as a player meets it: Jiub's CharGenNameNPC says his line, then
  // EnableNameMenu. (Forcing it early with ui: would leave his own EnableNameMenu to come, which
  // reopens the window over the walk.) Only if it never comes is it opened by its UI mode.
  const named = async () => {
    await ctx.sleep(800);
    for (const ch of NAME) await a.key({ key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch });
    await a.key(ENTER);
    await a.waitFor(`window.omw.state.uiMode !== 'ChargenName'`, 10_000, 'the name was accepted');
  };
  await a.waitFor(`window.omw.state.uiMode === 'ChargenName'`, 40_000, 'Jiub opened the name window').catch(() => {});
  for (let i = 0; i < 3 && (await modeOf(a)) !== 'ChargenName'; i++) {
    const m = await modeOf(a);
    ctx.log(`  no name window from Jiub (mode ${m}); opening it by its UI mode`);
    if (m !== 'none') { await a.eval(`document.getElementById('canvas').focus()`); await a.key(ESC); await ctx.sleep(1000); }
    await a.cmd('ui:ChargenName');
    await a.waitFor(`window.omw.state.uiMode === 'ChargenName'`, 10_000, 'the name window opened').catch(() => {});
  }
  assert.equal(await modeOf(a), 'ChargenName', 'the name window never opened');
  await named();
  const tClosed = Date.now();
  ctx.log(`name window closed; mode now ${await modeOf(a)}`);

  // From the close: every half second, until WINDOW_S after his first step (or 45 s with none).
  const samples = [];
  let origin = null, tMove = null;
  while (Date.now() - tClosed < 45_000) {
    if ((await modeOf(a)) === 'ChargenName') { // a second EnableNameMenu: answer it, the walk waits in menus
      ctx.log('  the name window came up again; answered');
      await named();
    }
    const p = await guardPos(a);
    const t = (Date.now() - tClosed) / 1000;
    if (p) {
      origin ??= p;
      const r = remaining(p);
      samples.push({ t, p, r });
      if (tMove === null && dist(p, origin) > START_MOVE) {
        tMove = t;
        ctx.log(`  he starts walking ${t.toFixed(1)} s after the name window closed`);
      }
      if (tMove !== null && t - tMove > WINDOW_S) break;
    }
    await ctx.sleep(500);
  }
  for (const s of samples) ctx.log(`  t=${s.t.toFixed(1)}s pos=${s.p.map(Math.round)} route left ${Math.round(s.r)} u`);
  if (tMove === null) {
    await a.cmd(`lscript:${GUARD}:s900`).catch(() => {});
    ctx.log(`escort script: ${await a.eval('window.omw.state.localScript').catch(() => '?')}`);
  }
  assert.ok(tMove !== null, 'the escort never set off within 45 s of the name window closing');

  // Judged from his first step: never back up the route by more than SLACK, and real progress.
  const judged = samples.filter((s) => s.t >= tMove - 0.5 && s.t <= tMove + WINDOW_S);
  let low = Infinity, worst = { rise: 0 };
  for (const s of judged) {
    low = Math.min(low, s.r);
    if (s.r - low > worst.rise) worst = { rise: s.r - low, t: s.t, p: s.p };
  }
  const gain = judged[0].r - Math.min(...judged.map((s) => s.r));
  ctx.log(`route: ${Math.round(judged[0].r)} u at his first step, lowest ${Math.round(low)} u; worst back-up ${Math.round(worst.rise)} u` +
    (worst.p ? ` at t=${worst.t.toFixed(1)}s ${worst.p.map(Math.round)}` : ''));
  assert.ok(worst.rise <= SLACK,
    `the escort walked the wrong way: his route to ${DEST} grew by ${Math.round(worst.rise)} u (at t=${worst.t?.toFixed(1)} s, ${worst.p?.map(Math.round)})`);
  assert.ok(gain >= MIN_GAIN, `the escort barely moved along his route in ${WINDOW_S} s (${Math.round(gain)} u)`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error');
}
