// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1182: THE HLAALU LINE END FOR TWO PLAYERS, TWO ENDINGS: A KILLS ORVAS DREN, B MAKES A DEAL WITH
// HIM (OT3-1030: docs/FULLGAME-COVERAGE.md had no scenario for the Hlaalu line end, HH_WinSaryoni
// and HH_WinCamonna, Vedam Dren's two last tasks; both endings raise the character twice, to
// Grandmaster). Read from Morrowind.esm (pinned by server/test/s1182plan.test.ts), all at Duke Vedam
// Dren ("Ebonheart, Grand Council Chambers") unless named:
//   HH_WinSaryoni  "control the ordinators" (Hlaalu pcRank 7) = 62974736131015446: 10 and the
//                  key to the Archcanon's quarters. Tholer Saryoni ("Vivec, High Fane"), "ordinators
//                  have failed" (Hlaalu pcRank 7) = 284814946197612674: 50; with the Robe of St
//                  Roris (SEAM: Assemanu is not played), "control the ordinators" =
//                  19912311301638426264, choice 1 = 905325665237516558: robe taken, 70. Vedam
//                  (>= 70) = 1053715775136832877: 100.
//   HH_WinCamonna  "camonna tong" (HH_WinSaryoni >= 100) = 2452743022597673: 10. Then, in the
//                  engine's order:
//                    834312189174612450  Hlaalu, Orvas Dren Dead > 0, HH_WinSaryoni >= 100:
//                                        110 and PCRaiseRank "Hlaalu" twice (the killer's end);
//                    14807917288444646   HH_WinCamonna >= 50: 100 and two ranks (the deal's end);
//                    22583368082715200   HH_WinCamonna >= 10: no result ("go and see him").
//                  Orvas Dren ("Dren Plantation, Dren's Villa"), "camonna tong" with B6_DrenHortator
//                  >= 50 and HH_WinCamonna >= 10 = 1354715659174455717: 50 (his Hortator support
//                  stands for the deal).
// Orvas's death writes no stage (story-kills.json: Vedam's Dead line is the record), so the ending
// hangs on each character's own dead count of him: one character's kill reaching another's would
// hand the second Grandmaster for nothing.
// What it proves (both Hlaalu rank 8, 1-based: pcRank 7; not a party):
//   1. A plays HH_WinSaryoni by real clicks to 100 (Vedam, Tholer twice, Vedam). B, beside Vedam
//      through A's first and last step, does not move.
//   2. Both take HH_WinCamonna 10 from Vedam by real clicks (B's HH_WinSaryoni 100 is a SEAM).
//   3. A kills Orvas Dren in his villa with blows through the peer (hitn:; he is not hostile by
//      default, so the fight is A's private fork).
//   4. B asks Vedam: the "go and see him" line (22583368082715200), NOT the Orvas-is-dead line
//      (834312189174612450, FINDING: A's kill reached B's dead count). A asks: 834312189174612450:
//      HH_WinCamonna 110, rank 8 -> 10.
//   5. B walks into the villa: Orvas stands for B and makes the deal (B6_DrenHortator 50 is a
//      SEAM, the planner's own): HH_WinCamonna 50; back at Vedam: 14807917288444646: 100, two ranks.
//   6. Neither one's journal or rank moved on the other's steps; both relog; the stored records hold
//      A at HH_WinCamonna 110 and HH_WinSaryoni 100, B at HH_WinCamonna 100.
// THE SEAMS (logged): Hlaalu rank 8 (faction:), the robe (give:), B's HH_WinSaryoni 100 and
// B6_DrenHortator 50 (quest:), the trips (mwscript: PositionCell on a door of the hall left), toughen.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the faction: hook's rank is 1-based (8 = pcRank 7); a
// ?start= character knows none of the topics (each is taught with topic: and logged, _contract.mjs
// converse); a toughened A outlasts Orvas and whoever of his household joins the fight; B can walk
// into the villa after A's fight without being attacked.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, give:, mwscript:, hitn:). Unrun at
// commit time (node --check and server/test/s1182plan.test.ts only).
import assert from 'node:assert/strict';
import { countOf, factionOf, toughen } from './_journey.mjs';
import { handOver, scriptMove } from './_contract.mjs';
import { RETAIL, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 55 * 60_000;

export const HLAALU = { faction: 'hlaalu', rank: 8, duke: 'vedam dren', archcanon: 'tholer saryoni', target: 'orvas dren druglord' };
const SARYONI = 'hh_winsaryoni', CAMONNA = 'hh_wincamonna', DREN_HORT = 'b6_drenhortator', ROBE = 'robe of st roris';
export const INFO = {
  saryoniTake: '62974736131015446', failed: '284814946197612674', robeMenu: '19912311301638426264', robeGiven: '905325665237516558',
  saryoniDone: '1053715775136832877', camonnaTake: '2452743022597673', killedOrvas: '834312189174612450', dealDone: '14807917288444646',
  goSee: '22583368082715200', deal: '1354715659174455717',
};
export const HALL = {
  council: { name: 'Ebonheart, Grand Council Chambers', at: [-395, -80, 410], via: 'in_impsmall_loaddoor_01' },
  fane: { name: 'Vivec, High Fane', at: [-997, 604, -610], via: 'in_velothismall_ndoor_01' },
  villa: { name: "Dren Plantation, Dren's Villa", at: [3295, 3294, 16230], via: 'in_hlaalu_loaddoor_01' },
};
const re = (h) => new RegExp(`^${h.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const rankOf = async (c) => Number(String((await factionOf(c, HLAALU.faction)) ?? '0|').split('|')[0]) || 0;
const answeredBy = (r) => [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
const watch = async (c) => ({ saryoni: await stageNow(c, SARYONI), camonna: await stageNow(c, CAMONNA), rank: await rankOf(c) });

async function moveTo(ctx, c, from, to) {
  const [x, y, z] = to.at;
  seam(ctx, c, `from "${from.name}" to "${to.name}" by PositionCell (the walk and the travel between are not played)`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${x} ${y} ${z} 0 "${to.name}"`, re(to), `placed in ${to.name}`);
}
async function rankReaches(ctx, c, want, what) {
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(c)) < want;) await ctx.sleep(1_000);
  assert.equal(await rankOf(c), want, `${c.name}: ${what} left the Hlaalu rank at ${await rankOf(c)}, not ${want}`);
}
const unmoved = async (f, c, before, what) => {
  const now = await watch(c);
  if (JSON.stringify(now) !== JSON.stringify(before)) f.add(`${what} moved ${c.name}: ${JSON.stringify(before)} -> ${JSON.stringify(now)}`);
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'hg', HALL.council.name);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(HLAALU.duke), 180_000, `${c.name} sees Vedam Dren in "${HALL.council.name}"`);
    seam(ctx, c, `${HLAALU.faction} rank ${HLAALU.rank} by the faction: hook (the line before its last tasks is the s710 matrix's)`);
    await c.cmd(`faction:${HLAALU.faction}:${HLAALU.rank}`);
    await rankReaches(ctx, c, HLAALU.rank, 'the faction: hook');
  }
  await toughen(ctx, a, 6);

  // --- 1. A plays HH_WinSaryoni; B stands beside Vedam.
  let b0 = await watch(b);
  await converse(ctx, a, HLAALU.duke, [{ topic: 'control the ordinators', expectInfo: INFO.saryoniTake }]);
  await reaches(a, SARYONI, 10, `Vedam's "control the ordinators" (INFO ${INFO.saryoniTake})`);
  await moveTo(ctx, a, HALL.council, HALL.fane);
  await a.waitFor(standingExpr(HLAALU.archcanon), 120_000, `A sees Tholer Saryoni in "${HALL.fane.name}"`);
  await converse(ctx, a, HLAALU.archcanon, [{ topic: 'ordinators have failed', expectInfo: INFO.failed }]);
  await reaches(a, SARYONI, 50, `Tholer's "ordinators have failed" (INFO ${INFO.failed})`);
  await handOver(ctx, a, ROBE, 1, 'the Robe of St Roris from Assemanu: the cavern is not played');
  await converse(ctx, a, HLAALU.archcanon, [{ topic: 'control the ordinators', expectInfo: INFO.robeMenu }, { choice: 1, expectInfo: INFO.robeGiven }]);
  await reaches(a, SARYONI, 70, `Tholer taking the robe (INFO ${INFO.robeGiven})`);
  assert.equal(await countOf(a, ROBE), 0, 'Tholer did not take the Robe of St Roris');
  await moveTo(ctx, a, HALL.fane, HALL.council);
  await a.waitFor(standingExpr(HLAALU.duke), 120_000, 'A sees Vedam Dren again');
  await converse(ctx, a, HLAALU.duke, [{ topic: 'control the ordinators', expectInfo: INFO.saryoniDone }]);
  await reaches(a, SARYONI, 100, `Vedam's report line (INFO ${INFO.saryoniDone})`);
  await ctx.sleep(4_000);
  await unmoved(f, b, b0, "A's HH_WinSaryoni");
  ctx.log('ok: A played HH_WinSaryoni to 100 by real clicks; B did not move');

  // --- 2. both take HH_WinCamonna.
  await stageByHook(ctx, b, SARYONI, 100, 'A plays HH_WinSaryoni for real; B\'s is the s710 matrix\'s');
  await converse(ctx, a, HLAALU.duke, [{ topic: 'camonna tong', expectInfo: INFO.camonnaTake }]);
  await converse(ctx, b, HLAALU.duke, [{ topic: 'camonna tong', expectInfo: INFO.camonnaTake }], { side: Math.PI });
  for (const c of [a, b]) await reaches(c, CAMONNA, 10, `Vedam's "camonna tong" (INFO ${INFO.camonnaTake})`);

  // --- 3. A kills Orvas Dren in his villa; B waits beside Vedam.
  b0 = await watch(b);
  await moveTo(ctx, a, HALL.council, HALL.villa);
  await a.waitFor(standingExpr(HLAALU.target), 120_000, `A sees Orvas Dren in "${HALL.villa.name}"`);
  const k = await killUntil(ctx, a, HLAALU.target, { dmg: 400, every: 1_500, budgetMs: 300_000 });
  assert.ok(k.n >= 0, `A never killed Orvas Dren (${k.how}${k.why ? `: ${k.why}` : ''})`);
  ctx.log(`ok: A killed Orvas Dren in ${k.n} blows (${k.how}); forks: ${JSON.stringify(srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === HLAALU.target).map((e) => `${e.id} ${e.refKey} by ${e.attacker}`))}`);
  await ctx.sleep(6_000);
  await unmoved(f, b, b0, "A's kill of Orvas Dren");

  // --- 4. B asks Vedam first (the leak check), then A reports.
  const rb = await converse(ctx, b, HLAALU.duke, [{ topic: 'camonna tong' }], { side: Math.PI });
  const saidB = answeredBy(rb);
  if (saidB.includes(INFO.killedOrvas)) f.add(`Vedam answered B with the Orvas-is-dead line (INFO ${INFO.killedOrvas}: two ranks, HH_WinCamonna 110): A's kill reached B's dead count`);
  else if (!saidB.includes(INFO.goSee)) f.add(`Vedam answered B's "camonna tong" with INFO ${rb.info}, not ${INFO.goSee}`);
  await moveTo(ctx, a, HALL.villa, HALL.council);
  await a.waitFor(standingExpr(HLAALU.duke), 120_000, 'A sees Vedam Dren again');
  b0 = await watch(b);
  await converse(ctx, a, HLAALU.duke, [{ topic: 'camonna tong', expectInfo: INFO.killedOrvas }]);
  await reaches(a, CAMONNA, 110, `Vedam's Orvas-is-dead line (INFO ${INFO.killedOrvas})`);
  await rankReaches(ctx, a, HLAALU.rank + 2, 'Vedam\'s two PCRaiseRanks');
  await ctx.sleep(4_000);
  await unmoved(f, b, b0, "A's rise to Grandmaster");
  ctx.log(`ok: A is Grandmaster by Orvas's death (${CAMONNA} 110, rank ${await rankOf(a)})`);

  // --- 5. B makes the deal with Orvas, who stands for B.
  const a0 = await watch(a);
  await stageByHook(ctx, b, DREN_HORT, 50, 'Orvas\'s Hortator vote is the main quest\'s (s490, the s710 matrix); his deal line reads it');
  await moveTo(ctx, b, HALL.council, HALL.villa);
  const stands = await b.waitFor(standingExpr(HLAALU.target), 120_000, 'x').then(() => true, () => false);
  assert.ok(stands, `Orvas Dren does not stand in his villa for B after A's kill (${JSON.stringify(JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[HLAALU.target] ?? 'absent')}): A's kill reached B's world`);
  await converse(ctx, b, HLAALU.target, [{ topic: 'camonna tong', expectInfo: INFO.deal }]);
  await reaches(b, CAMONNA, 50, `Orvas's deal (INFO ${INFO.deal})`);
  await moveTo(ctx, b, HALL.villa, HALL.council);
  await b.waitFor(standingExpr(HLAALU.duke), 120_000, 'B sees Vedam Dren again');
  await converse(ctx, b, HLAALU.duke, [{ topic: 'camonna tong', expectInfo: INFO.dealDone }], { side: Math.PI });
  await reaches(b, CAMONNA, 100, `Vedam's deal line (INFO ${INFO.dealDone})`);
  await rankReaches(ctx, b, HLAALU.rank + 2, 'Vedam\'s two PCRaiseRanks');
  await ctx.sleep(4_000);
  await unmoved(f, a, a0, "B's deal with Orvas");
  ctx.log(`ok: B is Grandmaster by Orvas's deal (${CAMONNA} 100, rank ${await rankOf(b)})`);

  // --- 6. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'hg', boot);
  assert.equal(await stageNow(a, CAMONNA), 110, `A's ${CAMONNA} after the relog`);
  assert.equal(await stageNow(b, CAMONNA), 100, `B's ${CAMONNA} after the relog`);
  for (const c of [a, b]) assert.equal(await rankOf(c), HLAALU.rank + 2, `${c.name}'s Hlaalu rank after the relog`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, CAMONNA), 110, `A's stored ${CAMONNA}`);
  assert.equal(storedStage(sa, SARYONI), 100, `A's stored ${SARYONI}`);
  assert.equal(storedStage(sb, CAMONNA), 100, `B's stored ${CAMONNA}`);
  ctx.log(`stored factions: A ${JSON.stringify(sa.factions ?? {})}, B ${JSON.stringify(sb.factions ?? {})}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Hlaalu line end for two players');
  ctx.log('PASS: A became Hlaalu Grandmaster by killing Orvas Dren and B by his deal; A\'s kill neither reached B\'s dead count nor B\'s world');
}
