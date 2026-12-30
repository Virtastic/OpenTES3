// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1185: ONE GREAT HOUSE EACH, BY REAL DIALOGUE AT ALL THREE HOUSES, AND THE WORLD EACH MEMBERSHIP
// SHAPES (OT3-1030: the exclusive House choice; s490 covers Hlaalu against a Redoran joined by
// hook, s457 one member and one outsider at Nileno). A joins Redoran at Neminda, B joins Telvanni at
// Raven Omayn; then each asks the two other Houses and must be refused by the line for ITS OWN
// House, never the other player's. Read from Morrowind.esm (pinned by server/test/s1185plan.test.ts):
//   Neminda ("Ald-ruhn, Redoran Council Entrance"), "join house redoran": the menu
//     571631012022329261 (2 / 1 / 3); choice 2 = 11940141231877526804: PCJoinFaction "Redoran";
//     a Telvanni: 2416015606243707519; a Hlaalu: 2250155891410418152; a member:
//     2463537441079428065 ("You have already been adopted by House Redoran").
//   Raven Omayn ("Sadrith Mora, Telvanni Council House"), "join house telvanni": 1824988641169625693
//     (2 / 3), choice 2 = 10300177263078510013 (1 / 3 / 4), choice 1 = 66412384717816339:
//     PCJoinFaction "Telvanni"; a Redoran: 10687175821385616052; a Hlaalu: 21226244741216515056.
//   Nileno Dorvayn ("Balmora, Hlaalu Council Manor"), "join house hlaalu": a Telvanni:
//     31479245142979411597; a Redoran: 462621715288623534.
//   Banden Indarys ("Indarys Manor"), bandenIndarysScript on CellChanged: Enable while GetPCRank
//     "Redoran" == -1, else Disable: the Redoran stronghold's rival lord is not there for a Redoran.
//     The scanner's tables carry no row for him (his script reads the player, not a story global),
//     so whether the disable stays one character's is exactly what step 5 asks.
// What it proves:
//   1. A joins Redoran by real clicks; B, beside A, is not a member.
//   2. In the Telvanni Council House B joins by real clicks; A is refused as a Redoran
//      (10687175821385616052) and stays outside Telvanni. B's join does not make A a Telvanni.
//   3. At Nileno, A gets the Redoran refusal and B the Telvanni one; neither becomes Hlaalu.
//   4. At Neminda, B gets the Telvanni refusal, A "already adopted".
//   5. Both stand in Indarys Manor at once: Banden is not there for A (Redoran) and stands for B
//      (Telvanni), for 20 s (FINDINGS: one character's disable reached the other, either way).
//   6. Both relog: A holds redoran only, B telvanni only, on the engine and on the stored records.
// A refusal for the OTHER player's House (e.g. Nileno telling A "you already belong to House
// Telvanni") is a FINDING: a membership leaked into another character's dialogue.
// THE SEAMS (logged): the trips (mwscript: PositionCell on a door of the hall left); a join the
// rank-0 requirements refuse falls back to the faction: hook (WARN, as _contract.mjs).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a fresh ?start= character meets the joins' requirements
// (s486/s487 joined both ways); "Indarys Manor" may be entered by PositionCell before any
// stronghold exists.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, faction: only as the fallback). Unrun at
// commit time (node --check and server/test/s1185plan.test.ts only).
import assert from 'node:assert/strict';
import { factionOf, mirror } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { goodbye } from './_dialogue.mjs';
import { RETAIL, goneExpr, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, relogBoth, seam, stored } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

export const INFO = {
  redoranMenu: '571631012022329261', redoranJoin: '11940141231877526804', redoranHasTelvanni: '2416015606243707519',
  redoranHasHlaalu: '2250155891410418152', redoranAlready: '2463537441079428065',
  telvanniMenu: '1824988641169625693', telvanniSure: '10300177263078510013', telvanniJoin: '66412384717816339',
  telvanniHasRedoran: '10687175821385616052', telvanniHasHlaalu: '21226244741216515056',
  hlaaluHasTelvanni: '31479245142979411597', hlaaluHasRedoran: '462621715288623534',
};
export const HALL = {
  redoran: { name: 'Ald-ruhn, Redoran Council Entrance', at: [881, 1038, -80], via: 'in_ar_door_01', npc: 'neminda', topic: 'join house redoran' },
  telvanni: { name: 'Sadrith Mora, Telvanni Council House', at: [-221, 329, 370], via: 'in_t_door_small', npc: 'raven omayn', topic: 'join house telvanni' },
  hlaalu: { name: 'Balmora, Hlaalu Council Manor', at: [75, 267, 40], via: 'in_hlaalu_loaddoor_01', npc: 'nileno dorvayn', topic: 'join house hlaalu' },
  manor: { name: 'Indarys Manor', at: [139, -601, -1250], via: 'in_r_s_door_01' },
};
const LORD = 'banden indarys';
const HOUSES = ['redoran', 'telvanni', 'hlaalu'];
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const memberOf = async (c, f) => { const v = await factionOf(c, f); return v !== undefined && v !== null && String(v) !== ''; };
const answeredBy = (r) => [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
const houses = async (c) => { const out = []; for (const h of HOUSES) if (await memberOf(c, h)) out.push(h); return out; };

async function moveBoth(ctx, a, b, from, to) {
  for (const [c, side] of [[a, 0], [b, 80]]) {
    const [x, y, z] = to.at;
    seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the travel between is not played)`);
    await scriptMove(ctx, c, from.via, `Player->PositionCell ${x + side} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
  }
  if (to.npc) for (const c of [a, b]) await c.waitFor(standingExpr(to.npc), 120_000, `${c.name} sees ${to.npc} in "${to.name}"`);
}

/** The real join (`steps` after the topic); the faction: hook only when the requirements refuse. */
async function join(ctx, c, hall, faction, steps, side) {
  await converse(ctx, c, hall.npc, [{ topic: hall.topic }, ...steps], { side, keepOpen: true }).catch((e) => ctx.log(`  (${c.name}: the join conversation stopped: ${e.message})`));
  for (const until = Date.now() + 10_000; Date.now() < until && !(await memberOf(c, faction));) await ctx.sleep(500);
  await goodbye(c).catch(() => {});
  if (await memberOf(c, faction)) return true;
  ctx.log(`WARN: ${c.name}: the real join did not make ${c.name} a member of ${faction} (the rank-0 requirements refusal answered?); joining through the faction: hook`);
  seam(ctx, c, `${faction} joined with the faction: hook`);
  await c.cmd(`faction:${faction}:1`);
  for (const until = Date.now() + 30_000; Date.now() < until && !(await memberOf(c, faction));) await ctx.sleep(500);
  assert.ok(await memberOf(c, faction), `${c.name} is not a member of ${faction} even after the faction: hook`);
  return false;
}

/** `c` asks `hall`'s join topic and must get `want` (its own House's refusal); `wrong` lists the
 *  refusals that would name the other player's House. */
async function refused(ctx, f, c, hall, want, wrong, side) {
  const r = await converse(ctx, c, hall.npc, [{ topic: hall.topic }], { side });
  const said = answeredBy(r);
  for (const [w, why] of wrong) if (said.includes(w)) f.add(`${hall.npc} answered ${c.name} with INFO ${w} (${why}): another character's House reached ${c.name}'s dialogue`);
  if (!said.includes(want)) f.add(`${hall.npc} answered ${c.name}'s "${hall.topic}" with INFO ${r.info}, not ${want}`);
  else ctx.log(`ok: ${hall.npc} refused ${c.name} with its own House's line (${want})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'gh', HALL.redoran.name);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(HALL.redoran.npc), 180_000, `${c.name} sees Neminda in "${HALL.redoran.name}"`);
    assert.deepEqual(await houses(c), [], `${c.name} already belongs to a Great House`);
  }

  // --- 1. A joins Redoran.
  const realA = await join(ctx, a, HALL.redoran, 'redoran', [{ choice: 2, expectInfo: INFO.redoranJoin }], 0);
  await ctx.sleep(4_000);
  assert.deepEqual(await houses(a), ['redoran'], 'A\'s Houses after joining Redoran');
  assert.deepEqual(await houses(b), [], 'A\'s join made B a member of a House');
  ctx.log(`ok: A joined Redoran (${realA ? 'real dialogue' : 'faction: hook'}); B is not a member`);

  // --- 2. B joins Telvanni; A is refused there.
  await moveBoth(ctx, a, b, HALL.redoran, HALL.telvanni);
  const realB = await join(ctx, b, HALL.telvanni, 'telvanni', [{ choice: 2, expectInfo: INFO.telvanniSure }, { choice: 1, expectInfo: INFO.telvanniJoin }], Math.PI);
  await ctx.sleep(4_000);
  assert.deepEqual(await houses(b), ['telvanni'], 'B\'s Houses after joining Telvanni');
  await refused(ctx, f, a, HALL.telvanni, INFO.telvanniHasRedoran, [[INFO.telvanniHasHlaalu, 'already Hlaalu'], [INFO.telvanniMenu, 'the join menu for a Redoran']], 0);
  assert.deepEqual(await houses(a), ['redoran'], 'A\'s Houses after asking Raven Omayn');
  ctx.log(`ok: B joined Telvanni (${realB ? 'real dialogue' : 'faction: hook'}); A, a Redoran, was refused`);

  // --- 3. Nileno refuses each for its own House.
  await moveBoth(ctx, a, b, HALL.telvanni, HALL.hlaalu);
  await refused(ctx, f, a, HALL.hlaalu, INFO.hlaaluHasRedoran, [[INFO.hlaaluHasTelvanni, 'already Telvanni: B\'s House']], 0);
  await refused(ctx, f, b, HALL.hlaalu, INFO.hlaaluHasTelvanni, [[INFO.hlaaluHasRedoran, 'already Redoran: A\'s House']], Math.PI);
  for (const c of [a, b]) assert.ok(!(await memberOf(c, 'hlaalu')), `${c.name} became a member of Hlaalu`);

  // --- 4. Neminda: B refused as a Telvanni, A already adopted.
  await moveBoth(ctx, a, b, HALL.hlaalu, HALL.redoran);
  await refused(ctx, f, b, HALL.redoran, INFO.redoranHasTelvanni, [[INFO.redoranAlready, 'already adopted: A\'s membership'], [INFO.redoranHasHlaalu, 'already Hlaalu']], Math.PI);
  await refused(ctx, f, a, HALL.redoran, INFO.redoranAlready, [[INFO.redoranHasTelvanni, 'already Telvanni: B\'s House']], 0);

  // --- 5. Indarys Manor: the rival lord is there for B only.
  await moveBoth(ctx, a, b, HALL.redoran, HALL.manor);
  await ctx.sleep(5_000); // CellChanged: bandenIndarysScript on each engine
  const shownB = await b.waitFor(standingExpr(LORD), 60_000, 'x').then(() => true, () => false);
  if (!shownB) f.add(`Banden Indarys is not in Indarys Manor for B, a Telvanni (${JSON.stringify((await mirror(b, 'actorProbeOff'))[LORD] ?? 'absent')}): A's Redoran membership disabled him for B`);
  const hiddenA = await a.waitFor(goneExpr(LORD), 60_000, 'x').then(() => true, () => false);
  if (!hiddenA) f.add('Banden Indarys stands in Indarys Manor for A, a Redoran (bandenIndarysScript disables him for a Redoran): the peer\'s or B\'s copy won');
  if (shownB && hiddenA) {
    for (let i = 0; i < 10; i++) {
      if (!(await b.eval(standingExpr(LORD)))) { f.add(`Banden Indarys left B's screen ${i * 2} s after both stood in the manor`); break; }
      if (await a.eval(standingExpr(LORD))) { f.add(`Banden Indarys came back on A's screen ${i * 2} s after both stood in the manor`); break; }
      await ctx.sleep(2_000);
    }
    ctx.log('ok: in Indarys Manor Banden stands for B (Telvanni) and is not there for A (Redoran)');
  }

  // --- 6. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'gh', boot);
  assert.deepEqual(await houses(a), ['redoran'], 'A\'s Houses after the relog');
  assert.deepEqual(await houses(b), ['telvanni'], 'B\'s Houses after the relog');
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  const storedHouses = (d) => HOUSES.filter((h) => Object.keys(d?.factions ?? {}).some((k) => k.toLowerCase() === h));
  assert.deepEqual(storedHouses(sa), ['redoran'], `A's stored factions ${JSON.stringify(sa.factions ?? {})}`);
  assert.deepEqual(storedHouses(sb), ['telvanni'], `B's stored factions ${JSON.stringify(sb.factions ?? {})}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('one Great House each for two players');
  ctx.log('PASS: A joined Redoran and B Telvanni by real dialogue; each House refused the other player for that player\'s own House; Indarys Manor\'s lord follows each one\'s membership');
}
