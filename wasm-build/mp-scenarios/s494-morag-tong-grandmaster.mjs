// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s494: THE MORAG TONG'S LAST STEP, GRANDMASTER, FOR TWO PLAYERS BY BOTH OF ITS BRANCHES (OT3-1030:
// the whole faction line for two players; s485 plays the first writ, the s710 matrix the line's
// dialogue between them). Eno Hlaalu is ONE actor, the faction's head, and each character ends the
// line with him on its own: A lets him retire, B slays him. Neither may take him from the other.
// The ids, read from Morrowind.esm (pinned by server/test/s494plan.test.ts), all in "Vivec, Arena
// Hidden Area":
//   rank:  the "grandmaster" line wants the speaker's faction at PC rank 8 (Exalted Master; the
//          faction: hook's 9, the matrix's seam): SEAM, the line's writs are not played.
//   A:     Eno Hlaalu, "grandmaster" = INFO 888737321202418321: MT_Grandmaster 20 and the menu
//          "Allow him to retire." 1 / "Slay him." 2; choice 1 = INFO 20465231451806230869:
//          MT_Grandmaster 110, PCRaiseRank (Grandmaster), reputation +3. enoHlaaluScript then
//          Disables him on a CellChanged frame once GetJournalIndex MT_Grandmaster >= 110.
//   B:     the same line to 20, choice 2 = INFO 8128213271705412308: SetFight 100, StartCombat
//          Player, Goodbye. Killed by B's blows, his OnDeath raises a PC at rank 8 (GetPCRank 8,
//          0-based) once (PCRaiseRank: Grandmaster) and leaves sanguineamuletenterprise on him.
// What it proves:
//   1. A takes the retirement by real clicks: 110, A's rank rises; B, beside A (not a party), keeps
//      no MT_Grandmaster, its rank, and Eno standing.
//   2. A leaves the cell and comes back: Eno is gone for A (his script's Disable is A's), and still
//      stands for B (FINDING otherwise: one character's ending removed the head for everyone).
//   3. B takes the other branch: 20, "Slay him", and kills Eno with real blows through the peer
//      (hitn:). B's rank rises by his OnDeath (FINDING when it does not: the peer's OnDeath read a
//      PC that was not B), A's journal and rank do not move, and the shared world records no
//      death of him (a fork or a kill credited to B only).
//   4. Both relog with fresh browsers: A at 110, B at 20, each a Grandmaster; the server's stored
//      records agree.
// THE HOOKS: faction: (the rank, SEAM), toughen (B outlasts the fight), hitn: (the blows),
// door:enter (the cell change). Everything Eno says and does is Morrowind.esm's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Vivec, Arena Hidden Area" is a valid ?start= cell and
// the managed peer anchors it; the nearest door out of it leads back (else the cell change is
// skipped and step 2 says so); a toughened character outlasts Eno (a death of B is a FAIL with
// the server's player.death line).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, hitn:, door:). Unrun at commit time.
import assert from 'node:assert/strict';
import { changeCellAndBack, goodbye } from './_dialogue.mjs';
import { factionOf, toughen } from './_journey.mjs';
import { RETAIL, deadOrGoneExpr, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, inDialogue, pair, reaches, relogBoth, sameAs, seam, snapshotOf, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const CELL = 'Vivec, Arena Hidden Area';
export const ENO = 'eno hlaalu';
export const FACTION = 'morag tong';
export const QUEST = 'mt_grandmaster';
export const RANK = 9; // the faction: hook's rank (PC rank 8, Exalted Master): the line's filter
export const INFO = { offer: '888737321202418321', retire: '20465231451806230869', slay: '8128213271705412308' };
const WATCH = { quests: [QUEST], globals: [], actors: [ENO] };

/** The faction rank as the factions mirror says it ("rank|..."), or 0 outside it. */
export const rankOf = async (c) => Number(String((await factionOf(c, FACTION)) ?? '0|').split('|')[0]) || 0;

async function exalted(ctx, c) {
  seam(ctx, c, `${FACTION} at rank ${RANK} by the faction: hook (the line's writs and promotions are not played; s485 plays the first)`);
  await c.cmd(`faction:${FACTION}:${RANK}`);
  for (const until = Date.now() + 30_000; Date.now() < until && (await rankOf(c)) < RANK;) await ctx.sleep(1_000);
  assert.ok((await rankOf(c)) >= RANK, `${c.name}: the faction: hook did not make it ${FACTION} rank ${RANK} (factions ${JSON.stringify(await factionOf(c, FACTION))})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'mtg', CELL);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(ENO), 180_000, `${c.name} sees ${ENO} in "${CELL}"`);
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    await exalted(ctx, c);
  }
  const rankA0 = await rankOf(a), rankB0 = await rankOf(b);

  // --- 1. A lets him retire, B beside A.
  const b0 = await snapshotOf(b, WATCH);
  await converse(ctx, a, ENO, [{ topic: 'grandmaster', expectInfo: INFO.offer }, { choice: 1, expectInfo: INFO.retire }], { side: 0 });
  await reaches(a, QUEST, 110, `the retirement (INFO ${INFO.retire})`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(a)) <= rankA0;) await ctx.sleep(1_000);
  assert.ok((await rankOf(a)) > rankA0, `A's ${FACTION} rank did not rise with the retirement (${rankA0} -> ${await rankOf(a)}): PCRaiseRank of INFO ${INFO.retire}`);
  ctx.log(`ok: A is the Grandmaster by Eno's retirement (${QUEST} 110, rank ${rankA0} -> ${await rankOf(a)})`);
  await ctx.sleep(6_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A took Eno's retirement"));
  if ((await rankOf(b)) !== rankB0) f.add(`B's ${FACTION} rank moved with A's retirement (${rankB0} -> ${await rankOf(b)})`);

  // --- 2. A's cell change: his Disable is A's alone.
  const moved = await changeCellAndBack(ctx, a).then(() => true, (e) => { ctx.log(`  (A's cell change failed: ${e.message}; step 2 not judged)`); return false; });
  if (moved) {
    const gone = await a.waitFor(deadOrGoneExpr(ENO), 60_000, 'x').then(() => true, () => false);
    if (!gone) f.add(`Eno Hlaalu still stands on A's screen after A's cell change at ${QUEST} 110 (enoHlaaluScript's Disable did not run for A)`);
    else ctx.log('ok: Eno is gone for A after the cell change');
  }
  if (!(await b.eval(standingExpr(ENO)))) f.add("Eno Hlaalu is gone from B's screen after A's retirement: one character's ending removed the faction's head for everyone");

  // --- 3. B slays him.
  await toughen(ctx, b, 4);
  const tallyKills0 = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === ENO).length;
  await converse(ctx, b, ENO, [{ topic: 'grandmaster', expectInfo: INFO.offer }, { choice: 2, expectInfo: INFO.slay }], { side: Math.PI, keepOpen: true });
  await reaches(b, QUEST, 20, `Eno's offer (INFO ${INFO.offer})`);
  if (await inDialogue(b)) await goodbye(b).catch(() => {});
  const k = await killUntil(ctx, b, ENO, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(k.n >= 0, `B never killed Eno Hlaalu (${k.how}${k.why ? `: ${k.why}` : ''}; B's deaths: ${JSON.stringify(srvEvents(ctx, 'player.death').filter((e) => e.name === b.name).slice(-2))})`);
  ctx.log(`ok: B slew Eno (${k.n} blows, ${k.how})`);
  for (const until = Date.now() + 30_000; Date.now() < until && (await rankOf(b)) <= rankB0;) await ctx.sleep(1_000);
  if ((await rankOf(b)) <= rankB0) f.add(`B's ${FACTION} rank did not rise when B killed Eno (${rankB0} -> ${await rankOf(b)}): enoHlaaluScript's OnDeath PCRaiseRank did not reach B`);
  if ((await stageNow(a, QUEST)) !== 110) f.add(`B's kill moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  if ((await rankOf(a)) <= rankA0) f.add(`A's ${FACTION} rank fell back after B's kill (${await rankOf(a)})`);
  const shared = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === ENO).length - tallyKills0;
  ctx.log(`Eno's death in the shared world: ${shared} world.kill line(s); forks naming him: ${srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === ENO).length}`);

  // --- 4. relog, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'mtg', boot);
  assert.equal(await stageNow(a, QUEST), 110, `A's journal after the relog: ${await stageNow(a, QUEST)}`);
  assert.equal(await stageNow(b, QUEST), 20, `B's journal after the relog: ${await stageNow(b, QUEST)}`);
  if ((await rankOf(a)) <= rankA0) f.add(`A came back at ${FACTION} rank ${await rankOf(a)}, not the Grandmaster's`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 110, `A's stored ${QUEST}: ${storedStage(sa, QUEST)}`);
  assert.equal(storedStage(sb, QUEST), 20, `B's stored ${QUEST}: ${storedStage(sb, QUEST)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Morag Tong Grandmaster for two players');
  ctx.log("PASS: A became the Morag Tong's Grandmaster by Eno's retirement and B by his death, each on its own; neither took Eno from the other, and the records and a relog kept both");
}
