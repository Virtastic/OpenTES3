// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1892: MV_BASTARD, THE OUTLAW FJOL, KILLED BY ME AND THEN ONCE MORE FOR A FRIEND (finding 642,
// OT3-1986). About 110 dialogue lines ask `Dead <X> = 1` of a target that stands once in the world.
// Read from Morrowind.esm (pinned by server/test/s1892plan.test.ts): Fjol stands at -6,-4; Larrius
// Varro ("Moonmoth Legion Fort, Interior") pays 100 drakes for him on "careless travelers"
// (33010797316628781: Dead fjol = 1, MV_Bastard < 110; Journal MV_Bastard 110). There is no line for a
// count of 2, so a friend who helped before reporting could never be paid.
// What it proves:
//   1. A kills Fjol. B, a stranger on the same spot, still sees him stand and is credited nothing.
//   2. B invites A. In the leader's world Fjol stands again, for A too; A strikes him and B kills him.
//      B's count is 1 and A's count is still 1 (on A's engine and in A's stored record).
//   3. Larrius pays A, then B: MV_Bastard 110 and 100 drakes, once each.
//   4. Both relog: 110 and a count of 1 each.
// THE HOOKS: hitn: (blows through the sim peer), sethpbase: (toughen: Fjol outlasts a level-1
// character), mwscript: PositionCell (the walk to the fort: SEAM), topic: when not offered (converse).
// BOTH START AND TOUGHEN IN THE FORT, not at ?start=-6,-4: that is the middle of the cell, about 1500 u
// from three nix-hounds (Fight 90: they attack within 2000 u), and A stands there alone while B loads.
// The dock is 3500 u from them.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the spot on the dock beside Fjol is free; a dock piece near
// him answers the mwscript: hook as the anchor.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time. Server only: needs the peer image
// with finding 642, no new engine.
import assert from 'node:assert/strict';
import { countOf, storedDocs, toughen } from './_journey.mjs';
import { RETAIL, partyUp, standingExpr } from './_phase.mjs';
import { moveNear } from './_dialogue.mjs';
import { scriptMove } from './_contract.mjs';
import { deadCount } from './_mqk.mjs';
import { MARK, MARKS, converse, findings, pair, reaches, relogBoth, seam, stored, storedStage } from './_trib.mjs';
import { slay, stageNow } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const QUEST = 'mv_bastard';
export const FJOL = 'fjol';
export const LARRIUS = 'larrius varro';
export const DOCK = '-6,-4';
export const FORT = 'Moonmoth Legion Fort, Interior';
/** The anchor of the way out (Fjol himself is gone from the killer's screen), and a spot by Larrius. */
export const DOCK_STATIC = 'ex_de_docks_center';
export const BESIDE = { x: 244, y: 1862, z: -350 };
/** On the dock beside Fjol (-48791, -30574, 483), the way out of the fort. */
export const BY_FJOL = { x: -48731, y: -30574, z: 490 };
export const INFO = { paid: '33010797316628781' };
export const PAY = 100;

/** The kill count of `rec` in the stored record of the character marked `m`. */
const storedKills = async (ctx, m, rec) => Object.entries((await stored(ctx, m)).kills ?? {}).find(([k]) => k.toLowerCase() === rec)?.[1] ?? 0;
/** The count on `c`'s engine once it reads `want`, else what it reads after `ms`. */
async function countSettles(ctx, c, want, ms = 30_000) {
  for (const until = Date.now() + ms; (await deadCount(c, FJOL)) !== want && Date.now() < until;) await ctx.sleep(1_000);
  await ctx.sleep(4_000); // a second credit, if one comes, comes with or after the first
  return deadCount(c, FJOL);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(DOCK)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'fj', FORT);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    await c.waitFor(standingExpr(LARRIUS), 180_000, `${c.name} sees Larrius Varro at the start`);
    await toughen(ctx, c, 3);
  }
  for (const c of [a, b]) {
    seam(ctx, c, `the walk to the dock at ${DOCK} is not played (Position)`);
    await scriptMove(ctx, c, LARRIUS, `Player->Position ${BY_FJOL.x} ${BY_FJOL.y} ${BY_FJOL.z} 0`, new RegExp(`^${DOCK}$`), 'on the dock');
    await c.waitFor(standingExpr(FJOL), 120_000, `${c.name} sees Fjol at ${DOCK}`);
  }

  // --- 1. A's own kill, beside a stranger.
  await moveNear(ctx, a, FJOL);
  await slay(ctx, a, FJOL);
  const first = await countSettles(ctx, a, 1);
  assert.equal(first, 1, `A killed Fjol and its engine counts ${first}`);
  if (!(await b.eval(standingExpr(FJOL)))) f.add("A's kill took Fjol out of B's world (a stranger)");
  assert.equal((await storedDocs(ctx)).length, 2, 'two characters are stored');

  // --- 2. The party, B leading: Fjol stands again, A helps, B kills.
  await partyUp(ctx, b, [[a, 'fj-a']]);
  const again = await a.waitFor(standingExpr(FJOL), 60_000, 'A sees the Fjol of the leader').then(() => true, () => false);
  if (again) {
    await moveNear(ctx, a, FJOL, { side: Math.PI });
    for (let i = 0; i < 2; i++) { await a.cmd(`hitn:${FJOL}:5`); await ctx.sleep(1_500); }
  } else f.add("A joined B's party and does not see the Fjol B still has to kill: it cannot help");
  await moveNear(ctx, b, FJOL);
  await slay(ctx, b, FJOL);
  const bn = await countSettles(ctx, b, 1);
  if (bn !== 1) f.add(`B killed Fjol and its engine counts ${bn}`);
  await ctx.sleep(6_000);
  if ((await deadCount(a, FJOL)) !== 1) f.add(`A helped B and its engine now counts ${await deadCount(a, FJOL)} dead Fjol: no line of Larrius fits (finding 642)`);
  for (const [who, m] of [['A', MARKS.a], ['B', MARKS.b]]) {
    const n = await storedKills(ctx, m, FJOL);
    if (n !== 1) f.add(`${who}'s stored record counts ${n} dead Fjol`);
  }
  ctx.log('ok: the second kill was looked at on both engines and in both records');

  // --- 3. Larrius pays each once.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    seam(ctx, c, `the walk to ${FORT} is not played (PositionCell)`);
    await scriptMove(ctx, c, DOCK_STATIC, `Player->PositionCell ${BESIDE.x} ${BESIDE.y} ${BESIDE.z} 0 "${FORT}"`, new RegExp(`^${FORT}$`, 'i'), 'in the fort');
    await c.waitFor(standingExpr(LARRIUS), 90_000, `${c.name} sees Larrius Varro`);
    const gold = await countOf(c, 'gold_001');
    try {
      await converse(ctx, c, LARRIUS, [{ topic: 'careless travelers', expectInfo: INFO.paid }], { side });
      await reaches(c, QUEST, 110, "Larrius's thanks");
      await ctx.sleep(3_000);
      if ((await countOf(c, 'gold_001')) !== gold + PAY) f.add(`${c.name} was paid ${(await countOf(c, 'gold_001')) - gold} drakes, ${PAY} expected`);
    } catch (e) { f.add(`${c.name} killed Fjol and Larrius does not pay: ${e.message}`); }
  }

  // --- 4. The relog and the records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'fj', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    if ((await stageNow(c, QUEST)) !== 110) f.add(`${c.name}'s journal reads ${await stageNow(c, QUEST)} after the relog`);
    const d = await stored(ctx, m);
    if (storedStage(d, QUEST) !== 110) f.add(`${c.name}'s record (${MARK} ${m}) holds ${QUEST} ${storedStage(d, QUEST)}`);
    if ((await storedKills(ctx, m, FJOL)) !== 1) f.add(`${c.name}'s record counts ${await storedKills(ctx, m, FJOL)} dead Fjol after the relog`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('Fjol killed by A, then by B with A helping');
  ctx.log('PASS: A killed Fjol, helped B kill him again, and both were paid once by Larrius; the count stayed 1 for each');
}
