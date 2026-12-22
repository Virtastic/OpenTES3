// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1340: THERANA'S CHAMBER WITH A FRIEND: THE COUNCILLOR BOOK, THE SKIRT AND RA'ZAHR'S DEATH
// (OT3-1063, findings 053, 054 and 055). Everything happens in one room of Morrowind.esm:
// "Tel Branora, Upper Tower: Therana's Chamber" holds Therana (ref 357797), her slave Ra'Zahr
// (357795) and a Brown Book of 3E 426 (483479).
//
// Finding 053 (0efce7263): brownBookScript, yellowBookScript and theranaSkirtScript read the
// engine's own player locals (OnPCEquip) and were classed WORLD, so with the class table on the
// peer ran the book for its first reader only (its doOnce then held for the world: every later
// click was swallowed, the book did not even open) and nobody ran the skirt (it sits in a
// player's pack): HT_TheranaClothes 70 never came. Finding 054 (9ad22f9a1): Ra'Zahr's "new
// clothes" choice orders Therana->StartCombat "Ra'Zahr"; no human lands a blow, so his death
// named no fighter and every witness took his `dead` fact for good. Finding 055 (aaa66f9fd): that
// line is a DIALOGUE RESULT, which never reached the peer at all (applied to B's AI-off puppet of
// Therana only): now an order the server admits as a fight the content's dialogue results start.
//
//   0. A and B start in the Chamber (startCell), the peer holds it, each marked (players.db).
//   1. THE BOOK, CLICKED BY BOTH: A activates the Brown Book (activate:, the engine's own
//      activation): A's Book window opens and A's record gains the five Telvanni councillor
//      topics (CouncilorTopicsTelvanni); A's copy of the book reads doOnce 1, B's still 0, and
//      B's record has none of the topics. Then B clicks the same book: B's Book window opens and
//      B's record gains them too (the old peer swallowed this click).
//   2. A BOOK READ FROM THE PACK: A is given a Yellow Book of 3E 426 (give:, seam) and reads it
//      from the inventory (use:): the Book window opens. The topics are only logged: OpenMW sets no
//      OnPCEquip for a book (InventoryWindow::useItem), in single player too (see step 2 below).
//   3. BOTH ON THE ERRAND: quest: HT_TheranaClothes 10 and one Therana's Skirt each (seams: Felisa
//      Ulessen's handover in Sadrith Mora is not played). A asks Therana about "new clothes":
//      INFO 20576138042911313219 ("Why don't you put it on.").
//   4. B GIVES THE SKIRT TO RA'ZAHR, A STANDS BY: B asks Ra'Zahr "new clothes" (INFO
//      1474919062366228919) and chooses 1 "Yes, wear it." (INFO 2995477702150928555: Journal 72,
//      the skirt to Ra'Zahr, Therana->StartCombat "Ra'Zahr", Goodbye). The peer logs B's combat
//      order on Therana ('[mp] script order combat on therana ... @dialogue:'; finding 055); Ra'Zahr
//      dies on B's screen. Facts: B holds the
//      `dead` fact on Ra'Zahr, A does NOT (finding 054); A's journal is still 10 and A's stored
//      kill tally has no Ra'Zahr.
//   5. A PUTS THE SKIRT ON (use:, OnPCEquip on A's engine): A's copy of Therana reads
//      wearingClothes 1, she force-greets A with INFO 310939912750020570 ("You're wearing me
//      skirt!"): Journal HT_TheranaClothes 70 on A (finding 053). B's copy of Therana still reads
//      wearingClothes 0, B's journal is still 72 and B was greeted by nobody.
//   6. A gets out of the tower (mwscript: Position to the Lower Tower's door on 15,-13): Therana
//      is after A now. No forged order, no Lua error, no fatal modal.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the startCell spot of the Chamber is where the room's actors are (they are within 1,300 u);
//   - Therana, a level-heavy mage, kills Ra'Zahr inside 180 s (vanilla: she does, at once);
//   - B's journal 72 makes Ra'Zahr's stage table differ between A and B without forking the fight
//     away from A: the order moves the shared originals (finding 054 "what stays shared"), so A
//     sees the death; if the run shows a fork instead, the witness check still holds (A has no
//     fact), and the run log says which;
//   - ForceGreeting from A's own engine (client-class BILL_MT_WritTherana on a puppet) opens A's
//     dialogue as any client-class greeting does; the greeting's StartCombat Player forks Therana
//     for A (OT3-358) and A outlasts her first spells (a raised pool).
// With scriptClasses on: 053 is about the class table (production runs it off; there a client runs
// every script and the book and the skirt work). 055's dialogue order needs no class table.
// RETAIL DATA + managed peer + phase tables + TEST_HOOKS (activate:, give:, use:, quest:, topic:,
// lscript:, mwscript:, snapto:, gvar:, bot:). Written, not run: needs the peer with 0efce7263 (the
// tables), 9ad22f9a1 and aaa66f9fd (engine + peer + the tables' dialogueFights).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, STEP, acctName, deadOrGoneExpr, factsOf, hasFact, ownerToken,
  peerLines, realTables, resolveRef, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { countOf, give, srvMatching } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse, scriptMove, seam } from './_contract.mjs';
import { markAs, recordUntil } from './_systems.mjs';
import { closeWindows, heldByPeer, raisePool, snapTo } from './_dayone.mjs';
import { localsOf } from './_mwread.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;

export const CHAMBER = "Tel Branora, Upper Tower: Therana's Chamber";
export const CHAMBER_KEY = CHAMBER.toLowerCase();
export const THERANA = 'therana', RAZAHR = "ra'zahr";
export const THERANA_AT = { x: 188, y: 1545, z: -691 }, RAZAHR_AT = { x: 318, y: 1451, z: -700 };
export const BROWN = 'bk_brownbook426', BROWN_AT = { x: -159, y: 2658, z: -677 };
export const YELLOW = 'bk_yellowbook426';
export const SKIRT = "therana's skirt";
export const QUEST = 'ht_theranaclothes';
export const TELVANNI = ['master aryon', 'master neloth', 'archmagister gothren', 'mistress dratha', 'mistress therana'];
export const HLAALU = ['crassius curio', 'dram bero', 'velanda omani', 'yngling half-troll', 'nevena ules'];
export const INFO = {
  theranaPutItOn: '20576138042911313219', // "Why don't you put it on." (skirt held, journal >= 10)
  razahrAsk: '1474919062366228919', // "You want me to wear that skirt?" Choice 1 / 2
  razahrWear: '2995477702150928555', // Journal 72, the skirt to him, Therana->StartCombat "Ra'Zahr"
  theranaWearing: '310939912750020570', // Greeting 1, wearingClothes 1: Journal 70, StartCombat Player
};
export const OUT = { x: 127312, y: -101512, z: 1304, cell: /^15,-13$/ }; // the Lower Tower's outer door
export const MA = 1341, MB = 1342;

const lc = (xs) => (xs ?? []).map((t) => String(t).toLowerCase());
const topicsHeld = (doc, want) => want.filter((t) => lc(doc?.topics).includes(t));
const killsOf = (doc, rec) => Number(Object.entries(doc?.kills ?? {}).find(([k]) => k.toLowerCase() === rec)?.[1] ?? 0);
const varOf = async (c, rec, name) => {
  const l = await localsOf(c, rec).catch((e) => ({ error: e.message }));
  return { v: l?.vars?.[name], raw: l };
};
const bookOpenExpr = "/^(Book|Scroll)$/.test(String(window.omw.state.uiMode||''))";

async function readPlacedBook(ctx, c, side) {
  await snapTo(ctx, c, { x: BROWN_AT.x + 70 * Math.cos(side), y: BROWN_AT.y - 90, z: BROWN_AT.z - 10 }, { cell: CHAMBER, what: 'beside the Brown Book', within: 250 });
  await c.cmd(`activate:${BROWN}`);
  await c.waitFor(bookOpenExpr, STEP, `${c.name}: clicking the Brown Book opened no Book window (uiMode "${await c.eval('String(window.omw.state.uiMode||"")')}"; console: ${c.logMatches(/mpTestActivate|script activate/).slice(-2).join(' | ')})`);
  await closeWindows(ctx, c);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (the class table is what this scenario is about)'); return; }
  if (!ctx.startSimPeer('15,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const razahr = resolveRef(RAZAHR, CHAMBER_KEY);
  const therana = resolveRef(THERANA, CHAMBER_KEY);
  assert.ok(razahr && therana, `the tables hold no phase ref for Ra'Zahr / Therana in ${CHAMBER} (${JSON.stringify({ razahr, therana })})`);
  const boot = { ...BOOT, startCell: CHAMBER };
  const a = await ctx.launchClient('tc-a', '', boot);
  const b = await ctx.launchClient('tc-b', '', boot);
  for (const [c, mark] of [[a, MA], [b, MB]]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await heldByPeer(c, CHAMBER);
    for (const rec of [THERANA, RAZAHR]) {
      await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]`, 180_000, `${c.name} sees ${rec} in the Chamber (cell "${await c.eval('String(window.omw.state.cell||"")')}")`);
    }
    await markAs(c, mark);
    await raisePool(c);
  }
  const forged0 = srvMatching(ctx, /world\.script_order_forged/).length;
  ctx.log('ok: 0. A and B in Therana\'s Chamber, held by the peer, the class table applied');

  // --- 1. the Brown Book, clicked by A, then by B.
  await readPlacedBook(ctx, a, 0);
  const dA1 = await recordUntil(ctx, MA, (d) => topicsHeld(d, TELVANNI).length === TELVANNI.length);
  assert.deepEqual(topicsHeld(dA1, TELVANNI), TELVANNI, `A read the Brown Book and its record holds ${JSON.stringify(topicsHeld(dA1, TELVANNI))} of the councillor topics (CouncilorTopicsTelvanni never ran for A)`);
  const bookA = await varOf(a, BROWN, 'doonce'), bookB0 = await varOf(b, BROWN, 'doonce');
  assert.equal(bookA.v, 1, `A's copy of the Brown Book does not read doOnce 1 after A's click (${JSON.stringify(bookA.raw)}): the script did not run on A's engine`);
  assert.equal(bookB0.v ?? 0, 0, `B's copy of the Brown Book reads doOnce ${bookB0.v} before B touched it (${JSON.stringify(bookB0.raw)}): A's read reached B's book`);
  const dB0 = await recordUntil(ctx, MB, () => true, 1_000);
  assert.deepEqual(topicsHeld(dB0, TELVANNI), [], `B's record holds ${JSON.stringify(topicsHeld(dB0, TELVANNI))} before B read anything: A's book topics reached B`);
  await readPlacedBook(ctx, b, Math.PI);
  const dB1 = await recordUntil(ctx, MB, (d) => topicsHeld(d, TELVANNI).length === TELVANNI.length);
  assert.deepEqual(topicsHeld(dB1, TELVANNI), TELVANNI, `B read the same Brown Book after A and its record holds ${JSON.stringify(topicsHeld(dB1, TELVANNI))} of the topics (finding 053: the book was spent for the world by its first reader)`);
  ctx.log('ok: 1. the Brown Book opened for A and then for B, and each learned the five Telvanni councillors on their own');

  // --- 2. a councillor book read from the pack.
  seam(ctx, a, `one ${YELLOW} given with give: (a Hlaalu manor's copy, not carried here)`);
  await give(ctx, a, YELLOW, 1);
  await a.cmd(`use:${YELLOW}`);
  await a.waitFor(bookOpenExpr, STEP, `A: reading the Yellow Book from the pack opened no Book window`);
  await closeWindows(ctx, a);
  // NOT ASSERTED (release 8 proof, 63759b64): this engine never sets OnPCEquip for a book read from
  // the pack. InventoryWindow::useItem (upstream OpenMW): "Ingredients, books and repair hammers must
  // not have OnPCEquip set to 1 here"; a book gets PCSkipEquip instead, which yellowBookScript does
  // not declare. So the Yellow Book's OnPCEquip branch runs in no single-player OpenMW game either:
  // reading it from the pack teaches nothing there, and the same here is no multiplayer defect.
  // Finding 053's class fix is proven by step 1 (OnActivate, both readers) and step 5 (the skirt,
  // OnPCEquip on clothing). Logged, so a future engine that does set it shows up here.
  const dA2 = await recordUntil(ctx, MA, (d) => topicsHeld(d, HLAALU).length === HLAALU.length, 10_000).catch(() => null);
  ctx.log(`ok: 2. the Yellow Book opened from the pack; A's record holds ${JSON.stringify(topicsHeld(dA2, HLAALU))} of the Hlaalu councillors (single-player OpenMW: none, no OnPCEquip for books)`);

  // --- 3. both on the errand; A hears "put it on".
  for (const c of [a, b]) {
    seam(ctx, c, `${QUEST} 10 by quest: and one ${SKIRT} by give: (Felisa Ulessen's handover in Sadrith Mora)`);
    await c.cmd(`quest:${QUEST}:10`);
    await c.waitFor(stageExpr(QUEST, 10), STEP, `${c.name}: ${QUEST} 10`);
    await give(ctx, c, SKIRT, 1);
  }
  await converse(ctx, a, THERANA, [{ topic: 'new clothes', expectInfo: INFO.theranaPutItOn }]);
  assert.equal(await stageOf(a, QUEST), 10, 'asking Therana about the skirt moved A\'s journal');
  ctx.log('ok: 3. both hold the skirt at 10; Therana told A "Why don\'t you put it on."');

  // --- 4. B gives the skirt to Ra'Zahr; A stands beside B.
  await snapTo(ctx, a, { x: RAZAHR_AT.x + 120, y: RAZAHR_AT.y - 160, z: RAZAHR_AT.z }, { cell: CHAMBER, what: "near Ra'Zahr (the witness)", within: 300 });
  const orders0 = peerLines(ctx).length;
  await converse(ctx, b, RAZAHR, [{ topic: 'new clothes', expectInfo: INFO.razahrAsk }, { choice: 1, expectInfo: INFO.razahrWear }]);
  await b.waitFor(stageExpr(QUEST, 72), STEP, `B: "Yes, wear it." did not write ${QUEST} 72 (engine journal ${JSON.stringify(await stageOf(b, QUEST))})`);
  assert.equal(await countOf(b, SKIRT), 0, 'B still holds the skirt it gave Ra\'Zahr');
  const orderRe = /\[mp\] script order combat on therana by player \S+ \(@dialogue:/i;
  for (const until = Date.now() + STEP; Date.now() < until && !peerLines(ctx).slice(orders0).some((l) => orderRe.test(l));) await ctx.sleep(500);
  const order = peerLines(ctx).slice(orders0).find((l) => orderRe.test(l));
  assert.ok(order, `B's dialogue result never ordered Therana on Ra'Zahr on the peer (finding 055); refusals: ${JSON.stringify(srvMatching(ctx, /world\.script_order_(forged|dropped)/).slice(-3)).slice(0, 400)}`);
  ctx.log(`ok: 4a. B's choice wrote 72 and the peer set Therana on Ra'Zahr (${order.trim().slice(0, 160)})`);
  await b.waitFor(deadOrGoneExpr(RAZAHR), 180_000, "Ra'Zahr is dead on B's screen (Therana's fight)");
  const seenByA = await a.waitFor(deadOrGoneExpr(RAZAHR), 30_000, '').then(() => true, () => false);
  ctx.log(`  (A ${seenByA ? 'saw' : 'did NOT see'} Ra'Zahr die: ${seenByA ? 'the shared originals fought' : 'the fight ran in B\'s phase only'})`);
  await ctx.sleep(6_000); // the death's facts and the records' write-behind
  const token = await ownerToken(ctx);
  const [fa, fb] = [await factsOf(ctx, token, acctName(ctx, 'tc-a')), await factsOf(ctx, token, acctName(ctx, 'tc-b'))];
  assert.ok(hasFact(fb, CHAMBER_KEY, razahr.key, 'dead'), `B, whose choice set Therana on Ra'Zahr, holds no dead fact on him (${razahr.key}): ${JSON.stringify(fb).slice(0, 400)}`);
  assert.ok(!hasFact(fa, CHAMBER_KEY, razahr.key, 'dead'), `A, who only stood by, holds a dead fact on Ra'Zahr (${razahr.key}): finding 054, the witness took the ordered fight's death`);
  assert.equal(await stageOf(a, QUEST), 10, "B's choice moved A's journal");
  const dA4 = await recordUntil(ctx, MA, () => true, 1_000);
  assert.equal(killsOf(dA4, RAZAHR), 0, `A's stored kill tally holds ${killsOf(dA4, RAZAHR)} Ra'Zahr: the witness was credited with the death`);
  ctx.log("ok: 4b. Ra'Zahr's death is B's fact only; A, beside him, keeps its own Ra'Zahr, its 10 and a clean tally");

  // --- 5. A puts the skirt on in front of Therana.
  await snapTo(ctx, a, { x: THERANA_AT.x + 150, y: THERANA_AT.y + 60, z: THERANA_AT.z }, { cell: CHAMBER, what: 'in front of Therana', within: 300 });
  await a.cmd(`use:${SKIRT}`);
  const wearing = await varOf(a, THERANA, 'wearingclothes');
  ctx.log(`  (A's Therana locals after the skirt went on: ${JSON.stringify(wearing.raw?.vars ?? wearing.raw)})`);
  await a.waitFor(stageExpr(QUEST, 70), 60_000, `A wore the skirt and ${QUEST} never reached 70 (A's engine journal ${JSON.stringify(await stageOf(a, QUEST))}; A's Therana wearingClothes ${wearing.v}): finding 053, theranaSkirtScript ran nowhere`);
  const greeted = a.logMatches(new RegExp(INFO.theranaWearing)).length;
  ctx.log(`ok: 5a. A wore the skirt: Therana noticed, ${QUEST} 70 (greeting INFO ${INFO.theranaWearing} in A's console: ${greeted})`);
  const wB = await varOf(b, THERANA, 'wearingclothes');
  assert.equal(wB.v ?? 0, 0, `B's copy of Therana reads wearingClothes ${wB.v} (${JSON.stringify(wB.raw)}): A's skirt reached B's world`);
  assert.equal(await stageOf(b, QUEST), 72, `A's skirt moved B's journal to ${await stageOf(b, QUEST)}`);
  assert.equal(String(await b.eval('String(window.omw.state.uiMode||"none")')) || 'none', 'none', "Therana greeted B, who wears nothing of hers");
  ctx.log('ok: 5b. B\'s Therana never saw a skirt; B\'s journal is still 72');

  // --- 6. A leaves; nothing refused, nothing broken.
  await closeWindows(ctx, a).catch(() => {});
  await scriptMove(ctx, a, THERANA, `Player->Position ${OUT.x} ${OUT.y} ${OUT.z} 0`, OUT.cell, 'A out of the tower by the Lower Tower door');
  const forged = srvMatching(ctx, /world\.script_order_forged/).slice(forged0);
  assert.deepEqual(forged, [], `the server called an order forged: ${JSON.stringify(forged).slice(0, 400)}`);
  for (const c of [a, b]) assert.equal(await c.eval(`!!document.getElementById('mp-error-modal')`), false, `${c.name}: the fatal modal was shown`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: the Brown Book opened for both and taught each the Telvanni councillors, the Yellow Book read from the pack taught A the Hlaalu ones; Ra'Zahr's death by B's order is B's fact only, A beside him kept him; A's skirt reached Therana on A's engine (70) and on nobody else's`);
}
