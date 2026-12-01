// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1148: THE IMPERIAL LEGION'S DUEL OF COURTESY FOR TWO PLAYERS, BOTH ENDS: Frald the White sends
// both to best Salyn Sarethi in a riddle contest (IL_Courtesy); A wins, B loses, and each is
// answered and paid by its own outcome. Ticket OT3-1030 (the full-game map's gap "Imperial Legion:
// middle (IL_Courtesy)"; docs/FULLGAME-COVERAGE.md).
// What it adds: one NPC, two endings (Salyn writes 50 for a win, 70 for a loss; Frald pays 100
// with a Speechcraft book and 10 reputation, or 110 with 5), and an NPC LOCAL in the way. Codus
// Callonus gives the Red Book of Riddles free once, and remembers it in his own script local
// (codusScript redBookRiddles 1: "I already gave you my copy"). In one shared world that local
// must not be what B, who was never given a copy, is answered by: FINDING otherwise.
// The ids, read from Morrowind.esm (pinned by server/test/s1148plan.test.ts):
//   seams (logged): Imperial Legion rank 1 (faction:; Darius's join is s482's), the uniform (s482's
//         dress), Speechcraft 10 for both (the riddles' answers open at Speechcraft 50 or with the
//         book: 10 makes the book the only way).
//   take (Ebonheart, Hawkmoth Legion Garrison), Frald: "courtesy" = 64156531260844632 (Speechcraft
//         < 50, names the book) or 387128214255514101: IL_Courtesy 10.
//   the book (Ald-ruhn, Codus Callonus: Bookseller; mwscript: PositionCell beside each NPC, the
//         travel is not played), each character: "red book of riddles" = 2541829011215425826
//         (IL_Courtesy >= 10) offers 1 / 2; choice 1 = 8871169302538713302: Set redBookRiddles 1,
//         bk_RedBookOfRiddles. B asks after A: the "already gave you my copy" line
//         164839426662520933 there is the FINDING above (B is then given the book by give:).
//   the contest (Ghostgate, Tower of Dusk Lower Level), Salyn: "riddle" = 2481418939719222348
//         offers 8 / 12. A, holding the book: 8 = 1019814796960127929 (the snake) offers 10/12/6;
//         6 = 2060116972638820972 (the poets) offers 10/12/4; 4 = 132463012281332331 (the sock)
//         offers 10/12/2; 2 = 1812628789569222026: IL_Courtesy 50. B: 8 = 1019814796960127929, then
//         10 = 16790281731304916137: IL_Courtesy 70. Salyn's "courtesy" then: A 5005129522656816624
//         ("I admit I was wrong"), B 31350207652475428208 ("the Legion has no courtesy").
//   the pay (back beside Frald): "courtesy": A 526323690307305232 (>= 50): 100,
//         BookSkill_Speechcraft3, ModPCFacRep 10; B 1953354682713416801 (>= 70): 110, ModPCFacRep 5.
//   the record and fresh logins: A 100 / +10, B 110 / +5; Frald answers A 244132092153395350 (won)
//         and B 31977268512746114953 (lost).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, setskill:, equip:, topic:, mwscript:,
// give: fallback). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, hasExpr, pick } from './_journey.mjs';
import { RETAIL } from './_phase.mjs';
import { choose, goodbye } from './_dialogue.mjs';
import { converse, handOver, scriptMove, seam, seamRank, setStat, standingOf } from './_contract.mjs';
import { MARKS, findings, pair, reaches, relogBoth, stageNow, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

const QUEST = 'il_courtesy', FACTION = 'imperial legion', BOOK = 'bk_redbookofriddles', PRIZE = 'bookskill_speechcraft3';
const FRALD = 'frald the white', CODUS = 'codus callonus', SALYN = 'salyn sarethi';
export const INFO = {
  take: ['64156531260844632', '387128214255514101'], bookMenu: '2541829011215425826', bookFree: '8871169302538713302', bookGone: '164839426662520933',
  ready: '2481418939719222348', snake: '1019814796960127929', poets: '2060116972638820972', sock: '132463012281332331', win: '1812628789569222026', lose: '16790281731304916137',
  salynWon: '5005129522656816624', salynLost: '31350207652475428208', payWin: '526323690307305232', payLose: '1953354682713416801', fraldWon: '244132092153395350', fraldLost: '31977268512746114953',
};
// 60 u east of each NPC's placed spot; the plan test pins the NPCs there.
export const SPOTS = {
  garrison: { npc: FRALD, cell: 'Ebonheart, Hawkmoth Legion Garrison', x: 1236, y: 1771, z: 296 },
  books: { npc: CODUS, cell: 'Ald-ruhn, Codus Callonus: Bookseller', x: -15, y: 352, z: -208 },
  tower: { npc: SALYN, cell: 'Ghostgate, Tower of Dusk Lower Level', x: -1072, y: 241, z: -82 },
};
const sees = (npc) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;
const reOf = (cell) => new RegExp(`^${cell.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const repOf = async (c) => (await standingOf(c, FACTION))?.reputation ?? 0;

async function goTo(ctx, c, where, from) {
  const s = SPOTS[where];
  await scriptMove(ctx, c, SPOTS[from].npc, `Player->PositionCell ${s.x} ${s.y} ${s.z} 0 "${s.cell}"`, reOf(s.cell), `placed beside ${s.npc}`);
  await c.waitFor(sees(s.npc), 120_000, `${c.name} sees ${s.npc}`);
}

async function dress(ctx, c) {
  if ((await countOf(c, 'imperial_chain_cuirass')) < 1) await handOver(ctx, c, 'imperial_chain_cuirass', 1, "Darius's join gives it (s482)");
  await c.cmd('equip:imperial_chain_cuirass:1');
  const worn = await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, 'uniform').then(() => true, () => false);
  if (!worn) {
    seam(ctx, c, 'the equipped imperial_chain_cuirass did not set WearingLegionUni 1; set with gvar:');
    await c.cmd('gvar:WearingLegionUni:1');
    await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, `${c.name}: WearingLegionUni 1`);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'crt', SPOTS.garrison.cell);
  for (const c of [a, b]) {
    await c.waitFor(sees(FRALD), 180_000, `${c.name} sees ${FRALD}`);
    await seamRank(ctx, c, FACTION, 1, "Darius's join is s482's");
    await dress(ctx, c);
    await setStat(ctx, c, 'skill', 'speechcraft', 10, "the riddles' answers open at Speechcraft 50 or with the book: the book is the only way");
  }
  const rep0 = { a: await repOf(a), b: await repOf(b) };

  // --- 1. both take Frald's challenge.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await converse(ctx, c, FRALD, [{ topic: 'courtesy', expectInfo: INFO.take }], { side });
    await reaches(c, QUEST, 10, "Frald's challenge");
  }

  // --- 2. Codus's free copy, A then B: his own local must not answer B.
  await Promise.all([goTo(ctx, a, 'books', 'garrison'), goTo(ctx, b, 'books', 'garrison')]);
  await converse(ctx, a, CODUS, [{ topic: 'red book of riddles', expectInfo: INFO.bookMenu }, { choice: 1, expectInfo: INFO.bookFree }]);
  assert.equal(await countOf(a, BOOK), 1, "A: Codus's free copy did not arrive");
  const rb = await converse(ctx, b, CODUS, [{ topic: 'red book of riddles' }], { side: Math.PI, keepOpen: true });
  const heard = [String(rb.info), ...(rb.responses ?? []).map((x) => String(x.info))];
  if (heard.includes(INFO.bookGone)) {
    f.add(`Codus told B "I already gave you my copy" (INFO ${INFO.bookGone}): his local redBookRiddles, set by A's free copy, answered B, who was never given one`);
    await goodbye(b).catch(() => {});
    await handOver(ctx, b, BOOK, 1, 'the copy Codus would not give B (the finding above)');
  } else {
    assert.ok(heard.includes(INFO.bookMenu), `B: Codus answered "red book of riddles" with INFO ${rb.info}, not his menu ${INFO.bookMenu}`);
    await choose(b, 1, { expectInfo: INFO.bookFree });
    await goodbye(b).catch(() => {});
    assert.equal(await countOf(b, BOOK), 1, "B: Codus's free copy did not arrive");
  }
  ctx.log('ok: both hold the Red Book of Riddles');

  // --- 3. the contest: A wins, B loses on purpose, each with the book in hand.
  await Promise.all([goTo(ctx, a, 'tower', 'books'), goTo(ctx, b, 'tower', 'books')]);
  await converse(ctx, a, SALYN, [{ topic: 'riddle', expectInfo: INFO.ready }, { choice: 8, expectInfo: INFO.snake }, { choice: 6, expectInfo: INFO.poets }, { choice: 4, expectInfo: INFO.sock }, { choice: 2, expectInfo: INFO.win }]);
  await reaches(a, QUEST, 50, "Salyn's riddles, won");
  if ((await stageNow(b, QUEST)) !== 10) f.add(`A's win moved B's ${QUEST} to ${await stageNow(b, QUEST)}`);
  await converse(ctx, b, SALYN, [{ topic: 'riddle', expectInfo: INFO.ready }, { choice: 8, expectInfo: INFO.snake }, { choice: 10, expectInfo: INFO.lose }], { side: Math.PI });
  await reaches(b, QUEST, 70, "Salyn's riddles, lost");
  assert.equal(await stageNow(a, QUEST), 50, "B's loss moved A's journal");
  await converse(ctx, a, SALYN, [{ topic: 'courtesy', expectInfo: INFO.salynWon }]);
  await converse(ctx, b, SALYN, [{ topic: 'courtesy', expectInfo: INFO.salynLost }], { side: Math.PI });
  ctx.log('ok: A won the contest (50), B lost it (70); Salyn answers each by its own outcome');

  // --- 4. Frald pays each by its own outcome.
  await Promise.all([goTo(ctx, a, 'garrison', 'tower'), goTo(ctx, b, 'garrison', 'tower')]);
  await converse(ctx, a, FRALD, [{ topic: 'courtesy', expectInfo: INFO.payWin }]);
  await reaches(a, QUEST, 100, "Frald's pay for the win");
  await converse(ctx, b, FRALD, [{ topic: 'courtesy', expectInfo: INFO.payLose }], { side: Math.PI });
  await reaches(b, QUEST, 110, "Frald's word for the loss");
  for (const until = Date.now() + STEP; Date.now() < until && ((await repOf(a)) !== rep0.a + 10 || (await repOf(b)) !== rep0.b + 5);) await ctx.sleep(1_000);
  assert.equal(await repOf(a), rep0.a + 10, "A's Legion reputation after the win");
  assert.equal(await repOf(b), rep0.b + 5, "B's Legion reputation after the loss");
  assert.equal(await countOf(a, PRIZE), 1, "A: Frald's Speechcraft book did not arrive");
  if ((await countOf(b, PRIZE)) !== 0) f.add("B holds A's Speechcraft prize");

  // --- 5. the record, then fresh logins.
  let sa = null;
  for (const until = Date.now() + STEP; Date.now() < until && storedStage(sa, QUEST) !== 100; await ctx.sleep(1_000)) sa = await stored(ctx, MARKS.a);
  const sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, `A's stored ${QUEST}`);
  assert.equal(storedStage(sb, QUEST), 110, `B's stored ${QUEST}`);
  assert.equal(pick(sa.factions ?? {}, FACTION)?.reputation, rep0.a + 10, "A's stored Legion reputation");
  assert.equal(pick(sb.factions ?? {}, FACTION)?.reputation, rep0.b + 5, "B's stored Legion reputation");
  if (!storedHas(sa, PRIZE)) f.add("A's record holds no Speechcraft prize");
  [a, b] = await relogBoth(ctx, a, b, 'crt', boot);
  for (const c of [a, b]) await dress(ctx, c);
  assert.equal(await stageNow(a, QUEST), 100, `A's ${QUEST} after the relog`);
  assert.equal(await stageNow(b, QUEST), 110, `B's ${QUEST} after the relog`);
  await converse(ctx, a, FRALD, [{ topic: 'courtesy', expectInfo: INFO.fraldWon }]);
  await converse(ctx, b, FRALD, [{ topic: 'courtesy', expectInfo: INFO.fraldLost }], { side: Math.PI });
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the Legion's duel of courtesy, won by one player and lost by the other");
  ctx.log("PASS: A won Salyn Sarethi's riddles and B lost them, beside each other; Salyn and Frald answered and paid each by its own outcome, through the record and a relog");
}
