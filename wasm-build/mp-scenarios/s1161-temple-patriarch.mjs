// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1161: THE TRIBUNAL TEMPLE'S LAST STEP, PATRIARCH (TT_Assarnibibi: the Ebony Mail), FOR TWO PLAYERS.
// Ticket OT3-1030 (the full-game map: the Temple's end had no scenario). The line's head, Tholer
// Saryoni, is ONE actor, the shrine on Mount Assarnibibi ONE activator, and the reward ONE unique
// artifact (ebon_plate_cuirass_unique) that the shrine's script hands to whoever activates it. Each
// character must end the line on its own. The ids, read from Morrowind.esm (pinned by
// server/test/s1161plan.test.ts), Tholer Saryoni in "Vivec, High Fane":
//   rank:  every line below wants a Temple PC rank of 8 (the faction: hook's 9, the matrix's seam);
//          the shrine refuses until TT_AldSotha, TT_AldDaedroth, TT_BalUr and TT_DagonFel (the four
//          corners of the House of Troubles) are at 100. Both: SEAMS (faction:, quest:), the four
//          corners are not played.
//   take:  "ebony mail" = INFO 2121520152675421911: TT_Assarnibibi 10.
//   work:  Mount Assarnibibi (exterior 14,-4; landing: the Maesa-Shammus Egg Mine's door, 15,-4;
//          SEAM, the climb is not played): the hand's Activate on ac_shrine_assarnibibi, whose
//          script shrineAssarnibibi says one message (OK), casts its blessing, writes
//          TT_Assarnibibi 100 and adds ebon_plate_cuirass_unique (not played before: 100 already).
//   hand:  "ebony mail" (journal >= 10) = 2205811658245058778, the menu "Yes, here it is." 1;
//          choice 1 with the mail in the pack = 1495617480136786398: TT_Assarnibibi 110,
//          PCRaiseRank Temple (Patriarch), ModPCFacRep 10, reputation +3.
// Steps:
//   1. both take the quest beside Tholer (at once: a conversation is not a lock).
//   2. A climbs and activates the shrine: 100 and the Ebony Mail. B is still in the High Fane:
//      its journal is 10, it holds no mail.
//   3. B climbs to the same shrine A just used and activates it: 100 and B's own Ebony Mail
//      (FINDING when B gets no mail: the unique artifact was A's alone; FINDING when B's
//      journal moves before B's activation).
//   4. both back in the High Fane: A hands in (110, A's rank rises); B beside A: 100, rank and
//      mail unmoved. Then B hands in (110, B's rank rises); A unmoved.
//   5. both relog with fresh browsers: 110, the Patriarch's rank and the mail for each, in the
//      engine and in the server's stored record.
// THE HOOKS: faction:, quest: (the four corners), mwscript: (the trips), activate:, bot:msgbox,
// bot: (dialogue). The shrine, the mail and Tholer's lines are Morrowind.esm's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Position from the High Fane lands the character on the
// mountain's slope at the mine's door and the shrine's 3x3 is loaded there; the shrine's script runs
// on the activating client's engine (as s450's altar); a unique item the shrine adds is per character.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, standingExpr } from './_phase.mjs';
import { countOf, factionOf } from './_journey.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, sameAs, seam, snapshotOf, stageNow, stageByHook, stored, storedHas, storedStage } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';
import { activateShrine } from './_pilgrimage.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const CELL = 'Vivec, High Fane';
export const THOLER = 'tholer saryoni';
export const QUEST = 'tt_assarnibibi';
export const RANK = 9; // the faction: hook's rank (PC rank 8): the lines' filter
export const CORNERS = ['tt_aldsotha', 'tt_alddaedroth', 'tt_balur', 'tt_dagonfel'];
export const SHRINE = 'ac_shrine_assarnibibi';
export const MAIL = 'ebon_plate_cuirass_unique';
export const INFO = { take: '2121520152675421911', menu: '2205811658245058778', hand: '1495617480136786398' };
export const MOUNT = { line: 'Player->Position 123915 -27226 4379 0', re: /^15,-4$/ }; // Maesa-Shammus Egg Mine's door
export const FANE = { line: 'Player->PositionCell -1150 -234 -553 0 "Vivec, High Fane"', re: /^vivec, high fane$/i }; // the 4,-13 door's
const WATCH = { quests: [QUEST], globals: [], actors: [THOLER] };

export const rankOf = async (c) => Number(String((await factionOf(c, 'temple')) ?? '0|').split('|')[0]) || 0;

async function archcanon(ctx, c) {
  seam(ctx, c, `Temple rank ${RANK} by the faction: hook (the line's middle is not played: s1160, s484)`);
  await c.cmd(`faction:temple:${RANK}`);
  for (const until = Date.now() + 30_000; Date.now() < until && (await rankOf(c)) < RANK;) await ctx.sleep(1_000);
  assert.ok((await rankOf(c)) >= RANK, `${c.name}: the faction: hook did not make it Temple rank ${RANK} (factions ${JSON.stringify(await factionOf(c, 'temple'))})`);
  for (const q of CORNERS) await stageByHook(ctx, c, q, 100, 'the four corners of the House of Troubles are not played');
}

async function climb(ctx, c) {
  seam(ctx, c, `the climb to Mount Assarnibibi is not played: ${MOUNT.line} on ${THOLER}`);
  await scriptMove(ctx, c, THOLER, MOUNT.line, MOUNT.re, 'placed on Mount Assarnibibi');
  await activateShrine(ctx, c, SHRINE, { plain: true }); // OT3-1462: shrineAssarnibibi's messages have no buttons
  await reaches(c, QUEST, 100, `the shrine ${SHRINE}`);
}

async function descend(ctx, c) {
  seam(ctx, c, `the way back to ${CELL} is not played: ${FANE.line} on ${SHRINE}`);
  await scriptMove(ctx, c, SHRINE, FANE.line, FANE.re, `placed back in ${CELL}`);
  await c.waitFor(standingExpr(THOLER), 120_000, `${c.name} sees ${THOLER} again`);
}

const handIn = (ctx, c, side) => converse(ctx, c, THOLER, [{ topic: 'ebony mail', expectInfo: INFO.menu }, { choice: 1, expectInfo: INFO.hand }], { side });

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('4,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'ttp', CELL);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(THOLER), 180_000, `${c.name} sees ${THOLER} in "${CELL}"`);
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    await archcanon(ctx, c);
  }
  const rank0 = { a: await rankOf(a), b: await rankOf(b) };

  // --- 1. both take it.
  await Promise.all([
    converse(ctx, a, THOLER, [{ topic: 'ebony mail', expectInfo: INFO.take }], { side: 0 }),
    converse(ctx, b, THOLER, [{ topic: 'ebony mail', expectInfo: INFO.take }], { side: Math.PI }),
  ]);
  for (const c of [a, b]) await reaches(c, QUEST, 10, `Tholer's "ebony mail" (INFO ${INFO.take})`);
  ctx.log('ok: both took TT_Assarnibibi (10)');

  // --- 2. A at the shrine; B in the High Fane.
  const b0 = await snapshotOf(b, WATCH);
  await climb(ctx, a);
  assert.ok((await countOf(a, MAIL)) >= 1, `A: the shrine did not add ${MAIL}`);
  ctx.log('ok: A was blessed on Mount Assarnibibi (100) and holds the Ebony Mail');
  await ctx.sleep(4_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A activated Assarnibibi's shrine"));
  if ((await countOf(b, MAIL)) !== 0) f.add(`B holds ${MAIL} after A's blessing`);

  // --- 3. B at the same shrine, A still there.
  if ((await stageNow(b, QUEST)) !== 10) f.add(`B's ${QUEST} reads ${await stageNow(b, QUEST)} before B's own activation`);
  await climb(ctx, b);
  if ((await countOf(b, MAIL)) < 1) f.add(`B activated the shrine (${QUEST} 100) and got no ${MAIL}: the unique artifact was A's alone`);
  else ctx.log('ok: B was blessed at the same shrine and holds its own Ebony Mail');
  if ((await countOf(a, MAIL)) < 1) f.add(`A lost ${MAIL} when B was blessed`);

  // --- 4. the hand-ins, each beside the other.
  await descend(ctx, a);
  await descend(ctx, b);
  const bBefore = await snapshotOf(b, WATCH);
  await handIn(ctx, a, 0);
  await reaches(a, QUEST, 110, `the hand-in (INFO ${INFO.hand})`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(a)) <= rank0.a;) await ctx.sleep(1_000);
  assert.ok((await rankOf(a)) > rank0.a, `A's Temple rank did not rise with the hand-in (${rank0.a} -> ${await rankOf(a)}): PCRaiseRank of INFO ${INFO.hand}`);
  ctx.log(`ok: A is the Patriarch (${QUEST} 110, rank ${rank0.a} -> ${await rankOf(a)})`);
  await ctx.sleep(6_000);
  f.add(sameAs(bBefore, await snapshotOf(b, WATCH), 'B', 'A became the Patriarch'));
  if ((await rankOf(b)) !== rank0.b) f.add(`B's Temple rank moved with A's hand-in (${rank0.b} -> ${await rankOf(b)})`);
  if ((await stageNow(b, QUEST)) === 100) {
    await handIn(ctx, b, Math.PI);
    await reaches(b, QUEST, 110, `B's hand-in (INFO ${INFO.hand})`);
    for (const until = Date.now() + 20_000; Date.now() < until && (await rankOf(b)) <= rank0.b;) await ctx.sleep(1_000);
    if ((await rankOf(b)) <= rank0.b) f.add(`B's Temple rank did not rise with its own hand-in (${rank0.b} -> ${await rankOf(b)})`);
    else ctx.log('ok: B is the Patriarch too (110)');
  } else f.add(`B could not hand in: its ${QUEST} reads ${await stageNow(b, QUEST)}, not 100`);
  if ((await stageNow(a, QUEST)) !== 110) f.add(`B's hand-in moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 5. fresh logins, the stored records.
  await ctx.sleep(6_000);
  const rankNow = { a: await rankOf(a), b: await rankOf(b) };
  [a, b] = await relogBoth(ctx, a, b, 'ttp', boot);
  const [sa, sb] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const [c, d, r] of [[a, sa, rankNow.a], [b, sb, rankNow.b]]) {
    assert.equal(await stageNow(c, QUEST), 110, `${c.name} came back with ${QUEST} at ${await stageNow(c, QUEST)}`);
    assert.equal(storedStage(d, QUEST), 110, `the server's record of ${c.name} holds ${QUEST} at ${storedStage(d, QUEST)}`);
    if ((await rankOf(c)) !== r) f.add(`${c.name} came back at Temple rank ${await rankOf(c)}, not ${r}`);
    if (!storedHas(d, MAIL)) f.add(`the server's record of ${c.name} holds no ${MAIL}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Temple Patriarch for two players');
  ctx.log('PASS: two players each ended the Temple line on their own: the shrine, the Ebony Mail and the Patriarch\'s rank were each one\'s, and the records and a relog kept both');
}
