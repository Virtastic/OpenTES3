// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2118: PEOPLE ON THE STAIRS KEEP NOBODY IN OR OUT (OT3-1063 findings 1232 and 1233, OT3-2497, OT3-2498).
//
// The stairs of Arrille's Tradehouse leave the middle of a body 180 units, so two people side by side shut
// them. server/test/doorway1232.test.ts has the rule and the avoidance on the host; this is the same with an engine.
//   1. B and C stand side by side on the stairs. Elone (upstairs, no quest names her) is sent to the counter
//      below by A, who stays up. She is stopped, and past them within a minute, on A's screen and on B's. B and C have not moved.
//   2. Elone, now A's companion, stands by A at the counter. B walks straight at her and through: solid bodies
//      are never nearer than 58 units, middle to middle.
// RETAIL DATA + sim peer and engine with the two findings + TEST_HOOKS. Unrun at commit time.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: Elone does not find another way (the room has one stair in the collision
// meshes); a snap onto the stairs stays there;
// she is on the open floor by the counter in part 2, with 100 units free before and behind her.
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';
import { BOOT, RETAIL } from './_phase.mjs';

export const managedPeer = true; // r-s2118, 28 December 2026: started by hand, the peer's name was longer than an account name may be, and nobody simulated the room
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CELL = "Seyda Neen, Arrille's Tradehouse";
export const REC = 'elone';
/** Worked out from the retail collision meshes: the flight runs along x, z falling as x grows. */
export const STAIR = { x: -255, z: 267, ys: [-435, -525] };
export const SOLID_U = 45; // well under the 58 of two solid bodies
export const COUNTER = { x: -200, y: -320, z: 128 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const posOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
const snap = (c, p) => c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 8)}`);
const show = (p) => (p ? `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}` : 'nowhere');

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const [a, b, c] = await Promise.all(['st-a', 'st-b', 'st-c'].map((n) => ctx.launchClient(n, '', boot)));
  for (const x of [a, b, c]) await x.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${x.name} puppeted the cell actors`);
  const { found, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]),
    (qa, qb) => qa[REC] && qb[REC] && !qa[REC].dead);
  assert.ok(found, `"${REC}" is not to be seen in ${CELL}`);

  // --- 1. two players shut the stairs
  const talk = async (verb) => {
    const her = (await probeOf(a))[REC] ?? pa[REC];
    await snap(a, { x: her.x + 70, y: her.y, z: her.z });
    await ctx.sleep(3_000);
    await a.cmd(`dlg:${REC}`);
    await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${REC}" was granted`);
    await a.waitFor('window.omw.state.uiMode === "Dialogue"', 15_000, `"${REC}" opened a Dialogue window`);
    await ctx.sleep(500);
    await a.cmd(verb);
    await a.cmd('dlg:release');
    await ctx.sleep(2_000);
  };
  const stand = [[b, STAIR.ys[0]], [c, STAIR.ys[1]]].map(([x, y]) => [x, { x: STAIR.x, y, z: STAIR.z }]);
  for (const [x, p] of stand) await snap(x, p);
  await ctx.sleep(3_000);
  for (const [x, p] of stand) {
    const q = await posOf(x);
    assert.ok(q && Math.hypot(q.x - p.x, q.y - p.y) < 40, `SCENARIO ASSUMPTION: ${x.name} stands on the stairs (at ${show(q)}, asked for ${show(p)})`);
  }
  // A sends her down and stays: a leader who is set down below carries her along, past nobody (r-s2118b, 28 December 2026).
  await talk(`travel:${REC}:${COUNTER.x},${COUNTER.y},${COUNTER.z}`);
  const t0 = Date.now();
  let low = 0, seen = pa[REC], onStairs = 0;
  while (Date.now() - t0 < 90_000) {
    const [qa, qb] = await Promise.all([probeOf(a), probeOf(b)]);
    seen = qa[REC] ?? seen;
    if (seen.z > 200 && seen.z < 350) onStairs++;
    if (qa[REC]?.z < 200 && qb[REC]?.z < 200) { low = Date.now(); break; }
    await ctx.sleep(250);
  }
  assert.ok(low, `finding 1232: "${REC}" never got past two players on the stairs in 90 s (at ${show(seen)})`);
  for (const [x, p] of stand) {
    const q = await posOf(x);
    assert.ok(q && Math.hypot(q.x - p.x, q.y - p.y) < 60, `${x.name} was pushed along to ${show(q)}`);
  }
  assert.ok(onStairs > 0, `SCENARIO ASSUMPTION: "${REC}" came down on the stairs (she was never seen between 200 and 350 high)`);
  ctx.log(`ok 1: "${REC}" came down the stairs past B and C in ${Math.round((low - t0) / 1000)} s (seen on them ${onStairs} times)`);

  // --- 2. a stranger's companion stops nobody
  await talk(`follow:${REC}`);
  await a.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', 30_000, 'the follow claim went out');
  await snap(a, COUNTER);
  await snap(c, { x: -110, y: -320, z: 128 });
  await ctx.sleep(8_000); // she has come up to A and stands
  let near = Infinity, tries = 0;
  for (const side of [1, -1]) {
    const her = (await probeOf(b))[REC];
    assert.ok(her && her.z < 200, `SCENARIO ASSUMPTION: "${REC}" is by the counter (at ${show(her)})`);
    await snap(b, { x: her.x + side * 100, y: her.y, z: her.z });
    await ctx.sleep(1_500);
    await b.cmd(`face:${Math.round(her.x - side * 1000)},${Math.round(her.y)},${Math.round(her.z + 100)}`);
    await ctx.sleep(500);
    const from = await posOf(b);
    if (!from || Math.hypot(from.x - her.x, from.y - her.y) < 70) { ctx.log(`from ${show(from)}: no room on that side of ${show(her)}`); continue; }
    tries++;
    await b.cmd('walk:0,1,2500');
    for (const until = Date.now() + 3_000; Date.now() < until; await ctx.sleep(100)) {
      const [q, g] = [await posOf(b), (await probeOf(b))[REC]];
      if (q && g) near = Math.min(near, Math.hypot(q.x - g.x, q.y - g.y));
    }
    ctx.log(`B walked from ${show(from)} to ${show(await posOf(b))}, "${REC}" at ${show(her)}: ${Math.round(near)} u at the nearest`);
  }
  assert.ok(tries > 0, `SCENARIO ASSUMPTION: there is room beside "${REC}" to walk at her`);
  assert.ok(near < SOLID_U, `finding 1233: A's companion stopped B (never nearer than ${Math.round(near)} u)`);
  ctx.log(`ok 2: B walked through the companion of a stranger (${Math.round(near)} u)`);
}
