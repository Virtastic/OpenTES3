// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1443: THE REDORAN COWARD'S DUEL (HR_CowardDisgrace): TWO NPCs FIGHT EACH OTHER IN THE VIVEC ARENA PIT,
// FOR TWO PLAYERS (OT3-1044: s496 and s1180 use the arena blocks where the CHARACTER fights; this is
// the one block where Rothis Nethan and Brethas Deras fight EACH OTHER, a peer-simulated NPC against
// NPC fight whose death line writes the journal). Read from Morrowind.esm (pinned by
// server/test/s1440plan.test.ts):
//   Faral Retheran ("Vivec, Redoran Treasury"), "duel": 10237313881527310050 (HR_RedasTomb >= 100):
//     HR_CowardDisgrace 10;  101011560431457346 (>= 70): 100, Redoran rep, Disable both duellists.
//   Rothis Nethan ("Vivec, The Flowers of Gold"), "duel": the menu 2614955922320027123 (>= 10, ten
//     p_restore_health_s), choice 1 = 18423031934574329: HR_CowardDisgrace 50 (his potions).
//   vivecArenaScript on the pit's hidden ring, on CellChanged under the GLOBAL DuelActive, at
//     HR_CowardDisgrace == 50 and both alive: Rothis -> (840 1 -325), Brethas Deras -> (-840 1 -325)
//     in "Vivec, Arena Pit", Rothis StartCombat Brethas, DuelActive 1.
//   brerasScript: with the PC in the arena, Brethas's OnDeath writes HR_CowardDisgrace 70, DuelActive 0;
//   rothisScript does the same on Rothis's death, so either end of the duel is worth 70.
//   Brethas stands in "Vivec, Elven Nations Cornerclub", Rothis in the Flowers of Gold.
// What it proves (A and B both start the quest by real clicks; not a party):
//   1. A takes Rothis's challenge (50: his potions and disposition are SEAMS); B stays at 10 and waits in
//      Brethas's club. A enters the pit: the ring brings Rothis and Brethas for A (a missed fetch is a
//      FINDING and fetched). They fight each other; A does not strike (up to 150 s; then A finishes
//      Brethas, logged). HR_CowardDisgrace 70 for A and DuelActive 0.
//   2. Meanwhile Brethas stands in his club for B the whole time and B's journal, globals and clock do
//      not move: A's PositionCell of the duellists was A's phase alone.
//   3. A reports to Faral (101011560431457346: 100) and both duellists are disabled for A. B, in the
//      Flowers of Gold, still sees Rothis, and in the club Brethas.
//   4. B takes the challenge (50), enters the empty pit: the ring brings the duellists for B (A's win
//      and DuelActive did not stop it), the fight goes the same way: 70, then Faral: 100.
//   5. Both relog: the stored records hold 100 for both and neither character's opponents are gone for
//      the other.
// THE SEAMS (logged): HR_RedasTomb 100 (quest:), the ten potions (an AddItem line), Rothis's disposition
// 50, the trips (PositionCell by mwscript: on a door), toughen.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the cells above are valid ?start= and PositionCell names; the
// two duellists, AT HR_CowardDisgrace 50, are brought for A although B (at 10) shares the world; the
// fight ends by itself (either winner is worth 70).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, mirror, pick, toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { stageExpr } from './_dialogue.mjs';
import { RETAIL, deadExpr, killUntil, srvEvents, standingExpr, goneExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, runLine, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';
import { reCell } from './_house.mjs';
import { HALL as ARENA } from './s496-arena-duels-two-lines.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;

export const QUEST = 'hr_cowarddisgrace';
export const INFO = { take: '10237313881527310050', menu: '2614955922320027123', accept: '18423031934574329', paid: '101011560431457346' };
export const HALL = {
  treasury: { name: 'Vivec, Redoran Treasury', at: [-200, -4, -264], via: 'in_velothismall_ndoor_01' },
  flowers: { name: 'Vivec, The Flowers of Gold', at: [330, 188, -375], via: 'in_velothismall_ndoor_01' },
  club: { name: 'Vivec, Elven Nations Cornerclub', at: [-550, 175, -507], via: 'in_velothismall_ndoor_01' },
  pit: { ...ARENA.pit },
};
const ROTHIS = 'rothis nethan', BRETHAS = 'brethas deras', FARAL = 'faral retheran', POTION = 'p_restore_health_s';
const globalNow = async (c, name) => pick(await mirror(c, 'globalVars'), name) ?? null;
const watch = async (c) => ({ q: await stageNow(c, QUEST), duel: await globalNow(c, 'duelactive') });
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk is not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, reCell(to.name), `placed in ${to.name}`);
}

/** The ring should have brought both duellists for `c`; a miss is a FINDING and they are fetched. */
async function duellistsIn(ctx, c, f) {
  const both = `${standingExpr(ROTHIS)} && ${standingExpr(BRETHAS)}`;
  if (await c.waitFor(both, 60_000, 'x').then(() => true, () => false)) { ctx.log(`ok: vivecArenaScript brought Rothis and Brethas into the pit for ${c.name}`); return; }
  f.add(`the duellists were not brought into the Arena Pit for ${c.name} (vivecArenaScript on CellChanged; DuelActive ${await globalNow(c, 'duelactive')})`);
  seam(ctx, c, 'both duellists fetched into the pit with PositionCell and Rothis set on Brethas (the ring did not)');
  await runLine(ctx, c, HALL.pit.via, `${JSON.stringify(ROTHIS)}->PositionCell 840 1 -325 270 "${HALL.pit.name}"`);
  await runLine(ctx, c, HALL.pit.via, `${JSON.stringify(BRETHAS)}->PositionCell -840 1 -325 270 "${HALL.pit.name}"`);
  await runLine(ctx, c, HALL.pit.via, `${JSON.stringify(ROTHIS)}->StartCombat ${JSON.stringify(BRETHAS)}`);
  await c.waitFor(both, 60_000, `${c.name} sees both duellists in the pit even after the fetch`);
}

const hpNow = async (c, id) => { const r = pick(await mirror(c, 'actorProbe'), id); return typeof r?.hp === 'number' ? r.hp : null; };

/** `c` stands in the pit and the two fight; returns 'fight' (the NPCs settled it) or 'assist'.
 *  Neither one hurt after 45 s = they stand there (the ring's StartCombat of an NPC by an NPC was
 *  lost): a FINDING, and Rothis is set on Brethas once more. */
async function watchDuel(ctx, c, f) {
  const done = `(${stageExpr(QUEST, 70)})`;
  const start = Date.now(), until = start + 150_000;
  const first = [await hpNow(c, ROTHIS), await hpNow(c, BRETHAS)];
  let low = first, asked = false;
  while (Date.now() < until) {
    if (await c.eval(done)) return 'fight';
    if (await c.eval(deadExpr(ROTHIS))) {
      ctx.log(`  (${c.name}: Rothis lost the duel; rothisScript's OnDeath writes 70 too)`);
      return 'fight';
    }
    const now = [await hpNow(c, ROTHIS), await hpNow(c, BRETHAS)];
    low = low.map((v, i) => (now[i] === null ? v : Math.min(v ?? now[i], now[i])));
    if (!asked && Date.now() - start > 45_000 && first.some((v) => v !== null) && low.every((v, i) => first[i] === null || v >= first[i])) {
      asked = true;
      f.add(`Rothis and Brethas stand in the pit and do not fight for ${c.name}: health ${first.join(' and ')} at the start, never lower in 45 s`);
      seam(ctx, c, 'Rothis set on Brethas again (StartCombat by mwscript:)');
      await runLine(ctx, c, HALL.pit.via, `${JSON.stringify(ROTHIS)}->StartCombat ${JSON.stringify(BRETHAS)}`);
    }
    await ctx.sleep(2_000);
  }
  seam(ctx, c, 'the NPC-against-NPC fight did not end in 150 s: the player finishes Brethas (hitn: through the peer)');
  const k = await killUntil(ctx, c, BRETHAS, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(k.n >= 0, `${c.name} never finished Brethas Deras (${k.how}${k.why ? `: ${k.why}` : ''})`);
  return 'assist';
}

async function takeChallenge(ctx, c, side) {
  seam(ctx, c, `ten ${POTION} by an AddItem line and Rothis's disposition 50 (the potions' shop and the talk before are not played)`);
  const had = await countOf(c, POTION);
  await runLine(ctx, c, ROTHIS, `Player->AddItem ${POTION} 10`);
  for (const until = Date.now() + 30_000; (await countOf(c, POTION)) < had + 10 && Date.now() < until;) await ctx.sleep(1_000);
  await c.cmd(`mwscript:${ROTHIS}:ModDisposition 50`);
  await ctx.sleep(1_000);
  await converse(ctx, c, ROTHIS, [{ topic: 'duel', expectInfo: INFO.menu }, { choice: 1, expectInfo: INFO.accept }], { side });
  await reaches(c, QUEST, 50, `Rothis's challenge (INFO ${INFO.accept})`);
}

async function inPit(ctx, c, from, f, label) {
  await toughen(ctx, c, 3);
  await moveTo(ctx, c, from, HALL.pit);
  await duellistsIn(ctx, c, f);
  const how = await watchDuel(ctx, c, f);
  await reaches(c, QUEST, 70, `a duellist's death in the arena (brerasScript / rothisScript OnDeath), ${label}`, 60_000);
  if (Number(await globalNow(c, 'duelactive')) !== 0) f.add(`${c.name}'s DuelActive reads ${await globalNow(c, 'duelactive')} after the duel (the loser's script sets 0)`);
  ctx.log(`ok: ${c.name} reached ${QUEST} 70 (${how === 'fight' ? 'the duellists settled it themselves' : 'the player finished Brethas'})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'cd', HALL.treasury.name);
  for (const c of [a, b]) await c.waitFor(standingExpr(FARAL), 180_000, `${c.name} sees Faral Retheran in "${HALL.treasury.name}"`);

  // --- 0. both take the quest.
  for (const c of [a, b]) await stageByHook(ctx, c, 'hr_redastomb', 100, "the line before Faral's duel (the plan's seam)");
  await converse(ctx, a, FARAL, [{ topic: 'duel', expectInfo: INFO.take }]);
  await converse(ctx, b, FARAL, [{ topic: 'duel', expectInfo: INFO.take }], { side: Math.PI });
  for (const c of [a, b]) await reaches(c, QUEST, 10, `Faral's "duel" (INFO ${INFO.take})`);
  ctx.log(`ok: both hold ${QUEST} 10 by real clicks`);

  // --- 1. A takes Rothis's challenge; B waits in Brethas's club.
  await moveTo(ctx, a, HALL.treasury, HALL.flowers);
  await a.waitFor(standingExpr(ROTHIS), 120_000, 'A sees Rothis Nethan in the Flowers of Gold');
  await takeChallenge(ctx, a, 0);
  await moveTo(ctx, b, HALL.treasury, HALL.club);
  await b.waitFor(standingExpr(BRETHAS), 120_000, 'B sees Brethas Deras in his club');
  const b0 = await watch(b), tb0 = await timeOf(b);
  assert.equal(b0.q, 10, 'B is not at 10 before A fights');

  // --- 2. A's duel in the pit.
  await inPit(ctx, a, HALL.flowers, f, 'A');
  await ctx.sleep(3_000);
  const b1 = await watch(b), tb1 = await timeOf(b);
  if (JSON.stringify(b1) !== JSON.stringify(b0)) f.add(`A's duel moved B: ${JSON.stringify(b0)} -> ${JSON.stringify(b1)}`);
  if (Number.isFinite(tb1.abs) && Number.isFinite(tb0.abs) && tb1.abs - tb0.abs > 12) f.add(`B's clock moved ${(tb1.abs - tb0.abs).toFixed(1)} h during A's duel`);
  if (!(await b.eval(standingExpr(BRETHAS)))) f.add("Brethas Deras left his club on B's screen while A's duel ran: A's PositionCell of him reached B's world");

  // --- 3. A reports; the duellists are disabled for A only.
  await moveTo(ctx, a, HALL.pit, HALL.treasury);
  await a.waitFor(standingExpr(FARAL), 120_000, 'A sees Faral again');
  await converse(ctx, a, FARAL, [{ topic: 'duel', expectInfo: INFO.paid }]);
  await reaches(a, QUEST, 100, `Faral's pay (INFO ${INFO.paid})`);
  await moveTo(ctx, a, HALL.treasury, HALL.flowers);
  await ctx.sleep(5_000);
  if (!(await a.waitFor(goneExpr(ROTHIS), 60_000, 'x').then(() => true, () => false))) f.add("Rothis Nethan still stands for A after Faral's 100 line (it disables both)");
  await moveTo(ctx, b, HALL.club, HALL.flowers);
  if (!(await b.waitFor(standingExpr(ROTHIS), 120_000, 'x').then(() => true, () => false))) f.add("Rothis Nethan does not stand in the Flowers of Gold for B after A's quest ended: Faral's Disable reached B");
  ctx.log("ok: A's quest is 100 and A's duellists are gone; B still sees Rothis, and Brethas stood in his club all along");

  // --- 4. B's own duel, the pit empty of A.
  await takeChallenge(ctx, b, Math.PI);
  assert.equal(await stageNow(a, QUEST), 100, "B's challenge moved A's journal");
  await inPit(ctx, b, HALL.flowers, f, 'B');
  assert.equal(await stageNow(a, QUEST), 100, "B's duel moved A's journal");
  await moveTo(ctx, b, HALL.pit, HALL.treasury);
  await b.waitFor(standingExpr(FARAL), 120_000, 'B sees Faral again');
  await converse(ctx, b, FARAL, [{ topic: 'duel', expectInfo: INFO.paid }], { side: Math.PI });
  await reaches(b, QUEST, 100, `Faral's pay for B (INFO ${INFO.paid})`);
  ctx.log(`forks on the server: ${JSON.stringify(srvEvents(ctx, 'phase.fork').filter((e) => [ROTHIS, BRETHAS].includes(String(e.refId).toLowerCase())).map((e) => `${e.refId} fork by ${e.attacker}`))}`);

  // --- 5. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'cd', boot);
  assert.equal(await stageNow(a, QUEST), 100, `A's ${QUEST} after the relog`);
  assert.equal(await stageNow(b, QUEST), 100, `B's ${QUEST} after the relog`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, `A's stored ${QUEST}`);
  assert.equal(storedStage(sb, QUEST), 100, `B's stored ${QUEST}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Redoran coward duel for two players');
  ctx.log("PASS: A and B each had Rothis and Brethas brought into the Vivec Arena Pit for their own duel and were paid by Faral; neither one's duellists were moved, disabled or killed for the other");
}
