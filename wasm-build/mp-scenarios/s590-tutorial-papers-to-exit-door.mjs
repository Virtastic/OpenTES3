// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s590 (OT3-619): THE VANILLA TUTORIAL, PRISON SHIP TO THE EXIT DOOR, TWO NEW PLAYERS AT ONCE.
// Every new player's first ten minutes hang on one chain in Morrowind.esm, and no other scenario
// walks it: s241 and s405 end creation by writing chargenstate -1, and s444 stands in for the
// papers greeting with the topic: hook (OT3-618). This one lets the GAME'S OWN SCRIPTS run the
// opening and answers what they put on screen:
//   ship    Jiub (chargen name, CharGenNameNPC) asks the name: EnableNameMenu;
//   dock    the guard (chargen dock guard, CharGenRaceNPC) asks the race when the player is
//           within 108 u: EnableRaceMenu;
//   office  Socucius Ergalla (chargen class, CharGenClassNPC), within 100 u: EnableClassMenu
//           (the three-way choice; we take "pick from the list"), EnableBirthMenu,
//           EnableStatReviewMenu, two tutorial boxes, then he ENABLES the release papers
//           (chargen statssheet) and says "Read your papers ... select 'Take'";
//   papers  a scroll: activating it reads it, its window's Take puts it in the pack;
//   door    CharGen Exit Door (CharGenDoorExitCaptain) refuses a character without the package
//           ("Make sure you ask Sellus Gravius about your duties before leaving.");
//   captain Sellus Gravius (chargen captain) greets a character CARRYING the papers with
//           Greeting 1's papers INFO: it takes the papers and names "Morrowind"; his
//           "Morrowind" answer names "duties"; "duties" at journal 0 writes
//           A1_1_FindSpymaster 1 and gives bk_a1_1_caiuspackage, the directions, 87 gold and
//           the topic "Caius Cosades";
//   door    with the package the exit door sets CharGenState -1 (creation ends) and opens onto
//           Seyda Neen (-2,-9), where the journal box (CharGenJournalMessage) comes up.
// Two fresh slots (newGame + a provisional charId: the server has both IN creation) do all of
// it at the same time, each on its own engine's copy of the ship and the office (the chargen
// sanctuary). Asserted per character: its own name / race / class / sign, its own papers, the
// refusal, the papers greeting, the topics, journal 1, one package, one set of directions,
// +87 gold; A leaves while B is still inside and creating, and B's journal, pack and creation
// do not move; both end outside, see each other, the server filed both, each stored record
// holds the stage, the items, the gold and the topics, and the server logged no refusal and no
// unexplained item for any of it. No Lua errors.
//
// WHAT THE EARLIER RUNS FOUND.
//   Run 1 (sweep 5, bake fa334381) opened the creation windows with the ui: hook (s405's way)
//   and set Socucius's `state` to 20 to skip his windows. It waited 120 s for his box. A
//   ChargenName window was on the GUI stack from the race step on ("ChargenRace: OK at 557,412
//   -> ChargenName"), and every chargen script starts with `if ( menumode == 1 ) return`.
//   Run 2 (sweep 6, bake 9; this loop, first form) showed where that window comes from: 557,412
//   is the race window's BACK button, and Back opens the name window (RaceDialog's buttons sit
//   right-aligned in an HBox: OK ends at x 630, Back is left of it). So race -> Back -> name ->
//   Enter -> race ... until the loop's cap. s405 presses the same spot and so leaves the name
//   window up for good (OT3-671). OK is now clicked at 616,411, and a window that closes into
//   the one its Back button opens is reported as that, at once.
//   Run 2 also showed that Jiub's name menu did not come by itself in 240 s, with no window and
//   no box up, while the dock guard's race menu did come once the scenario had typed a name.
//   Both wait on SayDone. The page starts audio only on a user gesture (the first-join tour's
//   x is the only click a harness boot gets, and it did not show), and a voice line in a
//   suspended AudioContext never ends. A Shift tap is no gesture to Chrome (modifier keys do
//   not activate). The scenario now resumes audio the way the page does on a gesture
//   (window.__omwResumeAudio under a DevTools user gesture), repeats it while it waits for
//   Jiub, and prints the contexts' states in every report. A real player arrives by a click on
//   the launcher, which Chrome carries over to the game page.
//   The scripts themselves are fine: the scanner classes the CharGen scripts `client`, so the
//   browser runs them. No window is opened by a hook and no script variable is written.
//   (Run 2's first attempt never joined: one streamed read blocked a frame for 70 s between
//   the dial and the hello. That is the client's, fixed in net.lua under this ticket.)
//   Run 3 (rerun 7, bake 9) got both players through the opening on the game's own triggers:
//   audio running, Jiub's name menu, the hatch, the dock guard's race menu (OK at 616,411),
//   Socucius's class choice (11 px above the centre), class list, birthsign, review (519,404)
//   and his three boxes, and the papers opened to read. Two things stopped it.
//   (a) No click pressed Take. The scroll and book windows are not drawn where their layout
//   says: they sit in MyGUI's JournalBooks layer, a 600x520 canvas scaled to fit the screen
//   and centred (components/myguiplatform/scalinglayer.cpp; 1.385x at 1280x720), and the
//   512x372 window is centred in THAT. Take (64x32 at 12,14 of the window) is at layer
//   56-120 x 88-120, on screen about 302-391 x 122-166, not at 396-460 x 188-220 where the
//   clicks went. inBook() now does that arithmetic, and from the next bake bot:take presses
//   the button's own click event (mp.testDialogue "take"), tried first.
//   (b) The second player's dock guard vanished before he had asked the race: the first
//   player's Socucius had disabled the dock's refs (his script does, every frame, on entering
//   the office), the client sent that as ObjectEnabled, and with NO sim peer the server keeps
//   last-writer-wins between humans for an unheld cell and relayed it. In production the peer
//   holds Seyda Neen and such a toggle is refused (world.enabled_peer_only), so the scenario
//   now runs with the server's own peer, as s405 does. If one new player's opening still
//   removes another's dock guard there, the second race menu never comes and the run fails.
//
// HOW IT IS DRIVEN. `drive()` is one loop per player: read the script message box on screen
// (bot:msgbox, OT3-626: a box has no UI mode, and uiMode says "MessageBox" for any of them) and
// press its first button; else answer the creation window that is up (by its UI mode); else,
// with nothing up, check the step's goal and give the step's nudge (stand beside the NPC whose
// script waits on GetDistance; activate the papers or the door). Every box and window it met is
// kept in a history, and a failure prints that history, the box on screen, the UI mode, the
// cell, and the local script variables of the chargen refs in the cell (lscript:, this commit:
// `state`, `timer`, `done`, enabled, distance), so one run says which line a script stopped on.
// Activation is refused while the world is paused (a box or a menu up: I.Activation), so every
// activate: is a nudge that is repeated until its effect shows.
//
// SEAMS (each logged): (a) the hatch: door:enter teleports through the ship's door (s405's
// leaveShip; the walk through the hold with the escort is not played); (b) the walks are
// snapto: beside the NPC a script measures the distance to; (c) inside the office the
// courtyard between its two halves (the barrel with Fargoth's ring, the two doors) is skipped
// by a snap within the same interior cell; (d) only if activating the dock's office door does
// not move the player: a PositionCell to that door's own destination. A creation window the
// game never opens by itself is opened by the ui: hook so the run can go on and report more,
// and that is a FAILURE at the end of the run, not a seam.
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - the class choice box (three ways + Back) is centred and its second button ("Give him the
//     info (Pick from Class List)") lies about 11 px above the screen centre (openmw_infobox
//     layout: four 24-27 px buttons, 6 px apart, in a dialog with a 4 px border);
//   - the race window's OK at 616,411 and the review window's at 519,404 (each the rightmost
//     button of a right-aligned bottom row; read from the layouts, not yet seen to work);
//   - without bot:take: the Take button at 44,30 of the scroll window, through the JournalBooks
//     layer's scale (computed, not yet seen to work);
//   - audio resumed under a DevTools gesture lets Jiub's line end, so his name menu comes
//     (run 2: the dock guard's menu came after real key presses; Jiub's own never has yet);
//   - the server grants the captain's conversation to a character still in creation, and
//     files what creation's last room gave (journal 1, the items, the topics) once
//     ChargenComplete lands.
// Frame-rate: every wait is on state; budgets are sized for clients at 0.25-0.5 fps.
// RETAIL DATA + the managed sim peer (it holds Seyda Neen, as in production; the ship and the
// office are the sanctuary and stay each player's own) + an engine baked with TEST_HOOKS=1
// (bot:msgbox; bot:take and lscript: are used when the bake has them).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { NL, RETAIL, srvEvents, waitSrv } from './_phase.mjs';
import { bot, countOf, goldOf, goodbye, pickTopic, stageExpr, stageOf, talkTo } from './_dialogue.mjs';
import { cellOf, poseOf, uiModeOf, whoami, withEvidence } from './_dayone.mjs';
import { docByGlobal, pick } from './_journey.mjs';
import { probeOf } from './_realfight.mjs';

export const managedPeer = true; // the peer holds Seyda Neen, as in production (see run 3 above)
export const windowSize = '1280,720'; // the creation windows' geometry
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;

const STEP = 60_000;
const SHIP = 'Imperial Prison Ship';
const OFFICE = 'Seyda Neen, Census and Excise Office';
const JIUB = 'chargen name', DOCK_GUARD = 'chargen dock guard', CLASS_NPC = 'chargen class', CAPTAIN = 'chargen captain';
const OFFICE_DOOR = 'chargen customs door'; // the dock's door into the office (exterior -2,-9)
const OFFICE_IN = '-48 -135 270'; // that door's own destination (Morrowind.esm DODT)
const PAPERS = 'chargen statssheet';
const EXIT_DOOR = 'chargen exit door'; // "CharGen Exit Door", script CharGenDoorExitCaptain
const EXIT_INSIDE = { x: 1175, y: -611, z: 272 }; // where its exterior twin (chargendoorjournal) puts a player: in front of it
const EXIT_TO = { x: -10199, y: -71534 }; // its destination, exterior -2,-9
const QUEST = 'a1_1_findspymaster';
const PACKAGE = 'bk_a1_1_caiuspackage', DIRECTIONS = 'bk_a1_1_directionscaiuscosades';
const MARK = 'FreedSlavesCounter';
// The dock runs from the ship's plank up to the office door; the guard walks it. Standing ahead
// of or behind him ALONG it keeps the player on the planks (beside it is water, and a body
// under the dock is more than his 108 u away).
const ALONG_DOCK = Math.atan2(-0.57, 0.82);
const WHO = [
  { label: 'tut-a', name: 'Tavia', rowDy: 0, mark: 61, side: 0, dockSide: ALONG_DOCK },
  { label: 'tut-b', name: 'Melsa', rowDy: 36, mark: 62, side: Math.PI, dockSide: ALONG_DOCK + Math.PI },
];
// The chargen refs whose local script state a failure report reads (those in the cell answer).
const DIAG_REFS = [JIUB, 'chargen boat guard 2', 'chargen_shipdoor', DOCK_GUARD, CLASS_NPC, PAPERS, 'chargen door guard', CAPTAIN, EXIT_DOOR, 'chargendoorjournal'];
const inOffice = `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(OFFICE.toLowerCase())}`;
const OUTDOORS = /^-?\d+,-?\d+$/;
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const SRV_RE = /chargen|character\.created|item\.|quest\.|dialogue|refus|reject|unexplained/;
const st = async (c, k) => String(await c.eval(`String(window.omw.state.${k}||'')`));
const first = (e) => String(e?.message ?? e).split(NL)[0].slice(0, 200);
const safe = async (fn, fallback) => { try { return await fn(); } catch (e) { return fallback === undefined ? `(${first(e)})` : fallback; } };
const gone = (c, mode, ms) => c.waitFor(`String(window.omw.state.uiMode||"none") !== ${JSON.stringify(mode)}`, ms, `${mode} closed`).then(() => true, () => false);

// A point inside a centred MyGUI window, in page coordinates (_dayone.mjs inWindow).
const inWindow = (c, winW, winH, x, y) => c.eval(`(function(){ var cv = document.getElementById('canvas'),
  r = cv.getBoundingClientRect(), sx = r.width / cv.width, sy = r.height / cv.height;
  var L = Math.floor((cv.width - ${Number(winW)}) / 2), T = Math.floor((cv.height - ${Number(winH)}) / 2);
  return { x: r.left + (L + ${Number(x)}) * sx, y: r.top + (T + ${Number(y)}) * sy }; })()`);
const clickIn = async (c, winW, winH, x, y) => { const q = await inWindow(c, winW, winH, x, y); await c.clickAt(q.x, q.y); };
// A point inside a window of MyGUI's JournalBooks layer (scroll, book, journal), in page
// coordinates. That layer is a 600x520 canvas scaled by min(W/600, H/520) and centred on the
// screen (scalinglayer.cpp screenToLayerCoords, inverted here), and the window is centred in
// the 600x520 (WindowBase::center reads the layer's size).
const BOOK_LAYER = { w: 600, h: 520 };
const inBook = (c, winW, winH, x, y) => c.eval(`(function(){ var cv = document.getElementById('canvas'),
  r = cv.getBoundingClientRect(), sx = r.width / cv.width, sy = r.height / cv.height;
  var k = Math.min(cv.width / ${BOOK_LAYER.w}, cv.height / ${BOOK_LAYER.h});
  var lx = Math.floor((${BOOK_LAYER.w} - ${Number(winW)}) / 2) + ${Number(x)}, ly = Math.floor((${BOOK_LAYER.h} - ${Number(winH)}) / 2) + ${Number(y)};
  var gx = (lx - ${BOOK_LAYER.w} / 2) * k + cv.width / 2, gy = (ly - ${BOOK_LAYER.h} / 2) * k + cv.height / 2;
  return { x: r.left + gx * sx, y: r.top + gy * sy, gx: Math.round(gx), gy: Math.round(gy), k: Math.round(k * 1000) / 1000 }; })()`);

// ---------------------------------------------------------------- per-player state and reports
const newState = (c, w) => ({ c, w, hist: [], boxes: [], done: new Map(), typed: false, named: false, tookPapers: false, takeTry: 0, classTry: 0, sameBox: 0, busyAt: Date.now(), soft: [], missing: new Set(), lscript: undefined, audioSaid: '', takeHook: undefined });
function note(ctx, s, text) {
  s.hist.push(text);
  ctx.log(`  ${s.c.name}: ${text}`);
}
const sawBox = (s, re) => s.boxes.some((t) => re.test(t));
/** A NEW error: the original's message, then `text`. (Appending to e.message is lost for an
 *  AssertionError: the harness prints err.stack, and assert fixes that text when it throws.) */
function withMore(e, text) {
  const at = String(e?.stack ?? '').split(NL).filter((l) => /^\s+at /.test(l)).slice(0, 3).join(NL);
  return new Error(`${e?.message ?? e}${NL}${text}${at ? `${NL}--- thrown at ---${NL}${at}` : ''}`, { cause: e });
}
/** drive() ran out of budget (as opposed to a hook that did not answer, or a window that would not close). */
class DriveTimeout extends Error {}

/** The states of the page's AudioContexts ("running" / "suspended"); [] when none exists yet. */
const audioOf = async (c) => JSON.parse(String(await c.eval('JSON.stringify((window.__omwAudioCtxs||[]).map(function(x){return x.state;}))')));
/** What the page does on a player's first click or key: resume audio. Under a DevTools user
 *  gesture, which also lets a context the engine creates later start by itself. */
async function resumeAudio(ctx, s, say) {
  const r = await safe(() => s.c.evalGesture(`(function(){ if (typeof window.__omwResumeAudio === 'function') window.__omwResumeAudio(); return 'asked'; })()`));
  await s.c.waitFor('(function(){var a=window.__omwAudioCtxs||[];return a.length>0&&a.every(function(x){return x.state==="running";});})()', 5_000, 'audio running').catch(() => {});
  const now = await safe(() => audioOf(s.c));
  if (say || JSON.stringify(now) !== s.audioSaid) { s.audioSaid = JSON.stringify(now); note(ctx, s, `audio after a gesture (${r}): ${JSON.stringify(now)}`); }
}

/** The script message box on screen (no UI mode of its own) and the UI mode, in one report. */
const screenOf = (c, timeoutMs = 120_000) => bot(c, 'msgbox', { allowFail: true, timeoutMs, what: 'the box and the window on screen' });

let nonceSeq = 0;
/** The local script state of the nearest content ref of `rec` (lscript:, OT3-619). */
async function lscript(c, rec) {
  const nonce = String(++nonceSeq);
  await c.cmd(`lscript:${rec}:${nonce}`);
  await c.waitFor(`(function(){try{return JSON.parse(window.omw.state.localScript||"{}").nonce===${JSON.stringify(nonce)};}catch(e){return false;}})()`, 10_000, `the lscript: hook answered for ${rec}`);
  return JSON.parse(await c.eval('window.omw.state.localScript'));
}

/** Everything a failure needs to say where this player's tutorial stands. */
async function report(ctx, s) {
  const c = s.c;
  const out = [`--- ${c.name} ---`];
  out.push(`cell="${await safe(() => cellOf(c))}" uiMode=${await safe(() => uiModeOf(c))} chargenDone=${await safe(() => st(c, 'chargenDone'))} pose=${JSON.stringify(await safe(() => poseOf(c)))}`
    + ` tour=${await safe(() => c.eval(`(function(){var t=document.getElementById('omw-tour');return !!t&&t.classList.contains('show');})()`))}`
    + ` audio=${JSON.stringify(await safe(() => audioOf(c)))}`);
  const scr = await safe(() => screenOf(c, 30_000), null);
  out.push(`box on screen: ${scr === null ? '(the bot did not answer)' : scr.msgbox ? `${JSON.stringify(scr.msgboxText)} ${JSON.stringify(scr.msgboxButtons)}` : 'none'}; bot mode=${scr?.mode}`);
  if (s.lscript !== false) {
    for (const rec of DIAG_REFS) {
      const r = await safe(() => lscript(c, rec), null);
      if (r === null) { s.lscript = false; out.push('script state: (no lscript: hook in this bake, or it did not answer)'); break; }
      s.lscript = true;
      if (r.present) out.push(`script state: "${rec}" enabled=${r.enabled} ${r.d} u away, ${r.scripted ? `locals ${JSON.stringify(r.vars)}` : `no local script${r.error ? ` (${r.error})` : ''}`}`);
    }
  }
  out.push(`boxes answered: ${JSON.stringify(s.boxes.slice(-12))}`);
  out.push(`history (last ${Math.min(s.hist.length, 30)} of ${s.hist.length}): ${s.hist.slice(-30).join(' | ')}`);
  out.push(`console: ${c.logMatches(/mpTestActivate|mpTestRunScript|nearestContentRef|door:enter|\[mp\] bot|addTopic|dialogue lock/).slice(-8).map((l) => l.slice(0, 220)).join(' | ')}`);
  return out.join(NL);
}

// ---------------------------------------------------------------- answering what is on screen
async function answerBox(ctx, s, scr) {
  const c = s.c;
  const text = String(scr.msgboxText ?? '');
  s.sameBox = s.boxes.length > 0 && s.boxes[s.boxes.length - 1] === text ? s.sameBox + 1 : 0;
  const again = s.sameBox;
  if (again >= 5) throw new Error(`${c.name}: the box ${JSON.stringify(text)} ${JSON.stringify(scr.msgboxButtons)} is still up after ${again} presses of its first button`);
  s.boxes.push(text);
  note(ctx, s, `box ${JSON.stringify(text.slice(0, 90))} ${JSON.stringify(scr.msgboxButtons)} -> button 0`);
  const r = await bot(c, 'msgbox:0', { allowFail: true, timeoutMs: 120_000, what: 'the box\'s first button' });
  if (!r.ok) {
    note(ctx, s, `(bot:msgbox:0 answered "${r.result}"; pressing Enter)`);
    await c.eval(`document.getElementById('canvas').focus()`);
    await c.key(ENTER);
  }
}

// One row of a list (or none), then OK. OK is the rightmost button at the bottom; `okFixed` is
// tried first (class 477,304 and sign 513,366 = w-14, h-12 are s405's and closed into the window
// underneath in runs 1 and 2, so they are OK).
// `backTo`: the window this one's BACK button opens. Landing there means the click pressed Back
// (run 2: the race window at 557,412 -> the name window, round and round).
async function rowAndOk(ctx, s, mode, win, row, okFixed, backTo) {
  const c = s.c;
  if (row) await clickIn(c, win.w, win.h, row.x, row.y);
  const tries = [okFixed, { x: win.w - 14, y: win.h - 12 }, { x: win.w - 22, y: win.h - 18 }, { x: win.w - 30, y: win.h - 12 }, { x: win.w - 38, y: win.h - 24 }].filter(Boolean);
  for (const p of tries) {
    await clickIn(c, win.w, win.h, p.x, p.y);
    if (await gone(c, mode, 20_000)) {
      const now = await uiModeOf(c);
      note(ctx, s, `${mode}: ${row ? `row at ${row.x},${row.y}, ` : ''}OK at ${p.x},${p.y} -> ${now}`);
      if (now === backTo) throw new Error(`${c.name}: the click at ${p.x},${p.y} of the ${win.w}x${win.h} ${mode} window pressed its BACK button, not OK: it closed into ${backTo}, the window Back opens (OK is the rightmost button of the bottom row)`);
      return;
    }
  }
  throw new Error(`${c.name}: no click on ${mode}'s OK button closed it (tried ${JSON.stringify(tries)} of a centred ${win.w}x${win.h} window)`);
}

const WINDOWS = {
  // Jiub's name window (or its second coming, name already in the field: only Enter then).
  ChargenName: async (ctx, s) => {
    const c = s.c;
    await c.eval(`document.getElementById('canvas').focus()`);
    if (!s.typed) {
      for (const ch of s.w.name) await c.key({ key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch });
      s.typed = true;
    }
    await c.key(ENTER);
    let how = 'Enter';
    if (!(await gone(c, 'ChargenName', 30_000))) { how = 'its OK button'; await clickIn(c, 320, 97, 285, 71); }
    if (!(await gone(c, 'ChargenName', 30_000))) throw new Error(`${c.name}: the name window did not close on Enter or on its OK button`);
    s.named = true;
    note(ctx, s, `ChargenName: "${s.w.name}" by ${how} -> ${await uiModeOf(c)}`);
  },
  // The race window (640x433): its button row is an HBox "0 393 626 28" in a client inset by 4,
  // right-aligned: OK ends at x 630 (about 42 wide), Back is left of it (about 529-582), y 397-425.
  ChargenRace: (ctx, s) => rowAndOk(ctx, s, 'ChargenRace', { w: 640, h: 433 }, { x: 344, y: 49 + s.w.rowDy }, { x: 616, y: 411 }, 'ChargenName'),
  // The three-way choice (an InfoBoxDialog: no list, four stacked buttons, centred). The second
  // button is "pick from the list". A click in a gap does nothing, so the next offset is tried;
  // a click that lands on another button is named by the mode it opens.
  ChargenClass: async (ctx, s) => {
    const c = s.c;
    const offsets = [-11, -15, -7, -19, -3];
    if (s.classTry >= offsets.length) throw new Error(`${c.name}: no click at ${JSON.stringify(offsets)} px from the screen centre pressed a button of the class choice box (uiMode still ChargenClass)`);
    const dy = offsets[s.classTry++];
    const at = await c.eval(`(function(){ var r = document.getElementById('canvas').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const sy = Number(await c.eval(`(function(){ var cv = document.getElementById('canvas'); return cv.getBoundingClientRect().height / cv.height; })()`)) || 1;
    await c.clickAt(at.x, at.y + dy * sy);
    const closed = await gone(c, 'ChargenClass', 15_000);
    const now = await uiModeOf(c);
    note(ctx, s, `ChargenClass: click ${dy} px from the centre -> ${closed ? now : 'still up'}`);
    if (now === 'ChargenClassGenerate' || now === 'ChargenClassCreate') {
      throw new Error(`${c.name}: the click ${dy} px from the screen centre hit the class choice's "${now === 'ChargenClassGenerate' ? 'answer his questions' : 'create a custom class'}" button, not "pick from the list": `
        + `the buttons are ${now === 'ChargenClassGenerate' ? 'lower' : 'higher'} on screen than computed (four stacked buttons, centred; pick is the second)`);
    }
  },
  ChargenClassPick: (ctx, s) => rowAndOk(ctx, s, 'ChargenClassPick', { w: 491, h: 316 }, { x: 100, y: 17 + s.w.rowDy }, { x: 477, y: 304 }, 'ChargenClass'),
  ChargenBirth: (ctx, s) => rowAndOk(ctx, s, 'ChargenBirth', { w: 527, h: 378 }, { x: 120, y: 17 + s.w.rowDy }, { x: 513, y: 366 }, 'ChargenClass'),
  // The review sheet (541x428): its button row is 24 px high at y 392-416 and ends at x 529
  // (openmw_chargen_review.layout: HBox "0 388 525 24" in a client inset by 4), OK rightmost.
  ChargenClassReview: (ctx, s) => rowAndOk(ctx, s, 'ChargenClassReview', { w: 541, h: 428 }, null, { x: 519, y: 404 }, 'ChargenBirth'),
  // The papers, open to read: the window's Take button. First by bot:take (the button's own
  // click event; an engine baked before it answers bad-command or bad-op), else by a click at
  // the button: 64x32 at 12,14 of the 512x372 window (openmw_scroll.layout; the texture is
  // 64x32), through the JournalBooks layer's scale. Close is at x >= 415, far from all of these.
  Scroll: async (ctx, s) => {
    const c = s.c;
    const taken = async (how) => {
      const n = await countOf(c, PAPERS);
      s.tookPapers = n >= 1; // 0 here is not final: the step's goal counts again
      note(ctx, s, `Scroll: Take by ${how} -> closed, ${n} x ${PAPERS} in the pack`);
    };
    if (s.takeHook !== false) {
      const r = await bot(c, 'take', { allowFail: true, timeoutMs: 120_000, what: 'the scroll window\'s Take button' });
      if (r.ok && (await gone(c, 'Scroll', 20_000))) return taken('bot:take');
      if (/^(bad-command|bad-op|no-binding)/.test(String(r.result))) s.takeHook = false; // this bake has no such step
      note(ctx, s, `Scroll: bot:take answered "${r.result}"${r.ok ? ' but the window stayed' : ''}; clicking the button`);
      if (!(await c.eval('String(window.omw.state.uiMode||"none") === "Scroll"'))) return;
    }
    const pts = [{ x: 44, y: 30 }, { x: 30, y: 24 }, { x: 60, y: 36 }, { x: 22, y: 40 }, { x: 70, y: 20 }];
    if (s.takeTry >= pts.length) {
      const at = await safe(() => inBook(c, 512, 372, pts[0].x, pts[0].y));
      throw new Error(`${c.name}: no click on the scroll window's Take button closed it (tried ${JSON.stringify(pts)} of the 512x372 window in the 600x520 JournalBooks layer; `
        + `the first is screen ${JSON.stringify(at)}; bot:take ${s.takeHook === false ? 'is not in this bake' : 'did not take it either'}; uiMode Scroll)`);
    }
    const p = pts[s.takeTry++];
    const q = await inBook(c, 512, 372, p.x, p.y);
    await c.clickAt(q.x, q.y);
    if (!(await gone(c, 'Scroll', 20_000))) { note(ctx, s, `Scroll: a click at ${p.x},${p.y} of the window (screen ${q.gx},${q.gy}, layer scale ${q.k}) did not close it`); return; }
    await taken(`a click at ${p.x},${p.y} of the window (screen ${q.gx},${q.gy})`);
  },
  // Run 2: one player had the engine's main menu up on the dock (nothing here presses Escape
  // with no window up; a tab that lost focus?). Closed, and said.
  MainMenu: async (ctx, s) => {
    await s.c.cmd('svc:close:MainMenu').catch(() => {});
    if (!(await gone(s.c, 'MainMenu', 5_000))) { await s.c.eval(`document.getElementById('canvas').focus()`); await s.c.key(ESC); await gone(s.c, 'MainMenu', 5_000); }
    note(ctx, s, `MainMenu was up: closed -> ${await uiModeOf(s.c)}`);
  },
  // The page's own hold (the first-join tour): closed by its x, as a player does.
  Interface: async (ctx, s) => {
    await s.c.dismissTour(3_000).catch(() => {});
    if ((await uiModeOf(s.c)) === 'Interface') { await s.c.eval(`document.getElementById('canvas').focus()`); await s.c.key(ESC); await gone(s.c, 'Interface', 5_000); }
    note(ctx, s, `Interface (the page's hold / the tour) -> ${await uiModeOf(s.c)}`);
  },
};

/**
 * Answer what the game puts on screen until `goal()` holds with nothing on screen.
 * `nudge` runs (at most every `nudgeEveryMs`) when nothing is on screen and the goal is not met.
 */
async function drive(ctx, s, goal, what, { budgetMs = 240_000, nudge = null, nudgeEveryMs = 8_000 } = {}) {
  const c = s.c;
  const until = Date.now() + budgetMs;
  let lastNudge = 0, strange = 0;
  for (;;) {
    if (Date.now() > until + 180_000) break; // boxes or windows kept coming long past the budget
    const scr = await screenOf(c);
    if (scr.msgbox) { s.busyAt = Date.now(); await answerBox(ctx, s, scr); s.busyAt = Date.now(); continue; }
    let mode = typeof scr.mode === 'string' && scr.mode !== '' ? scr.mode : await uiModeOf(c);
    if (mode === 'MessageBox') mode = 'none'; // the mirror's name for a box the bot no longer sees: look again
    if (mode === 'none') {
      if (await goal()) return;
      if (Date.now() > until) break;
      if (nudge && Date.now() - lastNudge >= nudgeEveryMs) { lastNudge = Date.now(); await nudge(); }
      await c.waitFor('String(window.omw.state.uiMode||"none") !== "none"', 3_000, 'a window or a box').catch(() => {});
      continue;
    }
    if (Date.now() > until) break;
    s.busyAt = Date.now();
    if (mode === 'Loading' || mode === 'LoadingWallpaper') { await gone(c, mode, 15_000); continue; }
    // The handlers wait on the page's uiMode mirror: let it show this window first.
    await c.waitFor(`String(window.omw.state.uiMode||"none") === ${JSON.stringify(mode)}`, 5_000, 'the mirror shows the window').catch(() => {});
    if (WINDOWS[mode]) {
      s.done.set(mode, (s.done.get(mode) ?? 0) + 1);
      if (s.done.get(mode) > 8) throw new Error(`${c.name}: the ${mode} window came up ${s.done.get(mode)} times while waiting for ${what}`);
      await WINDOWS[mode](ctx, s);
    } else {
      if (++strange > 4) throw new Error(`${c.name}: a window this scenario does not expect stays up while waiting for ${what}: uiMode=${mode}`);
      note(ctx, s, `unexpected window ${mode}: closing it`);
      await c.cmd(`svc:close:${mode}`).catch(() => {});
      if (!(await gone(c, mode, 5_000))) { await c.eval(`document.getElementById('canvas').focus()`); await c.key(ESC); await gone(c, mode, 5_000); }
    }
    s.busyAt = Date.now();
  }
  throw new DriveTimeout(`${c.name}: timeout (${budgetMs} ms) waiting for ${what}`);
}

/** Answer the boxes a step is known to raise (each of `res` seen). A box that does not come is
 *  noted, not a failure: what the step is FOR is asserted by the step itself. */
async function expectBoxes(ctx, s, res, what, budgetMs = 60_000) {
  try {
    await drive(ctx, s, async () => res.every((re) => sawBox(s, re)), what, { budgetMs });
  } catch (e) {
    if (!(e instanceof DriveTimeout)) throw e;
    note(ctx, s, `(${what}: not seen within ${budgetMs} ms; last boxes ${JSON.stringify(s.boxes.slice(-3).map((t) => t.slice(0, 40)))})`);
  }
}
/** Nothing on screen for `ms` from now (so an activation is not refused by a paused world). */
async function settle(ctx, s, ms, what) {
  s.busyAt = Date.now();
  await drive(ctx, s, async () => Date.now() - s.busyAt >= ms, what, { budgetMs: 120_000 });
}

/** Stand `dist` u from the NPC as this engine draws it (snapto:), on the side `side` (radians). */
async function standBy(ctx, s, npc, { reach = 90, dist = 60, side = 0 } = {}) {
  const c = s.c;
  const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const t = await probeOf(c, npc);
  if (!t) {
    if (!s.missing.has(npc)) { s.missing.add(npc); note(ctx, s, `(cannot stand by "${npc}": not among this engine's actors (actorProbe); said once)`); }
    return false;
  }
  const me = await poseOf(c);
  if (me && flat(t, me) <= reach) return true;
  const spot = { x: Math.round(t.x + dist * Math.cos(side)), y: Math.round(t.y + dist * Math.sin(side)), z: Math.round(t.z + 8) };
  await c.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
  await c.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${spot.x}),p.y-(${spot.y}))<40;})()`, 30_000, 'the snap landed').catch(() => {});
  const [t2, me2] = [await probeOf(c, npc), await poseOf(c)];
  const d = t2 && me2 ? flat(t2, me2) : Infinity;
  note(ctx, s, `stood by "${npc}": ${Math.round(d)} u (flat)${me2 && t2 ? `, ${Math.round(me2.z - t2.z)} u above` : ''}`);
  return d <= reach;
}

/** A creation window the game must open by itself; opened by the ui: hook only so the run can
 *  go on, which is then a failure of the run (s.soft). */
async function ownWindow(ctx, s, mode, what, opts) {
  try {
    await drive(ctx, s, async () => (s.done.get(mode) ?? 0) > 0, what, opts);
  } catch (e) {
    if (!(e instanceof DriveTimeout)) throw e;
    const why = `${s.c.name}: ${what} NEVER CAME BY ITSELF (${first(e)}).${NL}${await report(ctx, s)}`;
    s.soft.push(why);
    ctx.log(`  SOFT FAILURE (the run goes on with the ui:${mode} hook): ${why}`);
    await s.c.cmd(`ui:${mode}`);
    await drive(ctx, s, async () => (s.done.get(mode) ?? 0) > 0, `${what} (opened by the hook)`, { budgetMs: 120_000 });
  }
}

// ---------------------------------------------------------------- the opening, one player
async function creation(ctx, s) {
  const c = s.c, w = s.w;
  // THE PLAYER'S FIRST GESTURE. The scripts wait on SayDone, a voice line in a suspended
  // AudioContext never ends, and the page starts audio only on a gesture (see run 2 above).
  await c.eval(`document.getElementById('canvas').focus()`);
  await resumeAudio(ctx, s, true);
  // SHIP. Jiub's script: 1 s, his line, EnableNameMenu.
  await ownWindow(ctx, s, 'ChargenName', 'Jiub\'s name window (CharGenNameNPC: EnableNameMenu after his first line)',
    { budgetMs: 240_000, nudgeEveryMs: 10_000, nudge: () => resumeAudio(ctx, s, false) });
  note(ctx, s, 'SEAM: the hatch by door:enter (the walk through the hold with the escort is not played)');
  for (let i = 0; i < 4 && !OUTDOORS.test(await cellOf(c)); i++) {
    await c.eval("window.omw.state.doorEnter = ''; 'cleared'");
    await c.cmd('door:enter');
    await c.waitFor(`/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))`, 45_000, 'outdoors').catch(() => {});
    note(ctx, s, `hatch try ${i}: cell=${await cellOf(c)} door=${await st(c, 'doorEnter')}`);
  }
  assert.match(await cellOf(c), OUTDOORS, `${c.name} never left "${SHIP}" by its hatch (still in "${await cellOf(c)}")`);

  // DOCK. The guard asks the race once the player is within 108 u (his state 10 -> 20).
  await ownWindow(ctx, s, 'ChargenRace', 'the dock guard\'s race window (CharGenRaceNPC: EnableRaceMenu after "our records don\'t show from where")',
    { budgetMs: 300_000, nudge: () => standBy(ctx, s, DOCK_GUARD, { reach: 80, dist: 50, side: w.dockSide }) });

  // INTO THE OFFICE by the dock's door (no script on it: the engine's own teleport).
  for (let i = 0; i < 3 && !(await c.eval(inOffice)); i++) {
    await settle(ctx, s, 1_500, 'nothing on screen before the office door');
    await c.cmd(`activate:${OFFICE_DOOR}`);
    await c.waitFor(inOffice, 30_000, 'in the office').catch(() => {});
    note(ctx, s, `office door try ${i}: cell=${await cellOf(c)}`);
  }
  if (!(await c.eval(inOffice))) {
    note(ctx, s, `SEAM: activating "${OFFICE_DOOR}" did not move the player; PositionCell to its destination instead`);
    await c.cmd(`mwscript:${OFFICE_DOOR}:Player->PositionCell ${OFFICE_IN} 0 "${OFFICE}"`);
    await c.waitFor(inOffice, STEP, `${c.name} is in "${OFFICE}" (console: ${c.logMatches(/mpTestRunScript|mpTestActivate/).slice(-3).join(' | ')})`);
  }

  // SOCUCIUS. Within 100 u: class (choice, then the list), sign, review, two boxes, then he
  // enables the papers and says how to take them (his state 30 -> -1).
  await drive(ctx, s, async () => sawBox(s, /papers/i), 'Socucius Ergalla\'s "Read your papers" box (CharGenClassNPC through class, birthsign and review to its state 30)',
    { budgetMs: 600_000, nudge: () => standBy(ctx, s, CLASS_NPC, { reach: 90, side: w.side }) });
  for (const mode of ['ChargenClass', 'ChargenClassPick', 'ChargenBirth', 'ChargenClassReview']) {
    assert.ok((s.done.get(mode) ?? 0) > 0, `${c.name}: Socucius showed his papers box but the ${mode} window never came up (history: ${s.hist.slice(-20).join(' | ')})`);
  }

  // THE PAPERS: read (activation), Take (the scroll window's button).
  await drive(ctx, s, async () => s.tookPapers || (s.tookPapers = (await countOf(c, PAPERS)) >= 1), 'the release papers read and taken (activate, the Scroll window, its Take button)', {
    budgetMs: 300_000, nudgeEveryMs: 12_000,
    nudge: async () => {
      await c.cmd(`activate:${PAPERS}`);
      await c.waitFor('String(window.omw.state.uiMode||"none") !== "none"', 15_000, 'the papers opened').catch(() => {});
    },
  });
  // CharGenStatsSheet's two boxes about the inventory menu (OnPCAdd, then its state 10).
  await expectBoxes(ctx, s, [/Inventory Menu/i, /Like all menus/i], 'the papers\' two inventory-menu boxes');
}

/** Stand in front of the exit door (where its exterior twin puts a player); best effort. */
async function toExitDoor(ctx, s) {
  await s.c.cmd(`snapto:${EXIT_INSIDE.x},${EXIT_INSIDE.y},${EXIT_INSIDE.z}`);
  const ok = await s.c.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${EXIT_INSIDE.x}),p.y-(${EXIT_INSIDE.y}))<120;})()`, 30_000, 'at the exit door').then(() => true, () => false);
  if (!ok) note(ctx, s, `(the snap to the exit door did not land: pose ${JSON.stringify(await safe(() => poseOf(s.c)))})`);
}
const activateExit = (ctx, s) => async () => {
  await s.c.cmd(`activate:${EXIT_DOOR}`);
  await s.c.waitFor(`String(window.omw.state.uiMode||"none") !== "none" || !(${inOffice})`, 10_000, 'the exit door answered').catch(() => {});
};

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
const packOf = (d, id) => (d.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((n, i) => n + Number(i.n || 0), 0);
const knows = (d, t) => (d.topics ?? []).some((x) => String(x).toLowerCase() === t);

/** Run `fn(s)` for both players at once; a failure carries BOTH players' reports. */
async function both(ctx, states, what, fn) {
  const res = await Promise.allSettled(states.map((s) => fn(s)));
  const bad = res.map((r, i) => ({ r, s: states[i] })).filter((x) => x.r.status === 'rejected');
  if (bad.length === 0) return;
  const reports = [];
  for (const s of states) reports.push(await safe(() => report(ctx, s)));
  const e = bad[0].r.reason;
  throw withMore(new Error(`${what}: ${bad.map((x) => `${first(x.r.reason)}`).join(' || ')}`), `${reports.join(NL)}${NL}--- first failure in full ---${NL}${e?.stack ?? e}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const states = [];
  for (const w of WHO) {
    const c = await ctx.launchClient(w.label, '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId: 'c' + randomBytes(12).toString('hex') });
    await c.dismissTour(15_000).catch(() => {});
    assert.notEqual(await st(c, 'chargenDone'), '1', `${c.name}: a fresh slot must start IN character creation`);
    states.push(newState(c, w));
  }
  const [sa, sb] = states;
  const [a, b] = [sa.c, sb.c];
  const clients = [a, b];
  const soft = () => states.flatMap((s) => s.soft);
  try {
    const inCreation = srvEvents(ctx, 'conn.chargen_state').filter((e) => e.inChargen === true).map((e) => String(e.player));
    for (const w of WHO) assert.ok(inCreation.some((n) => n.toLowerCase().includes(w.label)), `the server does not have ${w.label} in creation (conn.chargen_state inChargen=true): ${JSON.stringify(inCreation)}`);

    // --- 1. the opening, both at once: name, hatch, race, office, class / sign / review, papers.
    await both(ctx, states, 'the opening (ship -> dock -> Socucius -> papers)', (s) => creation(ctx, s));
    const made = [await whoami(a), await whoami(b)];
    ctx.log(`created: ${JSON.stringify(made)}`);
    for (const [i, s] of states.entries()) {
      assert.equal(made[i].name, s.w.name, `${s.c.name} typed "${s.w.name}" and is called "${made[i].name}"`);
      assert.ok(made[i].race && made[i].class && made[i].sign, `${s.c.name}: race, class and birthsign are not all set: ${JSON.stringify(made[i])}`);
      assert.ok(await s.c.eval(inOffice), `${s.c.name} is not in the census office after the papers (in "${await cellOf(s.c)}")`);
      assert.notEqual(await st(s.c, 'chargenDone'), '1', `${s.c.name} left creation before the exit door`);
      assert.equal(await countOf(s.c, PAPERS), 1, `${s.c.name} holds ${await countOf(s.c, PAPERS)} release papers, not 1`);
      assert.equal(await stageOf(s.c, QUEST), undefined, `${s.c.name} already has ${QUEST}`);
      assert.equal(await countOf(s.c, PACKAGE), 0, `${s.c.name} already carries the package`);
    }
    assert.notEqual(made[0].race, made[1].race, `both ended up ${made[0].race}: B clicked the race list 36 px lower than A (s405: argonian / dark elf)`);
    ctx.log('ok: both went through the game\'s own creation windows and each took their own release papers');

    // --- 2. the exit door refuses a character without the package.
    await both(ctx, states, 'the exit door without the package', async (s) => {
      await toExitDoor(ctx, s);
      await drive(ctx, s, async () => sawBox(s, /Sellus Gravius/i), 'the exit door\'s "ask Sellus Gravius about your duties" box (CharGenDoorExitCaptain without the package)',
        { budgetMs: 180_000, nudgeEveryMs: 12_000, nudge: activateExit(ctx, s) });
      assert.ok(await s.c.eval(inOffice), `${s.c.name} left the office through the exit door WITHOUT the package (now in "${await cellOf(s.c)}")`);
      assert.notEqual(await st(s.c, 'chargenDone'), '1', `${s.c.name}: the refused exit door ended creation`);
    });
    ctx.log('ok: the exit door sends both back to the captain');

    // --- 3. both at the captain at once: papers greeting -> "Morrowind" -> "duties".
    const gold0 = new Map();
    for (const c of clients) gold0.set(c, await goldOf(c));
    note(ctx, sa, 'SEAM: the courtyard between the office\'s two halves (barrel, ring, two doors) is skipped by a snap to the captain');
    const hello = new Map();
    await both(ctx, states, 'opening the conversation with the captain', async (s) => {
      for (let i = 0; ; i++) {
        await standBy(ctx, s, CAPTAIN, { reach: 100, side: s.w.side });
        // CharGenDialogueMessage: "Press Activate to talk to the Captain ..." within 300 u.
        await expectBoxes(ctx, s, [/talk to the Captain/i], 'the captain\'s "press Activate to talk" box', i === 0 ? 45_000 : 10_000);
        await settle(ctx, s, 1_000, 'nothing on screen before talking to the captain');
        try { hello.set(s.c, await talkTo(ctx, s.c, CAPTAIN, { side: s.w.side })); break; } catch (e) {
          if (i >= 2) throw e;
          note(ctx, s, `talk try ${i} failed (${first(e)}); answering what is on screen and trying again`);
        }
      }
    });
    for (const c of clients) {
      const h = hello.get(c);
      ctx.log(`  ${c.name}: greeting INFO ${h.info}, offered ${JSON.stringify(h.topics)}`);
      assert.ok(h.topics.includes('morrowind'), `${c.name}: the captain's greeting did not name "Morrowind" (offered: ${JSON.stringify(h.topics)}; greeting INFO ${h.info}; responses ${JSON.stringify(h.responses)}). `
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

    // --- 4. A leaves first, while B is still inside and creating; then B.
    const outside = async (s) => {
      const c = s.c;
      await withEvidence(ctx, clients, SRV_RE, async () => {
        try {
          await toExitDoor(ctx, s);
          await drive(ctx, s, async () => !(await c.eval(inOffice)), 'the exit door to open with the package (CharGenDoorExitCaptain: CharGenState -1, Activate)',
            { budgetMs: 240_000, nudgeEveryMs: 12_000, nudge: activateExit(ctx, s) });
          const cell = await cellOf(c);
          assert.match(cell, OUTDOORS, `${c.name}: the exit door led to "${cell}", not the Seyda Neen exterior`);
          await c.waitFor('window.omw.state.chargenDone === "1"', STEP, `${c.name}: the exit door ended creation (CharGenState -1)`);
          const p = await poseOf(c);
          const d = p ? Math.hypot(p.x - EXIT_TO.x, p.y - EXIT_TO.y) : Infinity;
          note(ctx, s, `outside: cell ${cell}, ${Math.round(d)} u from the exit door's destination`);
          assert.ok(d < 800, `${c.name} came out ${Math.round(d)} u from the exit door's destination: another door?`);
          // CharGenJournalMessage on the door outside: "Press Journal to use your journal ...".
          await expectBoxes(ctx, s, [/journal/i], 'the journal box outside the exit door');
          await waitSrv(ctx, 'character.created', (es) => es.find((e) => String(e.account ?? '').toLowerCase().includes(s.w.label)), STEP,
            `the server filed ${s.w.label}'s new character (character.created)`);
        } catch (e) {
          throw withMore(e, await safe(() => report(ctx, s)));
        }
      });
    };
    await outside(sa);
    assert.ok(await b.eval(inOffice), `A leaving moved B (B is in "${await cellOf(b)}")`);
    assert.notEqual(await st(b, 'chargenDone'), '1', 'A leaving ended B\'s creation');
    assert.equal(await stageOf(b, QUEST), 1, "A's exit moved B's journal");
    assert.equal(await countOf(b, PACKAGE), 1, "A's exit took B's package");
    await outside(sb);
    assert.equal(await countOf(a, PACKAGE), 1, "B's exit changed A's package");
    ctx.log('ok: A left while B was still creating inside; then B; both stand in Seyda Neen');

    // --- 5. outside together, and the server's record of each.
    await withEvidence(ctx, clients, SRV_RE, async () => {
      for (const c of clients) await c.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, `${c.name} knows its id`);
      const ids = [Number(await a.eval('window.omw.state.playerId')), Number(await b.eval('window.omw.state.playerId'))];
      await a.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(${JSON.stringify(String(ids[1]))})`, STEP, 'A sees B outside the office');
      await b.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(${JSON.stringify(String(ids[0]))})`, STEP, 'B sees A outside the office');
      for (const s of states) {
        const c = s.c;
        await c.cmd(`gvar:${MARK}:${s.w.mark}`);
        const d = await storedWhen(ctx, s.w.mark, (x) => pick(x.journal ?? {}, QUEST) === 1 && packOf(x, PACKAGE) === 1 && packOf(x, DIRECTIONS) === 1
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
      const text = JSON.stringify(e).toLowerCase();
      if (ids.some((id) => text.includes(id))) bad.push(line.slice(0, 320));
    }
    assert.equal(bad.length, 0, `the server refused or could not explain part of the tutorial errand:${NL}${bad.join(NL)}`);
    assert.equal(srvEvents(ctx, 'item.unexplained_increase').length, 0,
      `item.unexplained_increase was logged during the tutorial: ${JSON.stringify(srvEvents(ctx, 'item.unexplained_increase')).slice(0, 600)}`);
    for (const c of clients) assert.deepEqual(c.luaErrors(), [], `no Lua error on ${c.name}`);
  } catch (e) {
    if (soft().length) throw withMore(e, `--- EARLIER IN THIS RUN: a creation window the game did not open by itself ---${NL}${soft().join(NL)}`);
    throw e;
  }
  assert.ok(soft().length === 0, `the tutorial was walked to the end, but only with a creation window opened by the ui: hook:${NL}${soft().join(NL)}`);
  ctx.log('PASS: two new players walked the tutorial at once on the game\'s own scripts (name, race, class, sign, review, papers -> "Morrowind" -> "duties" -> package, 87 gold, journal 1 -> the exit door), each on their own copy, and the server filed both cleanly');
}
