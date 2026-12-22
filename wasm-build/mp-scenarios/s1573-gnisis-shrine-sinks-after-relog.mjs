// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1573: THE GNISIS SECRET SHRINE SINKS AGAIN AFTER A RELOG (OT3-1650, finding 175).
// shrineGnisisSecret (ac_shrine_gnisis_mv, "Gnisis, Temple", c:469744:0) re-arms on every cell
// entry: its CellChanged block puts the shrine back up (SetPos Z 337) and sets doOnce 0. With
// TT_MaskVivec >= 100 an activation sets doOnce 1, the shrine moves 40 units down over 1 s, then
// doOnce 2. The member watch filed 1 and 2 and the replay after a relog landed after the entry
// frame: the shrine stood back up with doOnce 2 and no activation ever sank it again.
// Steps (one client, retail data, the server default scriptClasses = off, as live):
//   1. start in "Gnisis, Temple"; quest:tt_maskvivec:100 (the blessing is s-matrix ground, not
//      played here: SEAM); read the shrine's Z; activate it; 3 s later it is >= SINK_MIN lower.
//   2. relog in the temple: the shrine is back up (within UP_SLOP of the first Z: CellChanged).
//   3. activate: it sinks again (FAIL before 175: doOnce 2 replayed, it does not move).
// THE HOOKS: quest:, activate:<record>, objpose:<record> (nearest ref's pose).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a startCell boot lands in the temple with the shrine
// loaded; activate: needs no reach. Needs a peer built with the phase tables (menu-locals.json of
// 175). RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, relog } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const START = 'Gnisis, Temple';
export const SHRINE = 'ac_shrine_gnisis_mv';
export const SINK_MIN = 20; // vanilla: about 40 (Move Z -40 for 1 s)
export const UP_SLOP = 5;
const boot = { ...BOOT, startCell: START };

/** "<record>|rx|ry|rz|x|y|z" -> z, or null for none/error. */
export function poseZ(s) {
  const p = String(s ?? '').split('|');
  if (p.length !== 7) return null;
  const z = Number(p[6]);
  return Number.isFinite(z) ? z : null;
}
/** The verdict of one activation: null when it sank, else why not. */
export function sank(before, after) {
  if (before == null || after == null) return `no pose (before ${before}, after ${after})`;
  return before - after >= SINK_MIN ? null : `the shrine did not sink (z ${before} -> ${after})`;
}
export function backUp(first, now) {
  if (first == null || now == null) return `no pose (first ${first}, now ${now})`;
  return Math.abs(first - now) <= UP_SLOP ? null : `the shrine is not back up after the cell entry (z ${first} vs ${now})`;
}

async function zOf(c) {
  await c.eval("window.omw.state.objPose = null; 'cleared'");
  await c.cmd(`objpose:${SHRINE}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose answered`);
  return poseZ(await c.eval('window.omw.state.objPose'));
}
const settled = (c) => c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name}: the character is settled`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let c = await ctx.launchClient('gnisis', '', boot);
  await settled(c);
  assert.match(String(await c.eval('window.omw.state.cell||""')), /^gnisis, temple$/i, 'not in the Gnisis temple');
  await c.cmd('quest:tt_maskvivec:100');
  await ctx.sleep(2_000);

  // --- 1. it sinks.
  const z0 = await zOf(c);
  await c.cmd(`activate:${SHRINE}`);
  await ctx.sleep(3_000);
  const z1 = await zOf(c);
  assert.equal(sank(z0, z1), null, sank(z0, z1) ?? '');
  await ctx.sleep(3_000); // doOnce 2 goes out on the next poll
  ctx.log(`ok: the shrine sank ${z0} -> ${z1}`);

  // --- 2-3. relog: back up, and it sinks again.
  c = await relog(ctx, c, 'gnisis', boot, { puppets: false });
  await settled(c);
  await ctx.sleep(3_000); // past the replay
  const z2 = await zOf(c);
  assert.equal(backUp(z0, z2), null, backUp(z0, z2) ?? '');
  await c.cmd(`activate:${SHRINE}`);
  await ctx.sleep(3_000);
  const z3 = await zOf(c);
  assert.equal(sank(z2, z3), null, `after a relog: ${sank(z2, z3)} (finding 175: doOnce 2 replayed)`);
  assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log(`PASS: the Gnisis secret shrine sinks again after a relog (${z2} -> ${z3})`);
}
