// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1871: TWO TELVANNI CURE THE SAME KWAMA QUEEN FOR MASTER ARYON (HT_MineCure), EACH WITH THEIR OWN CAST
// (finding 480; docs/quest-audit/houses.md). Before the fix the cure was forwarded to the sim peer and the caster's own
// copy of the queen kept her blight, so stage 70 never came and Aryon's next tasks stayed shut. Read from Morrowind.esm
// (pinned by server/test/s1871plan.test.ts):
//   Aryon ("Tel Vos, Aryon's Chambers"), "mudan-mul egg mine":
//     3810172492017319811: HT_MineCure 10 and a menu; choice 1 = 13951190932475731227: 20 and the spell
//     cure_blight_target. 20592162652859231730 (>= 70): 100. 16507158082901630395: she is dead, no journal.
//   kwamaQueenMudan (on the queen, run on each player's own client): from stage 10, GetBlightDisease == 0 writes 70.
// What it proves (A and B, not a party):
//   1. Both take the task and the spell by real clicks (HT_MineCure 20).
//   2. Side by side at the queen, A casts the spell (spell stance, use key): A reads 70. B stays at 20.
//   3. B casts it at the same queen, already cured on the sim peer: B reads 70 too.
//   4. Both report to Aryon: 100 each. After a relog the stored records say the same.
// THE SEAMS (logged): Telvanni rank 5 (faction:), toughen, Restoration 100 and the magicka pool (prepareCast), the trips
// (PositionCell), the blighted kwama of the mine killed by hitn: (Fight 90: they come past the queen at the casters,
// stand in the bolt's way and break the cast).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the spot in the lair is open floor with a clear line to the queen; toughened
// characters outlast her; a cast lands within ten tries.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time (needs an engine bake with finding 480's fix).
import assert from 'node:assert/strict';
import { toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { RETAIL, SCRIPT_CLASSES_RULES, rowOf, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { castAt, prepareCast } from './_spell.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageNow, stageWithin, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const CURE = { quest: 'ht_minecure', giver: 'aryon', topic: 'mudan-mul egg mine', spell: 'cure_blight_target', queen: 'kwama queen_mudan' };
export const INFO = { offer: '3810172492017319811', taught: '13951190932475731227', done: '20592162652859231730', dead: '16507158082901630395' };
export const HOME = { name: "Tel Vos, Aryon's Chambers", at: [3806, 2935, 15760], via: 'in_t_l_door_01' };
export const MINE = { name: 'Mudan-Mul Egg Mine', at: [653, 1880, -1290], via: 'door_cavern_doors10' };
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const said = (r) => [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];

async function moveTo(ctx, c, from, to, dx = 0) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the way between is not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x + dx} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}
/** What in_egg_kwama_blight_lev puts in the mine for a low-level party. */
export const GUARDS = ['kwama worker blighted', 'kwama forager blighted', 'kwama warrior blighted'];
/** Kills every living guard near `c`: the hook strikes the nearest living one and says when there is none left. */
async function clear(ctx, c) {
  seam(ctx, c, 'the blighted kwama around the queen killed by hitn:');
  const none = () => c.logMatches(/mpTestHit: no victim/).length;
  for (const rec of GUARDS) {
    for (let i = 0; i < 12; i++) {
      const n = none();
      await c.cmd(`hitn:${rec}:400`);
      await ctx.sleep(1_500);
      if (none() > n) break;
      if (i === 11) ctx.log(`  (${c.name}: still a living ${rec} in the cell after 12 blows)`);
    }
  }
}
/** Real casts at the queen until this character's own journal reads 70. Returns the casts, or -1. */
async function cureUntil70(ctx, c, max = 10) {
  for (let i = 1; i <= max; i++) {
    const q = await rowOf(c, CURE.queen);
    assert.ok(q && q.dead !== true, `${c.name}: the queen is ${q ? 'dead' : 'not in sight'} before cast ${i}`);
    await castAt(c, ctx, q);
    if (await stageWithin(c, CURE.quest, 70, 4_000)) return i;
  }
  return -1;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('10,14')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'mc', HOME.name);

  // --- 1. both take the task and learn the spell.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await c.waitFor(standingExpr(CURE.giver), 180_000, `${c.name} sees Aryon`);
    seam(ctx, c, 'Telvanni rank 5 by the faction: hook');
    await c.cmd('faction:telvanni:5');
    await converse(ctx, c, CURE.giver, [{ topic: CURE.topic, expectInfo: INFO.offer }, { choice: 1, expectInfo: INFO.taught }], { side });
    await reaches(c, CURE.quest, 20, `Aryon's lesson (INFO ${INFO.taught})`);
    await toughen(ctx, c, 6);
    await prepareCast(c, ctx, CURE.spell, 'restoration');
  }
  ctx.log('ok: 1. A and B hold HT_MineCure 20 and the spell');

  // --- 2. A cures her; B, beside A, does not move.
  await moveTo(ctx, a, HOME, MINE, -60);
  await moveTo(ctx, b, HOME, MINE, 60);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(CURE.queen), 120_000, `${c.name} sees the queen`);
    assert.equal(await stageNow(c, CURE.quest), 20, `${c.name} moved to ${await stageNow(c, CURE.quest)} at the queen before any cast`);
  }
  await clear(ctx, a);
  for (const c of [a, b]) await c.cmd('stance:spell');
  const na = await cureUntil70(ctx, a);
  assert.ok(na > 0, `A's ${CURE.spell} never wrote ${CURE.quest} 70 (finding 480: the cure stayed on the sim peer), or no cast landed`);
  ctx.log(`ok: 2. A cured the queen (cast ${na}): HT_MineCure 70`);
  await ctx.sleep(10_000);
  if ((await stageNow(b, CURE.quest)) !== 20) f.add(`A's cure moved B to ${await stageNow(b, CURE.quest)}`);

  // --- 3. B cures the same queen.
  if ((await stageNow(b, CURE.quest)) === 20) {
    const nb = await cureUntil70(ctx, b);
    if (nb < 0) f.add(`B's ${CURE.spell} never wrote ${CURE.quest} 70 after A had cured the same queen: A's cure strands B`);
    else ctx.log(`ok: 3. B cured the same queen (cast ${nb}): HT_MineCure 70`);
  }

  // --- 4. both report.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    if ((await stageNow(c, CURE.quest)) !== 70) continue;
    await moveTo(ctx, c, MINE, HOME);
    await c.waitFor(standingExpr(CURE.giver), 120_000, `${c.name} sees Aryon again`);
    const r = await converse(ctx, c, CURE.giver, [{ topic: CURE.topic }], { side });
    if (said(r).includes(INFO.dead)) f.add(`Aryon told ${c.name} the queen is dead`);
    if (!(await stageWithin(c, CURE.quest, 100, 20_000))) f.add(`${c.name}'s report left ${CURE.quest} at ${await stageNow(c, CURE.quest)} (INFO ${r.info}, wanted ${INFO.done})`);
  }
  f.check('two cures for one queen');
  ctx.log('ok: 4. Aryon paid both: HT_MineCure 100');

  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'mc', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    assert.equal(await stageNow(c, CURE.quest), 100, `${c.name}'s ${CURE.quest} after the relog`);
    assert.equal(storedStage(await stored(ctx, m), CURE.quest), 100, `${c.name}'s stored ${CURE.quest}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two strangers cured the same kwama queen, each with their own cast, and Aryon paid both');
}
