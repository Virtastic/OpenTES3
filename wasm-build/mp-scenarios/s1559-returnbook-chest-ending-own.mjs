// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1559: MG_RETURNBOOK'S CHEST ENDING COMES FOR THE FRIEND WHO PUT THE BOOK BACK (OT3-1063 findings
// 129 and 130, OT3-1593 and OT3-1594). sirilonweChest (Morrowind.esm, on de_p_chest_02_sirilonwe in
// Vivec, Guild of Mages; lock 30, key_sirilonwe) sets "edwinna elbert".bookInBox to 1 while the chest
// holds "BookSkill_Heavy Armor3", else 0. Edwinna (Ald-ruhn, Guild of Mages) answers "chimarvamidium"
// with "The book has been returned?" (INFO 9005325072360828695: bookInBox == 1, MG_ReturnBook >= 10;
// Journal MG_ReturnBook 100, two amulets) before "Like I said, take Chimarvamidium back"
// (INFO 3116585172347815368: MG_ReturnBook >= 10). Before 129 the script ran on the peer's shared
// chest row; before 130 the write to Edwinna (another cell) was never filed, and the hand-in's older
// "Set bookInBox to 0" replayed over it at the Ald-ruhn guild's cell entry.
//   0. A and B boot in Ald-ruhn, Guild of Mages; marks, the class table, Mages Guild rank 3 and the
//      quest state (SEAM: MG_StealBook 100, MG_Apprentice 100, MG_ReturnBook 10 by quest:). A files
//      Edwinna's bookInBox 0 (mvar:, what the StealBook hand-in's "Set bookInBox to 0" does). B holds
//      the book (give:, as Edwinna's MG_ReturnBook 10 line hands it) and never returns it.
//   1. A goes to Vivec, Guild of Mages (SEAM: PositionCell beside the chest; the trip is not played),
//      opens the chest with Sirilonwe's key (SEAM: Unlock in the activation window, as a key does),
//      takes the book out (the steal, chesttake:) and puts it back (chest:put:).
//   2. A goes back to the Ald-ruhn guild (SEAM: PositionCell). Edwinna's bookInBox reads 1 on A's
//      engine (the cross-cell write was filed and won over the older 0); B's reads 0.
//   3. A asks Edwinna about "chimarvamidium": INFO 9005325072360828695, MG_ReturnBook 100. B asks
//      too: INFO 3116585172347815368, MG_ReturnBook stays 10.
//   4. A relogs in the Ald-ruhn guild: MG_ReturnBook 100 kept, bookInBox 1 restored.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the take from Sirilonwe's owned chest raises no fight in
// the guild (a small theft bounty is fine); PositionCell lands within reach of the chest.
// RETAIL DATA + managed peer + the scanner's tables with [sharing] scriptClasses + TEST_HOOKS
// (quest:, faction:, mvar:, give:, mwscript:, chest:*, chesttake:, lscript:, bot:). Peer rebuild
// (tables, server) and engine rebake with 8c98723b9. Unrun at commit time (node --check and
// s1559plan.test.ts only).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { STEP, countOf, give, hasExpr, relogFresh, stageOf } from './_journey.mjs';
import { stageExpr } from './_dialogue.mjs';
import { MARK, converse, scriptMove, seam, seamRank } from './_contract.mjs';
import { localsOf } from './_mwread.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;

export const QUEST = 'mg_returnbook';
export const BEFORE = [['mg_stealbook', 100], ['mg_apprentice', 100], [QUEST, 10]];
export const BOOK = 'bookskill_heavy armor3';
export const CHEST = 'de_p_chest_02_sirilonwe';
export const EDWINNA = 'edwinna elbert';
export const SIRILONWE = 'sirilonwe';
export const TOPIC = 'chimarvamidium';
export const INFO = { returned: '9005325072360828695', likeISaid: '3116585172347815368' };
export const ALDRUHN = 'Ald-ruhn, Guild of Mages';
export const VIVEC = 'Vivec, Guild of Mages';
// The chest stands at 514 238 -494 in Vivec, Guild of Mages (Morrowind.esm, c:215120:0).
const BY_CHEST = { x: 514 + 90, y: 238, z: -494 + 10 };
// Edwinna stands at 2095 -297 -626 in Ald-ruhn, Guild of Mages (c:84443:0).
const BY_EDWINNA = { x: 2095 - 120, y: -297, z: -626 + 10 };
const MARKS = [1559, 1560];
const ALDRUHN_RE = /^ald-ruhn, guild of mages$/i;
const VIVEC_RE = /^vivec, guild of mages$/i;

const bookInBox = async (c) => {
  const l = await localsOf(c, EDWINNA);
  assert.ok(l.present, `${c.name}: no ${EDWINNA} on this engine`);
  return Number(l.vars?.bookinbox ?? NaN);
};
const viewHolds = (key, n) => `(function(){var v=JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(key)}]||{};var t=0;for(var k in v)if(k.toLowerCase()===${JSON.stringify(BOOK)})t+=Number(v[k]||0);return t===${Number(n)};})()`;

async function openChest(ctx, c, key, what) {
  await c.cmd('chest:open');
  await c.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), ${JSON.stringify(key)})`, STEP, `${c.name}: ${what}: the chest's state never arrived (still locked for A?)`);
  await ctx.sleep(1_500);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,6')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: ALDRUHN };
  let a = await ctx.launchClient('rbook-a', '', boot);
  const b = await ctx.launchClient('rbook-b', '', boot);

  // --- 0. marks, classes, rank, the quest state; A's older 0, B's book.
  for (const [c, mark] of [[a, MARKS[0]], [b, MARKS[1]]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    await waitClasses(c);
    await seamRank(ctx, c, 'mages guild', 3, "Edwinna's lines are for guild members");
    seam(ctx, c, `${BEFORE.map(([q, s]) => `${q} ${s}`).join(', ')} by quest: (the steal, the hand-in and Huleen's hut are not played)`);
    for (const [q, s] of BEFORE) {
      await c.cmd(`quest:${q}:${s}`);
      await c.waitFor(stageExpr(q, s), STEP, `${c.name}: quest: did not write ${q} ${s}`);
    }
  }
  seam(ctx, a, `${EDWINNA}.bookInBox 0 by mvar: (the MG_StealBook hand-in's "Set bookInBox to 0")`);
  await a.cmd(`mvar:${EDWINNA}:bookinbox:0`);
  await ctx.sleep(3_000);
  assert.equal(await bookInBox(a), 0, "A: Edwinna's bookInBox is not 0 after the hand-in's write");
  seam(ctx, b, `${BOOK} given (give:): Edwinna's MG_ReturnBook 10 line hands it back; B keeps it`);
  await give(ctx, b, BOOK, 1);
  ctx.log('ok 0: both on MG_ReturnBook 10; A filed bookInBox 0; B holds the book');

  // --- 1. A in Vivec: the chest, the steal, the put back.
  seam(ctx, a, `to ${VIVEC} beside Sirilonwe's chest by PositionCell (the trip is not played)`);
  await scriptMove(ctx, a, EDWINNA, `Player->PositionCell ${BY_CHEST.x} ${BY_CHEST.y} ${BY_CHEST.z} 180 "${VIVEC}"`, VIVEC_RE, `placed in ${VIVEC}`);
  await a.eval('window.omw.state.chestAdopted = ""; 1');
  await a.cmd(`chest:adopt:${CHEST}`);
  await a.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, 'A: chest:adopt ran');
  const key = String(await a.eval('window.omw.state.chestAdopted'));
  assert.notEqual(key, 'none', `A: no ${CHEST} in ${VIVEC}`);
  seam(ctx, a, "the chest opened with Sirilonwe's key: Unlock inside the activation's lock watch (a key unlocks within it)");
  await a.cmd('chest:open');
  await a.cmd(`mwscript:${CHEST}:Unlock`);
  await ctx.sleep(5_000);
  await openChest(ctx, a, key, 'after the key');
  await a.eval('window.omw.state.chestTakeAll = ""; 1');
  await a.cmd(`chesttake::${BOOK}*`);
  await a.waitFor('String(window.omw.state.chestTakeAll||"") !== ""', STEP, 'A: the take ran');
  assert.equal(String(await a.eval('window.omw.state.chestTakeAll')), `${BOOK}=1`, `A: the take did not move the chest's one ${BOOK}`);
  // Pass 80: the flaky try's take never reached the server; A's own container lines say why.
  try {
    await a.waitFor(viewHolds(key, 0), STEP, "A: the server never committed the steal from A's view of the chest");
  } catch (e) {
    const lines = a.logMatches(/\[mp\].*(container|ContainerOp|loot:|OUTBOUND DROPPED|mpChestTake|CONTAINER NOT WATCHED)/i);
    ctx.log(`  A's [mp] container lines (${lines.length}):\n${lines.slice(-40).join('\n')}`);
    throw e;
  }
  assert.equal(await countOf(a, BOOK), 1, `A does not hold the stolen ${BOOK}`);
  ctx.log('ok 1a: A stole the book from the chest');
  await ctx.sleep(3_000);
  await openChest(ctx, a, key, 'the put back');
  await a.eval('window.omw.state.chestPut = ""; 1');
  await a.cmd(`chest:put:${BOOK}`);
  await a.waitFor(`String(window.omw.state.chestPut||"").indexOf(${JSON.stringify(`${BOOK}=moved`)}) === 0`, STEP, `A: chest:put moved nothing (${await a.eval('String(window.omw.state.chestPut||"")')})`);
  await a.waitFor(viewHolds(key, 1), STEP, "A: the server never committed the put into A's view of the chest");
  assert.equal(await countOf(a, BOOK), 0, `A still holds ${BOOK} after the put`);
  await ctx.sleep(5_000); // sirilonweChest runs (client class), the cross watch sends bookInBox 1
  ctx.log('ok 1b: A put the book back in the chest');

  // --- 2. Back in Ald-ruhn: A's 1 won over the older 0; B's stays 0.
  seam(ctx, a, `back to ${ALDRUHN} beside Edwinna by PositionCell`);
  await scriptMove(ctx, a, SIRILONWE, `Player->PositionCell ${BY_EDWINNA.x} ${BY_EDWINNA.y} ${BY_EDWINNA.z} 90 "${ALDRUHN}"`, ALDRUHN_RE, `placed in ${ALDRUHN}`);
  await ctx.sleep(5_000); // the cell state replay
  const ia = await bookInBox(a), ib = await bookInBox(b);
  ctx.log(`  bookInBox: A ${ia}, B ${ib}`);
  assert.equal(ia, 1, `A put the book back but Edwinna's bookInBox reads ${ia} on A's engine: the cross-cell write was lost or the older 0 replayed over it (finding 130)`);
  assert.equal(ib, 0, `B never returned the book but Edwinna's bookInBox reads ${ib} on B's engine (A's write leaked)`);
  ctx.log("ok 2: Edwinna's bookInBox is 1 for A, 0 for B");

  // --- 3. The endings.
  await converse(ctx, a, EDWINNA, [{ topic: TOPIC, expectInfo: INFO.returned }]);
  await a.waitFor(stageExpr(QUEST, 100), STEP, `A: ${QUEST} did not reach 100`);
  await converse(ctx, b, EDWINNA, [{ topic: TOPIC, expectInfo: INFO.likeISaid }], { side: 1 });
  await ctx.sleep(2_000);
  assert.equal(Number(await stageOf(b, QUEST)), 10, `B's ${QUEST} moved off 10`);
  ctx.log(`ok 3: A got "The book has been returned?" (${QUEST} 100); B got "Like I said" (${QUEST} 10)`);

  // --- 4. A relogs.
  a = await relogFresh(ctx, a, 'rbook-a', boot);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A after the relog: journal synced');
  await a.waitFor(stageExpr(QUEST, 100), STEP, `A after the relog: ${QUEST} is not 100`);
  await ctx.sleep(5_000);
  assert.equal(await bookInBox(a), 1, "A after the relog: Edwinna's bookInBox was not restored to 1");
  ctx.log(`ok 4: after the relog A keeps ${QUEST} 100 and bookInBox 1`);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: MG_ReturnBook's chest ending came for A, who put the book back, not for B; A kept it over a relog");
}
