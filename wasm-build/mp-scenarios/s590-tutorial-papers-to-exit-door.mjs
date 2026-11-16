// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s590 (OT3-619): THE VANILLA TUTORIAL, PAPERS TO THE EXIT DOOR, TWO NEW PLAYERS AT ONCE. Every
// new player's first ten minutes hang on one chain in Morrowind.esm, and until now no scenario
// walked it: s241 and s405 end creation by writing chargenstate -1, and s444 stands in for the
// papers greeting with the topic: hook (OT3-618). This one plays the chain as the game wrote it:
//   1. carry the release papers ("chargen statssheet", a scroll: read, then its window's Take);
//   2. Sellus Gravius (chargen captain) greets a character carrying them with Greeting 1's
//      papers INFO ("First, let me take your identification papers ... welcome you to
//      Morrowind."): its result takes the papers and its text names "Morrowind";
//   3. his "Morrowind" answer ("... I have instructions on your duties.") names "duties";
//   4. "duties" at journal 0: A1_1_FindSpymaster 1, bk_a1_1_caiuspackage, the directions,
//      87 gold, and addtopic "Caius Cosades" (and eight more);
//   5. the census office's exit door (CharGen Exit Door, script CharGenDoorExitCaptain) refuses
//      a character without the package ("Make sure you ask Sellus Gravius about your duties")
//      and, with it, sets CharGenState -1 (creation ends) and opens onto Seyda Neen.
// Two fresh slots (newGame + a provisional charId: the server has both IN creation) do it side
// by side. Each runs the census office on its own engine (the chargen sanctuary), so nothing one
// does may reach the other: A leaves first while B is still inside, still creating, with its own
// papers/journal/pack untouched. Once both are out, the server's stored record of each holds
// the stage, the package, the gold and the topics, and the server logged no refusal or
// unexplained item for any of it (the package and the gold arrived in creation, from the game).
//
// WHAT IS REAL: the creation windows (s405's helpers: name typed, rows clicked), the ship's
// hatches (leaveShip), the papers read by activation and taken by a click on the scroll
// window's Take button, the captain's greeting / topics by the dialogue window's own handlers
// (the quest bot, _dialogue.mjs), both doors by activation (activate: = obj:activateBy, so the
// doors' MWScripts run their OnActivate exactly as for a click). Nothing writes a journal
// stage, a topic, chargenstate or an item.
// SEAMS (each logged): (a) the walk from the dock to the office door is a PositionCell to that
// door's own destination (door:enter refuses chargen cells by design, and the dock guard's race
// talk is s405's windows); (b) Socucius Ergalla's class / birthsign / stat-review sequence is
// jumped to its state 20 (his own script then shows the papers, as it does after the review
// window): mwscript:"chargen class":set state to 20. The windows themselves are s405's.
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - activate:"chargen statssheet" opens the Scroll window (CharGenStatsSheet: OnActivate ->
//     Activate + EnableInventoryMenu, so the Take button shows in creation), and the Take button
//     sits at (12,14) of the centred 512x372 scroll window at 1280x720 (openmw_scroll.layout);
//   - activate:"chargen exit door" runs CharGenDoorExitCaptain: a box without the package, the
//     teleport to exterior -2,-9 near (-10199,-71534) with it;
//   - the server files each character (character.created) when the exit door ends creation.
// Frame-rate: every wait is on state (uiMode, cell, counts, journal, the server log/db), with
// budgets sized for 2-lane sweeps (clients at 0.25-0.5 fps). No fixed sleep gates an assert.
// RETAIL DATA + an engine baked with TEST_HOOKS=1. No managed peer: the office is the sanctuary.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { NL, RETAIL, srvEvents, waitSrv } from './_phase.mjs';
import { countOf, goldOf, goodbye, moveNear, pickTopic, stageExpr, stageOf, talkTo } from './_dialogue.mjs';
import { cellOf, chargenName, chargenPicks, closeWindows, escapeWindows, leaveShip, poseOf, uiModeOf, withEvidence } from './_dayone.mjs';
import { docByGlobal, pick } from './_journey.mjs';

export const windowSize = '1280,720'; // the chargen windows (s405) and the scroll window's Take
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const STEP = 60_000;
const OFFICE = 'Seyda Neen, Census and Excise Office';
const OFFICE_DOOR = 'chargen customs door'; // the dock's door into the office (exterior -2,-9)
const OFFICE_IN = '-48 -135 270'; // that door's own destination (Morrowind.esm DODT)
const CLASS_NPC = 'chargen class'; // Socucius Ergalla, script CharGenClassNPC
const PAPERS = 'chargen statssheet';
const CAPTAIN = 'chargen captain';
const EXIT_DOOR = 'chargen exit door'; // "CharGen Exit Door", script CharGenDoorExitCaptain
const EXIT_TO = { x: -10199, y: -71534 }; // its destination, exterior -2,-9
const QUEST = 'a1_1_findspymaster';
const PACKAGE = 'bk_a1_1_caiuspackage', DIRECTIONS = 'bk_a1_1_directionscaiuscosades';
const MARK = 'FreedSlavesCounter';
const WHO = [{ label: 'tut-a', name: 'Tavia', rowDy: 0, mark: 61, side: 0 }, { label: 'tut-b', name: 'Melsa', rowDy: 36, mark: 62, side: Math.PI }];
const inOffice = `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(OFFICE.toLowerCase())}`;
const st = async (c, k) => String(await c.eval(`String(window.omw.state.${k}||'')`));
const SRV_RE = /chargen|character\.created|item\.|quest\.|refus|reject|unexplained/;

// A point inside a centred MyGUI window, in page coordinates (_dayone.mjs inWindow).
const inWindow = (c, winW, winH, x, y) => c.eval(`(function(){ var cv = document.getElementById('canvas'),
  r = cv.getBoundingClientRect(), sx = r.width / cv.width, sy = r.height / cv.height;
  var L = Math.floor((cv.width - ${Number(winW)}) / 2), T = Math.floor((cv.height - ${Number(winH)}) / 2);
  return { x: r.left + (L + ${Number(x)}) * sx, y: r.top + (T + ${Number(y)}) * sy }; })()`);

/** Close every tutorial box that turns up within `quietMs` of the last one (the chargen scripts
 *  raise them a frame or two apart). Returns how many were closed. */
async function drainBoxes(ctx, c, quietMs = 30_000) {
  let n = 0;
  for (; n < 6; n++) {
    const up = await c.waitFor('String(window.omw.state.uiMode||"none") === "MessageBox"', quietMs, 'a tutorial box').then(() => true, () => false);
    if (!up) break;
    await closeWindows(ctx, c);
  }
  return n;
}

/** Read the papers (activation opens the Scroll window) and press its Take button. */
async function takePapers(ctx, c) {
  for (let i = 0; i < 5 && (await uiModeOf(c)) !== 'Scroll'; i++) {
    if ((await uiModeOf(c)) === 'MessageBox') await closeWindows(ctx, c);
    await c.cmd(`activate:${PAPERS}`);
    await c.waitFor('window.omw.state.uiMode === "Scroll"', 30_000, 'the papers opened').catch(() => {});
  }
  if ((await uiModeOf(c)) !== 'Scroll') {
    throw new Error(`${c.name}: activating "${PAPERS}" never opened the Scroll window (uiMode=${await uiModeOf(c)}; `
      + `console: ${c.logMatches(/mpTestActivate|mpTestRunScript/).slice(-4).join(' | ')})`);
  }
  // TakeButton at (12,14) of the 512x372 window (openmw_scroll.layout; adjustButton keeps the
  // corner and sizes it to its texture). Close sits at x >= 415, so none of these can close it.
  for (const p of [{ x: 40, y: 26 }, { x: 30, y: 22 }, { x: 56, y: 30 }, { x: 24, y: 32 }]) {
    const q = await inWindow(c, 512, 372, p.x, p.y);
    await c.clickAt(q.x, q.y);
    if (await c.waitFor('window.omw.state.uiMode !== "Scroll"', 20_000, 'the scroll window closed').then(() => true, () => false)) {
      ctx.log(`  ${c.name}: Take at ${p.x},${p.y}`);
      break;
    }
  }
  assert.notEqual(await uiModeOf(c), 'Scroll', `${c.name}: no click on the scroll window's Take button closed it`);
  assert.equal(await countOf(c, PAPERS), 1, `${c.name}: the scroll window closed but the papers are not in the pack (Take not pressed?)`);
}

/** The server's stored record of the character marked `mark`, once `ok(doc)` holds. */
async function storedWhen(ctx, mark, ok, what) {
  const until = Date.now() + 120_000;
  let d = null;
  for (;;) {
    d = await docByGlobal(ctx, MARK, mark).catch(() => null);
    if (d && ok(d)) return d;
    if (Date.now() > until) break;
    await ctx.sleep(3_000);
  }
  const summary = d ? JSON.stringify({ stage: pick(d.journal ?? {}, QUEST), topics: (d.topics ?? []).slice(0, 20), inv: (d.inventory ?? []).filter((i) => /a1_1|gold_001|statssheet/i.test(String(i.id))) }) : 'no record with the marker';
  throw new Error(`the server's stored record (marker ${MARK} = ${mark}) never showed ${what}: ${summary}`);
}
const packOf = (d, id) => (d.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((s, i) => s + Number(i.n || 0), 0);
const knows = (d, t) => (d.topics ?? []).some((x) => String(x).toLowerCase() === t);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const clients = [];
  for (const w of WHO) {
    const c = await ctx.launchClient(w.label, '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId: 'c' + randomBytes(12).toString('hex') });
    await c.dismissTour(15_000).catch(() => {});
    assert.notEqual(await st(c, 'chargenDone'), '1', `${c.name}: a fresh slot must start IN character creation`);
    clients.push(c);
  }
  const [a, b] = clients;
  const who = new Map(clients.map((c, i) => [c, WHO[i]]));

  // --- 1. creation windows (s405), then out of the ship and into the census office.
  for (const c of clients) await escapeWindows(ctx, c);
  for (const c of clients) await chargenName(ctx, c, who.get(c).name);
  for (const c of clients) await chargenPicks(ctx, c, who.get(c).rowDy);
  for (const c of clients) await leaveShip(ctx, c);
  for (const c of clients) {
    await escapeWindows(ctx, c);
    ctx.log(`  SEAM ${c.name}: the walk from the dock into the office is a PositionCell to "${OFFICE_DOOR}"'s destination`);
    await c.cmd(`mwscript:${OFFICE_DOOR}:Player->PositionCell ${OFFICE_IN} 0 "${OFFICE}"`);
    await c.waitFor(inOffice, STEP, `${c.name} is in "${OFFICE}" (console: ${c.logMatches(/mpTestRunScript/).slice(-2).join(' | ')})`);
  }
  for (const c of clients) {
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CAPTAIN)}]`, 120_000, `${c.name} sees the captain in "${OFFICE}"`);
    assert.notEqual(await st(c, 'chargenDone'), '1', `${c.name} left creation before the exit door`);
    assert.equal(await stageOf(c, QUEST), undefined, `${c.name} already has ${QUEST}`);
    assert.equal(await countOf(c, PACKAGE), 0, `${c.name} already carries the package`);
    assert.equal(await countOf(c, PAPERS), 0, `${c.name} already carries the papers`);
  }
  ctx.log('ok: both new characters are in the census office, still in creation');

  // --- 2. the papers: Socucius shows them (his state 20), each reads and takes their own copy.
  for (const c of clients) {
    ctx.log(`  SEAM ${c.name}: Socucius's class / sign / review sequence jumped to his state 20 (the windows are s405's)`);
    await c.cmd(`mwscript:${CLASS_NPC}:set state to 20`);
  }
  // His state 30 raises "Read your papers ... select 'Take'": the papers are enabled by then.
  await Promise.all(clients.map((c) => c.waitFor('String(window.omw.state.uiMode||"none") === "MessageBox"', 120_000,
    `${c.name}: Socucius's "read your papers" box (his script reached state 30; console: ${c.logMatches(/mpTestRunScript/).slice(-2).join(' | ')})`)));
  await Promise.all(clients.map((c) => drainBoxes(ctx, c, 20_000)));
  for (const c of clients) await takePapers(ctx, c);
  // CharGenStatsSheet's two inventory-menu boxes (OnPCAdd, then state 10).
  await Promise.all(clients.map((c) => drainBoxes(ctx, c)));
  for (const c of clients) assert.equal(await countOf(c, PAPERS), 1, `${c.name}: holds ${await countOf(c, PAPERS)} release papers, not 1 (the other's take reached it?)`);
  ctx.log('ok: each took their own release papers by the scroll window\'s Take');

  // --- 3. the exit door refuses a character without the package.
  for (const c of clients) {
    await c.cmd(`activate:${EXIT_DOOR}`);
    await c.waitFor('String(window.omw.state.uiMode||"none") === "MessageBox"', STEP,
      `${c.name}: the exit door answered without the package (CharGenDoorExitCaptain's "ask Sellus Gravius about your duties" box; console: ${c.logMatches(/mpTestActivate/).slice(-2).join(' | ')})`);
    await closeWindows(ctx, c);
    assert.ok(await c.eval(inOffice), `${c.name} left the office through the exit door WITHOUT the package (now in "${await cellOf(c)}")`);
    assert.notEqual(await st(c, 'chargenDone'), '1', `${c.name}: the refused exit door ended creation`);
  }
  ctx.log('ok: the exit door sends both back to the captain');

  // --- 4. both at the captain at once: papers greeting -> "Morrowind" -> "duties".
  const gold0 = new Map();
  for (const c of clients) gold0.set(c, await goldOf(c));
  for (const c of clients) await moveNear(ctx, c, CAPTAIN, { side: who.get(c).side });
  // CharGenDialogueMessage: "Press Activate to talk to the Captain ..." within 300 u.
  await Promise.all(clients.map((c) => drainBoxes(ctx, c, 30_000)));
  const hello = new Map();
  for (const c of clients) hello.set(c, await talkTo(ctx, c, CAPTAIN, { side: who.get(c).side }));
  for (const c of clients) {
    const h = hello.get(c);
    ctx.log(`  ${c.name}: greeting INFO ${h.info}, offered ${JSON.stringify(h.topics)}`);
    assert.ok(h.topics.includes('morrowind'), `${c.name}: the captain's greeting did not name "Morrowind" (offered: ${JSON.stringify(h.topics)}; greeting INFO ${h.info}). `
      + 'A character carrying the papers must get the papers greeting, not "Who are you? Where are your papers?"');
    assert.ok(!h.topics.includes('duties'), `${c.name}: "duties" is offered before the captain named it (offered: ${JSON.stringify(h.topics)})`);
    assert.equal(await countOf(c, PAPERS), 0, `${c.name}: the papers greeting did not take the papers (its result: removeitem "chargen statssheet")`);
  }
  for (const c of clients) {
    const told = await pickTopic(c, 'morrowind');
    assert.ok(told.topics.includes('duties'), `${c.name}: the captain's "Morrowind" answer (INFO ${told.info}) did not teach "duties" (offered: ${JSON.stringify(told.topics)})`);
  }
  for (const c of clients) {
    const r = await pickTopic(c, 'duties');
    await c.waitFor(stageExpr(QUEST, 1), STEP, `${c.name}: "duties" wrote A1_1_FindSpymaster 1 (INFO ${r.info})`);
    assert.ok(r.topics.includes('caius cosades'), `${c.name}: "duties" did not teach "Caius Cosades" (addtopic; offered: ${JSON.stringify(r.topics)})`);
  }
  for (const c of clients) {
    assert.equal(await countOf(c, PACKAGE), 1, `${c.name}: the package was not handed over once`);
    assert.equal(await countOf(c, DIRECTIONS), 1, `${c.name}: the directions were not handed over once`);
    assert.equal(await goldOf(c), gold0.get(c) + 87, `${c.name}: the 87 gold of the errand did not arrive once (${gold0.get(c)} -> ${await goldOf(c)})`);
    assert.equal(await stageOf(c, QUEST), 1, `${c.name}: journal is not at A1_1_FindSpymaster 1`);
    await goodbye(c);
  }
  ctx.log('ok: both got the papers greeting, learned "Morrowind" -> "duties", journal 1, the package and 87 gold');

  // --- 5. A leaves first, while B is still inside and creating; then B.
  const outside = async (c) => {
    await withEvidence(ctx, clients, SRV_RE, async () => {
      await closeWindows(ctx, c);
      await c.cmd(`activate:${EXIT_DOOR}`);
      await c.waitFor(`!(${inOffice})`, 90_000, `${c.name} went out through the exit door (console: ${c.logMatches(/mpTestActivate/).slice(-2).join(' | ')})`);
      const cell = await cellOf(c);
      assert.match(cell, /^-?\d+,-?\d+$/, `${c.name}: the exit door led to "${cell}", not the Seyda Neen exterior`);
      await c.waitFor('window.omw.state.chargenDone === "1"', STEP, `${c.name}: the exit door ended creation (CharGenState -1)`);
      const p = await poseOf(c);
      const d = p ? Math.hypot(p.x - EXIT_TO.x, p.y - EXIT_TO.y) : Infinity;
      ctx.log(`  ${c.name} outside: cell ${cell}, ${Math.round(d)} u from the exit door's destination`);
      assert.ok(d < 800, `${c.name} came out ${Math.round(d)} u from the exit door's destination: another door?`);
      await waitSrv(ctx, 'character.created', (es) => es.find((e) => String(e.account ?? '').toLowerCase().includes(who.get(c).label)), STEP,
        `the server filed ${who.get(c).label}'s new character (character.created)`);
    });
  };
  await outside(a);
  assert.ok(await b.eval(inOffice), `A leaving moved B (B is in "${await cellOf(b)}")`);
  assert.notEqual(await st(b, 'chargenDone'), '1', 'A leaving ended B\'s creation');
  assert.equal(await stageOf(b, QUEST), 1, "A's exit moved B's journal");
  assert.equal(await countOf(b, PACKAGE), 1, "A's exit took B's package");
  await outside(b);
  assert.equal(await countOf(a, PACKAGE), 1, "B's exit changed A's package");
  ctx.log('ok: A left while B was still creating inside; then B; both stand in Seyda Neen');

  // --- 6. outside together, and the server's record of each.
  await withEvidence(ctx, clients, SRV_RE, async () => {
    for (const c of clients) await c.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, `${c.name} knows its id`);
    const ids = [Number(await a.eval('window.omw.state.playerId')), Number(await b.eval('window.omw.state.playerId'))];
    await a.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(${JSON.stringify(String(ids[1]))})`, STEP, 'A sees B outside the office');
    await b.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(${JSON.stringify(String(ids[0]))})`, STEP, 'B sees A outside the office');
    for (const c of clients) {
      const { mark } = who.get(c);
      await c.cmd(`gvar:${MARK}:${mark}`);
      const d = await storedWhen(ctx, mark, (x) => pick(x.journal ?? {}, QUEST) === 1 && packOf(x, PACKAGE) === 1 && packOf(x, DIRECTIONS) === 1
        && knows(x, 'duties') && knows(x, 'caius cosades'), 'journal 1, the package, the directions and the topics "duties" / "Caius Cosades"');
      assert.equal(packOf(d, 'gold_001'), gold0.get(c) + 87, `${c.name}: the stored gold is ${packOf(d, 'gold_001')}, not ${gold0.get(c) + 87}`);
      assert.equal(packOf(d, PAPERS), 0, `${c.name}: the stored pack still holds the release papers the captain took`);
    }
  });
  // Nothing about the errand was refused or unexplained: it came from the game, in creation.
  const ids = [PACKAGE, DIRECTIONS, 'gold_001', QUEST, PAPERS];
  const bad = [];
  for (const line of String(ctx.serverLogTail(400_000)).split(NL)) {
    const at = line.indexOf('{');
    if (at < 0) continue;
    let e; try { e = JSON.parse(line.slice(at)); } catch { continue; }
    if (!/unexplained|refus|reject|rubber|cheat/i.test(String(e.event ?? ''))) continue;
    const s = JSON.stringify(e).toLowerCase();
    if (ids.some((id) => s.includes(id))) bad.push(line.slice(0, 320));
  }
  assert.equal(bad.length, 0, `the server refused or could not explain part of the tutorial errand:${NL}${bad.join(NL)}`);
  assert.equal(srvEvents(ctx, 'item.unexplained_increase').length, 0,
    `item.unexplained_increase was logged during the tutorial: ${JSON.stringify(srvEvents(ctx, 'item.unexplained_increase')).slice(0, 600)}`);
  for (const c of clients) assert.deepEqual(c.luaErrors(), [], `no Lua error on ${c.name}`);
  ctx.log('PASS: two new players walked the tutorial at once (papers -> "Morrowind" -> "duties" -> package, 87 gold, journal 1 -> the exit door), each on their own copy, and the server filed both cleanly');
}
