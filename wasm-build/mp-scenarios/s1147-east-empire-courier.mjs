// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1147: THE EAST EMPIRE COMPANY'S COURIER ERRAND FOR TWO PLAYERS (Morrowind, EB_Express): Llaalam
// Dredil's letter to J'Zhirr at the Company's hall in Ebonheart and the answer back, each on their
// own. Ticket OT3-1030 (the full-game map's gap "East Empire Company (Morrowind, eb_): the whole
// line, none"; docs/FULLGAME-COVERAGE.md). EB_Express opens the Company's errands: Bolrin's
// "further assistance" (EB_Clients) waits for it at 50.
// Two letters change hands per character (Llaalam's, swapped by J'Zhirr for his own, which
// Llaalam takes back with 75 gold), so the letters, the stage and the pay must be each
// character's: B stands beside A at J'Zhirr through A's swap, keeps its own letter at stage 20
// through A's reward, the record and a relog, and then runs its own errand.
// The ids, read from Morrowind.esm (pinned by server/test/s1147plan.test.ts), all in Ebonheart:
//   Grand Council Chambers, Llaalam: "running an errand" (taught with topic: when his greeting did
//         not offer it) = 29246122175967962 (EB_Express 0): 10, offers 1 / 2; choice 1 =
//         274292533383316844: 20, bk_letterfromllaalam, AddTopic "delivery for Llaalam Dredil".
//   East Empire Company Hall (mwscript: PositionCell beside J'Zhirr; the walk is not played),
//         J'Zhirr: "delivery for llaalam dredil" = 8821218292437615716 (20, holds the letter): 40,
//         the letter leaves, bk_letterfromjzhirr arrives.
//   back beside Llaalam: "running an errand" = 1224055172814311191 (40, holds J'Zhirr's letter):
//         50, 75 gold, the letter leaves.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the PositionCell spots stand clear; a fresh character
// is answered by Llaalam's errand line (it has no disposition floor; only his greeting has 40).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, topic:, mwscript:). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { RETAIL } from './_phase.mjs';
import { converse, scriptMove } from './_contract.mjs';
import { MARKS, findings, pair, reaches, relogBoth, stageNow, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

const QUEST = 'eb_express', LLAALAM = 'llaalam dredil', JZHIRR = "j'zhirr";
const LETTER = 'bk_letterfromllaalam', ANSWER = 'bk_letterfromjzhirr';
export const INFO = { offer: '29246122175967962', accept: '274292533383316844', swap: '8821218292437615716', pay: '1224055172814311191' };
// 60 u east of each NPC's placed spot; the plan test pins the NPCs there.
export const SPOTS = {
  hall: { npc: JZHIRR, cell: 'Ebonheart, East Empire Company Hall', x: 296, y: -295, z: 10, re: /^ebonheart, east empire company hall$/i },
  council: { npc: LLAALAM, cell: 'Ebonheart, Grand Council Chambers', x: -417, y: -156, z: 406, re: /^ebonheart, grand council chambers$/i },
};
const sees = (npc) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;

async function goTo(ctx, c, where) {
  const s = SPOTS[where];
  if (await c.eval(`${s.re}.test(String(window.omw.state.cell||"")) && ${sees(s.npc)}`)) return;
  const via = s.npc === JZHIRR ? LLAALAM : JZHIRR;
  await scriptMove(ctx, c, via, `Player->PositionCell ${s.x} ${s.y} ${s.z} 0 "${s.cell}"`, s.re, `placed beside ${s.npc}`);
  await c.waitFor(sees(s.npc), 120_000, `${c.name} sees ${s.npc}`);
}

/** J'Zhirr's swap: 40, Llaalam's letter out, J'Zhirr's in. */
async function deliver(ctx, c, side) {
  await converse(ctx, c, JZHIRR, [{ topic: 'delivery for llaalam dredil', expectInfo: INFO.swap }], { side });
  await reaches(c, QUEST, 40, `J'Zhirr's swap (INFO ${INFO.swap})`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, LETTER), 0, `${c.name}: J'Zhirr did not take Llaalam's letter`);
  assert.equal(await countOf(c, ANSWER), 1, `${c.name}: J'Zhirr's letter did not arrive`);
}
/** Back to Llaalam: 50, 75 gold, J'Zhirr's letter out. */
async function collect(ctx, c, side) {
  await goTo(ctx, c, 'council');
  const g0 = await countOf(c, 'gold_001');
  await converse(ctx, c, LLAALAM, [{ topic: 'running an errand', expectInfo: INFO.pay }], { side });
  await reaches(c, QUEST, 50, `Llaalam's pay (INFO ${INFO.pay})`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, ANSWER), 0, `${c.name}: Llaalam did not take J'Zhirr's letter`);
  assert.equal(await countOf(c, 'gold_001'), g0 + 75, `${c.name}: Llaalam's pay is not 75 gold`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'exp', SPOTS.council.cell);
  for (const c of [a, b]) await c.waitFor(sees(LLAALAM), 180_000, `${c.name} sees ${LLAALAM}`);

  // --- 1. both take the errand.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await converse(ctx, c, LLAALAM, [{ topic: 'running an errand', expectInfo: INFO.offer }, { choice: 1, expectInfo: INFO.accept }], { side });
    await reaches(c, QUEST, 20, `Llaalam's letter (INFO ${INFO.accept})`);
    assert.equal(await countOf(c, LETTER), 1, `${c.name}: Llaalam's letter did not arrive`);
  }
  ctx.log("ok: both carry Llaalam's letter (EB_Express 20)");

  // --- 2. A delivers with B beside it; A collects; B keeps its own errand.
  await Promise.all([goTo(ctx, a, 'hall'), goTo(ctx, b, 'hall')]);
  await deliver(ctx, a, 0);
  await ctx.sleep(3_000);
  if ((await stageNow(b, QUEST)) !== 20) f.add(`A's delivery moved B's ${QUEST} to ${await stageNow(b, QUEST)}`);
  if ((await countOf(b, LETTER)) !== 1) f.add(`B holds ${await countOf(b, LETTER)} of Llaalam's letters after A's delivery, not 1`);
  if ((await countOf(b, ANSWER)) !== 0) f.add("B holds J'Zhirr's letter after A's delivery");
  await collect(ctx, a, 0);
  ctx.log("ok: A delivered and was paid (EB_Express 50, 75 gold); B, beside A at J'Zhirr, kept its own letter at 20");

  // --- 3. the record, then fresh logins.
  let sa = null;
  for (const until = Date.now() + STEP; Date.now() < until && storedStage(sa, QUEST) !== 50; await ctx.sleep(1_000)) sa = await stored(ctx, MARKS.a);
  const sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 50, `the server's record of A: ${QUEST}`);
  assert.equal(storedStage(sb, QUEST), 20, `the server's record of B: ${QUEST}`);
  if (!storedHas(sb, LETTER)) f.add("the server's record of B holds no letter from Llaalam");
  if (storedHas(sa, LETTER) || storedHas(sa, ANSWER)) f.add("the server's record of A still holds a letter after the errand");
  [a, b] = await relogBoth(ctx, a, b, 'exp', boot);
  assert.equal(await stageNow(a, QUEST), 50, `A's ${QUEST} after the relog`);
  assert.equal(await stageNow(b, QUEST), 20, `B's ${QUEST} after the relog`);
  assert.equal(await countOf(b, LETTER), 1, "B came back without Llaalam's letter");

  // --- 4. B's own errand; A does not move.
  const goldA = await countOf(a, 'gold_001');
  await goTo(ctx, b, 'hall');
  await deliver(ctx, b, Math.PI);
  await collect(ctx, b, Math.PI);
  assert.equal(await stageNow(a, QUEST), 50, "B's errand moved A's journal");
  assert.equal(await countOf(a, 'gold_001'), goldA, "B's pay reached A");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the East Empire Company's courier errand for two players");
  ctx.log("PASS: two couriers each carried Llaalam's letter to J'Zhirr and back and were paid; the letters, stages and pay stayed each character's through A's swap beside B, the record and a relog");
}
