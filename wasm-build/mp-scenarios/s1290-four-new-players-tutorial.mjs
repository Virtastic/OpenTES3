// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1290 (OT3-1064): FOUR NEW PLAYERS WALK THE WHOLE VANILLA TUTORIAL AT ONCE, ON THE GAME'S OWN
// SCRIPTS, THE WAY A PLAYTEST NIGHT DOES. Live 2026-12-01 (17eabffd): new accounts in chargen at the
// same time, one of them restarting with a new character. s405 makes two characters at once with
// the windows opened by hook and creation ended by a global; s590 walks the tutorial for two with
// seams (the hatch by door:enter, snaps beside the NPCs, the courtyard skipped). This one has FOUR
// fresh slots (newGame + a provisional #mpchar each: the server has all four in creation) and no
// seam on the tutorial path: every step is walked with the movement keys along the cell's own
// pathgrid, every object is used by facing it and pressing Activate (Space; the engine's activation
// by the activate: hook only when the key did not take, logged), every window and box is answered
// by real clicks and keys:
//   ship    Jiub's name window (CharGenNameNPC: his line, EnableNameMenu), the name typed; the
//           escort (CharGenWalkNPC: 8 s, the walk, his line, the "move" box, AIEscort) and the
//           walk down the deck, up the bow stairs and back to the hatch; the hatch box; the hatch;
//   dock    down the gangway to the dock guard (CharGenRaceNPC, within 108 u: EnableRaceMenu);
//   office  the customs door; Socucius Ergalla (CharGenClassNPC, within 100 u): the three-way
//           class choice (players 1 and 3 pick from the list, players 2 and 4 answer his ten
//           questions), the birthsign, the review sheet, his boxes; the release papers on the desk
//           (read, Take); the hall door, locked until the door guard (CharGenDoorGuardTalker) sees
//           the papers and unlocks it; through the stuff room to the courtyard door;
//   yard    the barrel (CharGenFatigueBarrel) and Fargoth's ring by the container's Take All;
//           the captain's door (CharGenDoorEnterCaptain: refuses without ring_keley);
//   captain the exit door refuses without the package (CharGenDoorExitCaptain); Sellus Gravius's
//           papers greeting -> "Morrowind" -> "duties" (journal 1, the package, the directions,
//           87 gold); the exit door: CharGenState -1, Seyda Neen.
// STAGGERED like a playtest night: players 1 and 2 start together, player 3 boots when player 1
// reaches Socucius (so 3 reaches the dock after 1 is in the office: Socucius's first frames
// disable the dock guard, the boat and the plank IN 1's GAME, and 3 must still get his own guard
// and race window), player 4 boots when player 1 reaches the exit door. Player 2 goes to a
// background tab for 20 s on the dock. Player 1, finished, walks back into the office by the
// outside door and talks to the captain while the others are still in it.
//
// ASSERTED, as FINDINGs (player, step, evidence), all collected and failed together at the end:
//   - every step within its time budget (a stuck player is a FINDING with its window/box history,
//     the box on screen, the cell and the chargen scripts' locals; that player stops there);
//   - each creation window came by itself (a window the game never opens is opened by the ui:
//     hook so the run can go on, and that is a FINDING), and only at its own step: a creation
//     window on a player at another step, or on a finished one, is someone else's leaking in;
//   - the dock guard stands in each player's own world when they reach the dock; the hall door is
//     still locked for a player without the papers and opens for one with them; each player takes
//     their OWN ring from the barrel; the exit door refuses each without the package;
//   - the captain greets each carrier with the papers greeting (the dialogue lock names him), and
//     "duties" gives this character one package, one set of directions, +87 gold and journal 1;
//   - a player's exit (and player 1's return to the captain) moves no other player's creation,
//     journal or pack; each exit files that account's own character.created;
//   - while in the tutorial no player is told a holder or puppets the peer's actors (no shared
//     NPC stream before chargen ends);
//   - no Lua or page errors on any client; no object.not_owner from a tutorial player in the
//     tutorial's cells; the dock refs Socucius disables are not disabled for everyone and no
//     tutorial player wrote them (/refstate), and no chargen NPC's script variable is filed in
//     Seyda Neen's shared cell (world.db);
//   - at the end: all four in Seyda Neen, CharGenState -1, their own name / race / class / sign,
//     the papers handed in, the vanilla clothes, the ring, the package, the directions, the gold,
//     journal 1; each sees the other three; each relogs and keeps all of it, and the stored
//     record agrees.
// Not played (optional in vanilla): the dagger and the stuff room's other items, the bed.
// The plan (refs, door arrivals, pathgrid routes, the scripts this relies on) is pinned against
// Morrowind.esm by server/test/s1290plan.test.ts.
// RETAIL DATA + the managed sim peer (holds Seyda Neen, as in production) + a TEST_HOOKS engine
// (bot:msgbox, bot:take, bot:talk, count:, whoami, lscript:, face:, activate: as a fallback).
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { NL, RETAIL, ownerToken, srvEvents, staffCommand } from './_phase.mjs';
import { bot, countOf, goldOf, goodbye, pickTopic, stageExpr, stageOf, talkPartner, talkTo } from './_dialogue.mjs';
import { cellOf, poseOf, uiModeOf, whoami } from './_dayone.mjs';
import { docByGlobal, globalOf, pick } from './_journey.mjs';
import { W, probeOf } from './_realfight.mjs';

export const managedPeer = true;
export const windowSize = '1280,720'; // the creation windows' geometry (s590)
export const bootTimeoutMs = 420_000;
export const timeoutMs = 180 * 60_000;

export const SHIP = 'Imperial Prison Ship';
export const OFFICE = 'Seyda Neen, Census and Excise Office';
export const SEYDA = '-2,-9';
export const REC = {
  jiub: 'chargen name', escort: 'chargen boat guard 2', hatch: 'chargen_shipdoor', dockGuard: 'chargen dock guard',
  customs: 'chargen customs door', socucius: 'chargen class', papers: 'chargen statssheet', doorGuard: 'chargen door guard',
  hall: 'chargen door hall', doorExit: 'chargen door exit', barrel: 'chargen barrel fatigue', captainDoor: 'chargen door captain',
  captain: 'chargen captain', exitDoor: 'chargen exit door', journalDoor: 'chargendoorjournal',
};
// Where the refs stand (Morrowind.esm; interiors in their own coordinates).
export const AT = {
  hatch: [79, -28, 337], dockGuard: [-9798, -72523, 126], customs: [-9978, -72344, 248], socucius: [242, -111, 211],
  papers: [149, -183, 261], doorGuard: [74, 191, 213], hall: [258, 256, 190], doorExit: [800, 909, 303],
  barrel: [-10781, -71863, 185], captainDoor: [-10659, -71945, 273], captain: [1366, -380, 196], exitDoor: [1185, -733, 304],
  journalDoor: [-10275, -71636, 261],
};
// Where each load door puts the player (its DODT).
export const ARRIVE = {
  hatch: [-8482, -73627, 320], customs: [-48, -135, 270], doorExit: [-11056, -72286, 240], captainDoor: [1173, -391, 272],
  exitDoor: [-10199, -71534, 232], journalDoor: [1175, -611, 272],
};
// The walks: points of each cell's own pathgrid (PGRD), consecutive points joined by its edges.
export const ROUTES = {
  // Lower deck from the bunk to the bow, up the bow stairs, back along the middle deck to the hatch.
  ship: { cell: SHIP, pts: [[89, -105, -107], [95, 27, -107], [84, 290, -107], [79, 724, -107], [17, 1015, -107], [9, 1286, 36], [7, 1470, 107],
    [-118, 1393, 107], [-112, 1110, 107], [15, 1102, 107], [99, 589, 107], [192, 209, 107], [215, -42, 107]] },
  dock: { cell: SEYDA, pts: [[-8488, -73728, 230], [-8788, -73728, 232], [-8496, -73345, 187], [-8728, -73211, 157], [-9038, -73029, 90]] },
  toCustoms: { cell: SEYDA, pts: [[-9038, -73029, 90], [-9272, -72865, 89], [-9745, -72565, 90], [-9912, -72393, 127]] },
  toSocucius: { cell: OFFICE, pts: [[-58, -122, 193], [177, -79, 193]] },
  toDoorGuard: { cell: OFFICE, pts: [[177, -79, 193], [178, 120, 195]] },
  hallToDoorExit: { cell: OFFICE, pts: [[178, 120, 195], [194, 433, 193], [191, 654, 193], [212, 869, 193], [427, 863, 192], [742, 869, 192]] },
  toBarrel: { cell: SEYDA, pts: [[-11211, -72216, 168], [-10909, -71794, 153]] },
  toCaptainDoor: { cell: SEYDA, pts: [[-10909, -71794, 153], [-10708, -72115, 152]] },
  toCaptain: { cell: OFFICE, pts: [[1206, -373, 192], [1486, -409, 192]] },
  toExitDoor: { cell: OFFICE, pts: [[1486, -409, 192], [1206, -373, 192], [1207, -659, 192]] },
};
export const UNDER_HATCH = [100, -30, 107]; // on the middle deck under the hatch, off pathgrid point 14
// The dock refs CharGenClassNPC disables every frame of its state 0 (in -2,-9; Morrowind.esm FRMR).
export const DOCK_REFS = { 'chargen dock guard': 172852, 'chargen boat guard 1': 172848, 'chargen boat': 172850, chargen_plank: 397559,
  chargen_ship_trapdoor: 289104, 'chargen_crate_01_misc01': 297461 };
export const CHARGEN_NPCS = [172852, 172848]; // the two with local scripts in -2,-9 (CharGenRaceNPC, CharGenBoatNPC)
// The captain's INFOs (Morrowind.esm): Greeting 1's papers greeting (removeitem "chargen statssheet",
// for a character carrying them) and "duties" at journal 0 (journal 1, directions, package, 87 gold).
export const INFO = { papersGreeting: '103402350204808451', duties: '1729913769476329813' };
export const RING = 'ring_keley';
export const PACKAGE = 'bk_a1_1_caiuspackage', DIRECTIONS = 'bk_a1_1_directionscaiuscosades';
export const QUEST = 'a1_1_findspymaster';
export const CLOTHES = ['common_shirt_01', 'common_pants_01', 'common_shoes_01']; // NPC_ "player"'s NPCO
const MARK = 'FreedSlavesCounter';
export const WHO = [
  { label: 'tut-1', name: 'Tavia', rowDy: 0, way: 'pick', mark: 71, side: 0 },
  { label: 'tut-2', name: 'Melsa', rowDy: 36, way: 'questions', mark: 72, side: Math.PI / 2 },
  { label: 'tut-3', name: 'Orvas', rowDy: 72, way: 'pick', mark: 73, side: Math.PI },
  { label: 'tut-4', name: 'Ilsin', rowDy: 108, way: 'questions', mark: 74, side: -Math.PI / 2 },
];
// The steps, in order, with their time budgets (clients at 0.25-0.5 fps) and the creation windows
// each may open: any other Chargen* window during a step is not this step's.
export const STEPS = [
  { id: 'ship', ms: 900_000, windows: ['ChargenName'] },
  { id: 'dock', ms: 600_000, windows: ['ChargenRace'] },
  { id: 'office-door', ms: 300_000, windows: [] },
  { id: 'socucius', ms: 900_000, windows: ['ChargenClass', 'ChargenClassPick', 'ChargenClassGenerate', 'ChargenBirth', 'ChargenClassReview'] },
  { id: 'papers', ms: 480_000, windows: [] },
  { id: 'hall', ms: 600_000, windows: [] },
  { id: 'ring', ms: 480_000, windows: [] },
  { id: 'captain-door', ms: 300_000, windows: [] },
  { id: 'sellus', ms: 600_000, windows: [] },
  { id: 'exit', ms: 360_000, windows: [] },
];
const STEP_INDEX = Object.fromEntries(STEPS.map((x, i) => [x.id, i]));
const TUTORIAL_CELLS = /^-2,-9$|prison ship|census and excise/i;

const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
const TAB = { key: 'Tab', code: 'Tab', keyCode: 9 };
const RIGHT = { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 };
const KEY_A = { key: 'a', code: 'KeyA', keyCode: 65 }, KEY_D = { key: 'd', code: 'KeyD', keyCode: 68 }, KEY_S = { key: 's', code: 'KeyS', keyCode: 83 };
const OUTDOORS = /^-?\d+,-?\d+$/;
const st = async (c, k) => String(await c.eval(`String(window.omw.state.${k}||'')`));
const first = (e) => String(e?.message ?? e).split(NL)[0].slice(0, 240);
const safe = async (fn, fallback) => { try { return await fn(); } catch (e) { return fallback === undefined ? `(${first(e)})` : fallback; } };
const gone = (c, mode, ms) => c.waitFor(`String(window.omw.state.uiMode||"none") !== ${JSON.stringify(mode)}`, ms, `${mode} closed`).then(() => true, () => false);
const inCell = (name) => `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(name.toLowerCase())}`;
const flat = (p, q) => Math.hypot(p.x - q[0], p.y - q[1]);
const focusCanvas = (c) => c.eval(`document.getElementById('canvas').focus()`);

// ---------------------------------------------------------------- findings and per-player state
const FINDINGS = [];
const SEAMS = [];
function finding(ctx, s, step, what, evidence = '') {
  FINDINGS.push({ player: s ? `${s.w.label} (${s.w.name})` : 'server', step, what, evidence });
  ctx.log(`  FINDING [${s ? s.w.label : 'server'} @ ${step}]: ${what}${evidence ? `${NL}    ${String(evidence).split(NL).join(`${NL}    `)}` : ''}`);
}
class Abort extends Error {}
class DriveTimeout extends Error {}
const newState = (c, w, idx) => ({ c, w, idx, step: 'boot', stepAt: Date.now(), stepLog: [], hist: [], boxes: [], done: new Map(), seen: [],
  typed: false, takeTry: 0, takeAll: 0, classTry: 0, sameBox: 0, busyAt: Date.now(), abort: false, stopped: false, finished: false,
  errs: 0, jsErrs: 0, privacyFlagged: false, lock: Promise.resolve(), made: null, gold0: null, audioSaid: '', takeHook: undefined, lscript: undefined, waiters: [] });
/** count: answers through one mirror per client: another player's snapshot of this client must
 *  not interleave with this player's own count (one at a time per client). */
function cnt(s, id) {
  const r = s.lock.then(() => countOf(s.c, id));
  s.lock = r.catch(() => {});
  return r;
}
const gold = (s) => cnt(s, 'gold_001');
function note(ctx, s, text) { s.hist.push(`[${s.step}] ${text}`); ctx.log(`  ${s.c.name}: ${text}`); }
const sawBox = (s, re) => s.boxes.some((t) => re.test(t));
const live = (s) => { if (s.abort) throw new Abort(`${s.c.name}: the step's budget ran out`); };
const stepIdx = (s) => (s.finished ? STEPS.length : STEP_INDEX[s.step] ?? -1);
/** Resolves when `s` has entered `step` (or stopped or finished). */
function reached(s, step) {
  return new Promise((resolve) => {
    if (s.stopped || stepIdx(s) >= STEP_INDEX[step]) return resolve(true);
    s.waiters.push({ step, resolve });
  });
}
function wake(s) {
  s.waiters = s.waiters.filter((x) => { if (s.stopped || stepIdx(s) >= STEP_INDEX[x.step]) { x.resolve(true); return false; } return true; });
}

const audioOf = async (c) => JSON.parse(String(await c.eval('JSON.stringify((window.__omwAudioCtxs||[]).map(function(x){return x.state;}))')));
/** What the page does on a player's first click or key: resume audio (s590; Jiub's line waits on SayDone). */
async function resumeAudio(ctx, s) {
  await safe(() => s.c.evalGesture(`(function(){ if (typeof window.__omwResumeAudio === 'function') window.__omwResumeAudio(); return 'asked'; })()`));
  const now = JSON.stringify(await safe(() => audioOf(s.c)));
  if (now !== s.audioSaid) { s.audioSaid = now; note(ctx, s, `audio: ${now}`); }
}
const screenOf = (c) => bot(c, 'msgbox', { allowFail: true, timeoutMs: 120_000, what: 'the box and the window on screen' });
let nonceSeq = 0;
async function lscript(c, rec) {
  const nonce = `t${++nonceSeq}`;
  await c.cmd(`lscript:${rec}:${nonce}`);
  await c.waitFor(`(function(){try{return JSON.parse(window.omw.state.localScript||"{}").nonce===${JSON.stringify(nonce)};}catch(e){return false;}})()`, 10_000, `lscript: ${rec}`);
  return JSON.parse(await c.eval('window.omw.state.localScript'));
}
/** Where this player's tutorial stands: what a FINDING carries. */
async function report(ctx, s) {
  const c = s.c;
  const out = [`cell="${await safe(() => cellOf(c))}" uiMode=${await safe(() => uiModeOf(c))} chargenDone=${await safe(() => st(c, 'chargenDone'))} pose=${JSON.stringify(await safe(() => poseOf(c)))} audio=${JSON.stringify(await safe(() => audioOf(c)))}`];
  const scr = await safe(() => screenOf(c), null);
  out.push(`box on screen: ${scr?.msgbox ? `${JSON.stringify(scr.msgboxText)} ${JSON.stringify(scr.msgboxButtons)}` : 'none'}`);
  if (s.lscript !== false) {
    for (const rec of [REC.jiub, REC.escort, REC.dockGuard, REC.socucius, REC.papers, REC.doorGuard, REC.captain, REC.exitDoor]) {
      const r = await safe(() => lscript(c, rec), null);
      if (r === null) { s.lscript = false; break; }
      if (r.present) out.push(`script "${rec}" enabled=${r.enabled} ${r.d} u away ${r.scripted ? JSON.stringify(r.vars) : ''}`);
    }
  }
  out.push(`boxes: ${JSON.stringify(s.boxes.slice(-8).map((t) => t.slice(0, 60)))}`);
  out.push(`history: ${s.hist.slice(-20).join(' | ')}`);
  return out.join(NL);
}

// ---------------------------------------------------------------- what is on screen (s590's driver)
async function answerBox(ctx, s, scr) {
  const c = s.c, text = String(scr.msgboxText ?? '');
  s.sameBox = s.boxes.length > 0 && s.boxes[s.boxes.length - 1] === text ? s.sameBox + 1 : 0;
  if (s.sameBox >= 5) throw new Error(`${c.name}: the box ${JSON.stringify(text)} is still up after ${s.sameBox} presses of its first button`);
  s.boxes.push(text);
  note(ctx, s, `box ${JSON.stringify(text.slice(0, 80))} -> button 0`);
  const r = await bot(c, 'msgbox:0', { allowFail: true, timeoutMs: 120_000, what: "the box's first button" });
  if (!r.ok) { await focusCanvas(c); await c.key(ENTER); }
}
const inWindow = (c, winW, winH, x, y) => c.eval(`(function(){ var cv = document.getElementById('canvas'),
  r = cv.getBoundingClientRect(), sx = r.width / cv.width, sy = r.height / cv.height;
  var L = Math.floor((cv.width - ${Number(winW)}) / 2), T = Math.floor((cv.height - ${Number(winH)}) / 2);
  return { x: r.left + (L + ${Number(x)}) * sx, y: r.top + (T + ${Number(y)}) * sy }; })()`);
const clickIn = async (c, winW, winH, x, y) => { const q = await inWindow(c, winW, winH, x, y); await c.clickAt(q.x, q.y); };
/** A point `dy` GUI pixels from the screen centre (the InfoBoxDialogs are centred). */
const fromCentre = (c, dx, dy) => c.eval(`(function(){ var cv = document.getElementById('canvas'), r = cv.getBoundingClientRect();
  return { x: r.left + r.width / 2 + ${Number(dx)} * r.width / cv.width, y: r.top + r.height / 2 + ${Number(dy)} * r.height / cv.height }; })()`);
// The scroll window sits in MyGUI's JournalBooks layer, 600x520 scaled to fit and centred (s590 inBook).
const inBook = (c, winW, winH, x, y) => c.eval(`(function(){ var cv = document.getElementById('canvas'),
  r = cv.getBoundingClientRect(), sx = r.width / cv.width, sy = r.height / cv.height, k = Math.min(cv.width / 600, cv.height / 520);
  var lx = Math.floor((600 - ${Number(winW)}) / 2) + ${Number(x)}, ly = Math.floor((520 - ${Number(winH)}) / 2) + ${Number(y)};
  return { x: r.left + ((lx - 300) * k + cv.width / 2) * sx, y: r.top + ((ly - 260) * k + cv.height / 2) * sy }; })()`);
// The container window (settings-default.cfg [Windows] container x 0.49 y 0.54 w 0.39 h 0.38): its
// button row is right-aligned at the bottom, Close rightmost, Take All left of it. Points left of
// Close, from the right inward, on the row's middle.
const takeAllPoints = (c) => c.eval(`(function(){ var cv = document.getElementById('canvas'), r = cv.getBoundingClientRect(),
  sx = r.width / cv.width, sy = r.height / cv.height, W = cv.width, H = cv.height;
  var right = 0.49 * W + 0.39 * W, bottom = 0.54 * H + 0.38 * H, out = [];
  [36, 44].forEach(function(dy){ [100, 115, 130, 145, 160, 175].forEach(function(dx){ out.push({ x: r.left + (right - dx) * sx, y: r.top + (bottom - dy) * sy, dx: dx, dy: dy }); }); });
  return out; })()`);

async function rowAndOk(ctx, s, mode, win, row, okFixed, backTo) {
  const c = s.c;
  if (row) await clickIn(c, win.w, win.h, row.x, row.y);
  const tries = [okFixed, { x: win.w - 14, y: win.h - 12 }, { x: win.w - 22, y: win.h - 18 }, { x: win.w - 30, y: win.h - 12 }].filter(Boolean);
  for (const p of tries) {
    await clickIn(c, win.w, win.h, p.x, p.y);
    if (await gone(c, mode, 20_000)) {
      const now = await uiModeOf(c);
      note(ctx, s, `${mode}: ${row ? `row ${row.x},${row.y}, ` : ''}OK at ${p.x},${p.y} -> ${now}`);
      if (now === backTo) throw new Error(`${c.name}: the click at ${p.x},${p.y} of ${mode} pressed BACK (it closed into ${backTo})`);
      return;
    }
  }
  throw new Error(`${c.name}: no click on ${mode}'s OK button closed it (tried ${JSON.stringify(tries)})`);
}

const WINDOWS = {
  ChargenName: async (ctx, s) => {
    const c = s.c;
    await focusCanvas(c);
    if (!s.typed) {
      for (const ch of s.w.name) await c.key({ key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch });
      s.typed = true;
    }
    await c.key(ENTER);
    if (!(await gone(c, 'ChargenName', 30_000))) await clickIn(c, 320, 97, 285, 71);
    if (!(await gone(c, 'ChargenName', 30_000))) throw new Error(`${c.name}: the name window did not close on Enter or its OK button`);
    note(ctx, s, `ChargenName: "${s.w.name}" -> ${await uiModeOf(c)}`);
  },
  ChargenRace: (ctx, s) => rowAndOk(ctx, s, 'ChargenRace', { w: 640, h: 433 }, { x: 344, y: 49 + s.w.rowDy }, { x: 616, y: 411 }, 'ChargenName'),
  // The three-way choice (an InfoBoxDialog, four stacked buttons centred: answer the questions,
  // pick from the list, create, back). s590 found "pick" about 11 px above the centre; "questions"
  // is the button above it.
  ChargenClass: async (ctx, s) => {
    const c = s.c;
    const offsets = s.w.way === 'questions' ? [-41, -45, -37, -49, -33, -53] : [-11, -15, -7, -19, -3];
    if (s.classTry >= offsets.length) throw new Error(`${c.name}: no click at ${JSON.stringify(offsets)} px from the centre pressed a button of the class choice`);
    const dy = offsets[s.classTry++];
    const q = await fromCentre(c, 0, dy);
    await c.clickAt(q.x, q.y);
    const closed = await gone(c, 'ChargenClass', 15_000);
    const now = await uiModeOf(c);
    note(ctx, s, `ChargenClass (${s.w.way}): click ${dy} px from the centre -> ${closed ? now : 'still up'}`);
    if (now === 'ChargenClassCreate') throw new Error(`${c.name}: the click ${dy} px from the centre pressed "create a custom class"`);
  },
  ChargenClassPick: (ctx, s) => rowAndOk(ctx, s, 'ChargenClassPick', { w: 491, h: 316 }, { x: 100, y: 17 + s.w.rowDy }, { x: 477, y: 304 }, 'ChargenClass'),
  // Socucius's ten questions, then the result (Back, OK). Keyboard navigation (keyboardnavigation.cpp):
  // Tab focuses the modal's first button (the first answer, or Back on the result), ArrowRight
  // moves only sideways (Back -> OK; nothing between stacked answers), Enter presses the focused
  // one. A click sweep below the centre is the fallback (any answer will do; the result's OK).
  ChargenClassGenerate: async (ctx, s) => {
    const c = s.c;
    let rounds = 0;
    for (; rounds < 13 && (await uiModeOf(c)) === 'ChargenClassGenerate'; rounds++) {
      await focusCanvas(c);
      await c.key(TAB); await c.key(RIGHT); await c.key(ENTER);
      s.answers = (s.answers ?? 0) + 1;
      await gone(c, 'ChargenClassGenerate', 2_500);
    }
    if ((await uiModeOf(c)) === 'ChargenClassGenerate') {
      note(ctx, s, `ChargenClassGenerate: still up after ${rounds} Tab/Right/Enter rounds; clicking below the centre`);
      for (const dy of [40, 60, 80, 100, 120]) for (const dx of [0, 40]) {
        if ((await uiModeOf(c)) !== 'ChargenClassGenerate') break;
        const q = await fromCentre(c, dx, dy);
        await c.clickAt(q.x, q.y);
        await ctx.sleep(1_200);
      }
    }
    note(ctx, s, `ChargenClassGenerate: ${s.answers} keyboard answers -> ${await uiModeOf(c)}`);
  },
  ChargenBirth: (ctx, s) => rowAndOk(ctx, s, 'ChargenBirth', { w: 527, h: 378 }, { x: 120, y: 17 + s.w.rowDy }, { x: 513, y: 366 }, 'ChargenClass'),
  ChargenClassReview: (ctx, s) => rowAndOk(ctx, s, 'ChargenClassReview', { w: 541, h: 428 }, null, { x: 519, y: 404 }, 'ChargenBirth'),
  // The papers open to read: Take (bot:take presses its own click event; else a click through the
  // scaled layer, s590).
  Scroll: async (ctx, s) => {
    const c = s.c;
    if (s.takeHook !== false) {
      const r = await bot(c, 'take', { allowFail: true, timeoutMs: 120_000, what: "the scroll's Take" });
      if (r.ok && (await gone(c, 'Scroll', 20_000))) { note(ctx, s, 'Scroll: Take'); return; }
      if (/^(bad-command|bad-op|no-binding)/.test(String(r.result))) s.takeHook = false;
      if ((await uiModeOf(c)) !== 'Scroll') return;
    }
    const pts = [{ x: 44, y: 30 }, { x: 30, y: 24 }, { x: 60, y: 36 }];
    if (s.takeTry >= pts.length) throw new Error(`${c.name}: no click on the scroll's Take closed it`);
    const p = pts[s.takeTry++];
    const q = await inBook(c, 512, 372, p.x, p.y);
    await c.clickAt(q.x, q.y);
    if (await gone(c, 'Scroll', 20_000)) note(ctx, s, `Scroll: Take by a click at ${p.x},${p.y}`);
  },
  // The barrel open: its Take All, clicked. A click that closed it without the ring was Close: the
  // next opening tries further left. With no point left: the loot: hook, a SEAM (the ring is the
  // one optional item of the brief; the captain's door still asks for it).
  Container: async (ctx, s) => {
    const c = s.c;
    const pts = await takeAllPoints(c);
    while (s.takeAll < pts.length) {
      const q = pts[s.takeAll];
      await c.clickAt(q.x, q.y);
      await ctx.sleep(1_500);
      if ((await cnt(s, RING)) >= 1) {
        note(ctx, s, `Container: Take All at ${q.dx},${q.dy} from the window's bottom-right -> the ring`);
        if ((await uiModeOf(c)) === 'Container') { await focusCanvas(c); await c.key(ESC); await gone(c, 'Container', 10_000); }
        return;
      }
      s.takeAll++;
      if ((await uiModeOf(c)) !== 'Container') { note(ctx, s, `Container: the click at ${q.dx},${q.dy} closed it without the ring (Close)`); return; }
    }
    SEAMS.push(`${s.w.label}: the barrel's Take All was not found by click; the ring by loot:`);
    note(ctx, s, 'SEAM: no click took the ring; loot: hook');
    await c.cmd(`loot:${REC.barrel}:${RING}`);
    await c.waitFor('String(window.omw.state.lootTest||"").indexOf("moved:") === 0', 30_000, 'loot: answered').catch(() => {});
    if ((await uiModeOf(c)) === 'Container') { await focusCanvas(c); await c.key(ESC); await gone(c, 'Container', 10_000); }
  },
  MainMenu: async (ctx, s) => {
    await s.c.cmd('svc:close:MainMenu').catch(() => {});
    if (!(await gone(s.c, 'MainMenu', 5_000))) { await focusCanvas(s.c); await s.c.key(ESC); await gone(s.c, 'MainMenu', 5_000); }
    note(ctx, s, 'MainMenu was up: closed');
  },
  Interface: async (ctx, s) => {
    await s.c.dismissTour(3_000).catch(() => {});
    if ((await uiModeOf(s.c)) === 'Interface') { await focusCanvas(s.c); await s.c.key(ESC); await gone(s.c, 'Interface', 5_000); }
  },
};
const CAPS = { ChargenClassGenerate: 20 };

/** Answer what the game puts on screen until `goal()` holds with nothing on screen (s590). */
async function drive(ctx, s, goal, what, { budgetMs = 240_000, nudge = null, nudgeEveryMs = 8_000 } = {}) {
  const c = s.c, until = Date.now() + budgetMs;
  let lastNudge = 0, strange = 0;
  for (;;) {
    live(s);
    if (Date.now() > until + 180_000) break;
    const scr = await screenOf(c);
    if (scr.msgbox) { s.busyAt = Date.now(); await answerBox(ctx, s, scr); s.busyAt = Date.now(); continue; }
    let mode = typeof scr.mode === 'string' && scr.mode !== '' ? scr.mode : await uiModeOf(c);
    if (mode === 'MessageBox') mode = 'none';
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
    await c.waitFor(`String(window.omw.state.uiMode||"none") === ${JSON.stringify(mode)}`, 5_000, 'the mirror shows it').catch(() => {});
    if (/^Chargen/.test(mode)) s.seen.push({ mode, step: s.step });
    if (WINDOWS[mode]) {
      s.done.set(mode, (s.done.get(mode) ?? 0) + 1);
      if (s.done.get(mode) > (CAPS[mode] ?? 8)) throw new Error(`${c.name}: the ${mode} window came up ${s.done.get(mode)} times while waiting for ${what}`);
      await WINDOWS[mode](ctx, s);
    } else {
      if (++strange > 4) throw new Error(`${c.name}: an unexpected window stays up while waiting for ${what}: ${mode}`);
      note(ctx, s, `unexpected window ${mode}: closing it`);
      await c.cmd(`svc:close:${mode}`).catch(() => {});
      if (!(await gone(c, mode, 5_000))) { await focusCanvas(c); await c.key(ESC); await gone(c, mode, 5_000); }
    }
    s.busyAt = Date.now();
  }
  throw new DriveTimeout(`${c.name}: timeout (${budgetMs} ms) waiting for ${what}`);
}
/** Nothing on screen (every box and window answered). */
const calm = (ctx, s, what) => drive(ctx, s, async () => true, `nothing on screen (${what})`, { budgetMs: 120_000 });
/** Boxes a step is known to raise: answered when they come, noted when they do not. */
async function expectBoxes(ctx, s, res, what, budgetMs = 60_000) {
  try { await drive(ctx, s, async () => res.every((re) => sawBox(s, re)), what, { budgetMs }); } catch (e) {
    if (!(e instanceof DriveTimeout)) throw e;
    note(ctx, s, `(${what}: not seen within ${budgetMs} ms)`);
  }
}
/** A creation window the game must open by itself. If it does not, the ui: hook opens it so the
 *  run can go on, and that is a FINDING. */
async function ownWindow(ctx, s, mode, what, opts) {
  try { await drive(ctx, s, async () => (s.done.get(mode) ?? 0) > 0, what, opts); } catch (e) {
    if (!(e instanceof DriveTimeout)) throw e;
    finding(ctx, s, s.step, `${what} never came by itself (opened by the ui:${mode} hook so the run goes on)`, await report(ctx, s));
    await s.c.cmd(`ui:${mode}`);
    await drive(ctx, s, async () => (s.done.get(mode) ?? 0) > 0, `${what} (by the hook)`, { budgetMs: 120_000 });
  }
}

// ---------------------------------------------------------------- walking and using, by the keys
/** Walk to `to` with W held, facing it each stride (face: turns the view the way the mouse does).
 *  Between strides every box and window is answered. A walk that stops getting closer is helped
 *  by a step back and a sidestep, each one longer and on the other side of the line than the last
 *  (OT3-1437: three short sidesteps that alternated A, D, A cancelled each other out, so a player
 *  who met the escort standing at his post on the middle deck, (185,174) by CharGenWalkNPC's
 *  AITravel, or another new player at Socucius's counter, never got round them); one that still
 *  stalls is a FINDING and the player is put at the point (snapto:) so the run reports the rest.
 *  `done()`, when given, ends the walk as arrived: the game's own sign that the player is there
 *  (Socucius's script takes the controls away within 100 u, so the walk can never get closer). */
async function walkLeg(ctx, s, to, reach, what, { done } = {}) {
  const c = s.c;
  let best = Infinity, still = 0, unstick = 0;
  for (;;) {
    live(s);
    if ((await uiModeOf(c)) !== 'none') await calm(ctx, s, what);
    const me = await poseOf(c);
    if (!me) { await ctx.sleep(500); continue; }
    const d = flat(me, to);
    if (d <= reach) return;
    if (done && (await safe(done, false))) { note(ctx, s, `walk to ${what}: arrived by the game's own sign, ${Math.round(d)} u away`); return; }
    if (d < best - 12) { best = d; still = 0; } else if (++still >= 5) {
      if (unstick < 3) {
        unstick++; still = 0;
        note(ctx, s, `walk to ${what}: stalled ${Math.round(d)} u away; a step back and a sidestep`);
        await c.keyHold(KEY_S, 400); await c.keyHold(unstick % 2 ? KEY_A : KEY_D, 800 * unstick);
        continue;
      }
      finding(ctx, s, s.step, `the walk to ${what} stalled ${Math.round(d)} u short (pose ${JSON.stringify(me)}, target ${JSON.stringify(to)}); put there by snapto: so the run goes on`,
        `walkReport=${await safe(() => st(c, 'walkReport'))}${NL}${await report(ctx, s)}`);
      await c.cmd(`snapto:${to[0]},${to[1]},${to[2] + 24}`);
      await c.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${to[0]}),p.y-(${to[1]}))<${reach + 40};})()`, 30_000, 'the snap landed').catch(() => {});
      return;
    }
    await c.eval(`window.omw.send('face:${Math.round(to[0])},${Math.round(to[1])},${Math.round(me.z + 100)}'); 1`);
    const near = async () => { const p = await poseOf(c).catch(() => null); return !!p && flat(p, to) <= reach; };
    await c.keyHold(W, Math.min(2_500, Math.max(400, d * 6)), { until: near });
  }
}
async function walkRoute(ctx, s, route, what, { from = 0 } = {}) {
  const pts = ROUTES[route].pts;
  for (let i = from; i < pts.length; i++) await walkLeg(ctx, s, pts[i], i === pts.length - 1 ? 64 : 56, `${what} (${route} point ${i})`);
}
/** Use an object as a player does: nothing on screen, face it, press Activate (Space). Twice;
 *  then the engine's own activation (the activate: hook: activateBy, the same script route),
 *  logged. `effect()` says it took (a cell change, a window, a box, an item). */
async function use(ctx, s, rec, at, effect, what) {
  const c = s.c;
  for (let i = 0; i < 5; i++) {
    live(s);
    await calm(ctx, s, what);
    if (await effect()) return;
    if (i < 2) {
      await c.eval(`window.omw.send('face:${at[0]},${at[1]},${at[2]}'); 1`);
      await ctx.sleep(700);
      await focusCanvas(c);
      await c.key(SPACE);
      note(ctx, s, `${what}: Activate (Space) facing "${rec}"`);
    } else {
      await c.cmd(`activate:${rec}`);
      note(ctx, s, `${what}: Space did not take; the engine's activation of "${rec}" (activate:)`);
    }
    await c.waitFor('String(window.omw.state.uiMode||"none") !== "none"', 6_000, 'something answered').catch(() => {});
    await ctx.sleep(800);
    if (await effect()) return;
  }
  throw new Error(`${c.name}: ${what}: no effect after two Activate presses and three activate: of "${rec}"`);
}

// ---------------------------------------------------------------- the checks every step ends with
function checkWindows(ctx, s, id) {
  const allowed = STEPS[STEP_INDEX[id]]?.windows ?? [];
  const bad = s.seen.filter((x) => x.step === id && !allowed.includes(x.mode));
  if (bad.length) finding(ctx, s, id, `creation window(s) ${JSON.stringify([...new Set(bad.map((x) => x.mode))])} came up at a step that opens none of them (another player's?)`, s.hist.slice(-12).join(' | '));
}
function checkErrors(ctx, s, id) {
  const lua = s.c.luaErrors(), js = s.c.jsErrors();
  if (lua.length > s.errs) finding(ctx, s, id, `${lua.length - s.errs} new Lua error(s)`, lua.slice(s.errs, s.errs + 5).join(NL));
  if (js.length > s.jsErrs) finding(ctx, s, id, `${js.length - s.jsErrs} new page error(s)`, js.slice(s.jsErrs, s.jsErrs + 5).join(NL));
  s.errs = lua.length; s.jsErrs = js.length;
}
/** No player still in the tutorial is told a holder or puppets the peer's actors (s405 assertPrivate). */
async function checkPrivacy(ctx, players) {
  for (const p of players) {
    if (p.finished || p.stopped || p.privacyFlagged) continue;
    // OT3-1437: through the exit door creation is over (chargenDone 1, Seyda Neen) and the shared
    // stream is right, though the step loop has not marked the player finished yet: on 2cdbf4ea
    // all four were flagged at 'exit' standing in -2,-9.
    if ((await safe(() => st(p.c, 'chargenDone'), '')) === '1') continue;
    const holder = (await safe(() => st(p.c, 'authorityHolder'), '')) || 'none';
    const puppets = Number(await safe(() => st(p.c, 'puppetedActors'), '0')) || 0;
    if (holder !== 'none' || puppets > 0) {
      p.privacyFlagged = true;
      finding(ctx, p, p.step, `in the tutorial but receives the shared NPC stream (authorityHolder=${holder}, puppetedActors=${puppets})`, `cell ${await safe(() => cellOf(p.c))}`);
    }
  }
}
/** Run one step for `s`, with its budget; every step ends with its checks for this player and the
 *  privacy check for all. A failure is a FINDING and stops this player. */
async function step(ctx, s, players, id, fn) {
  s.step = id; s.stepAt = Date.now(); s.stepLog.push({ id, at: s.stepAt }); s.abort = false;
  note(ctx, s, `=== ${id}`);
  wake(s);
  const budget = STEPS[STEP_INDEX[id]].ms;
  let timer;
  const over = new Promise((_, rej) => { timer = setTimeout(() => { s.abort = true; rej(new Abort(`${s.c.name}: ${id} took longer than ${budget / 1000} s`)); }, budget); });
  const run = fn();
  try {
    await Promise.race([run, over]);
  } catch (e) {
    s.abort = true;
    await run.catch(() => {});
    s.stopped = true; wake(s);
    finding(ctx, s, id, e instanceof Abort ? `stuck: ${first(e)}` : first(e), `${String(e?.stack ?? e).split(NL).slice(1, 4).join(NL)}${NL}${await report(ctx, s)}`);
    throw new Abort('stopped');
  } finally { clearTimeout(timer); }
  checkWindows(ctx, s, id);
  checkErrors(ctx, s, id);
  await checkPrivacy(ctx, players);
}

/** What another player's progress must not move: their creation, journal, pack and cell. */
const snapOf = async (p) => ({ done: await safe(() => st(p.c, 'chargenDone')), cell: await safe(() => cellOf(p.c)),
  stage: await safe(() => stageOf(p.c, QUEST), null) ?? null, pack: await safe(() => cnt(p, PACKAGE), -1), papers: await safe(() => cnt(p, REC.papers), -1),
  ring: await safe(() => cnt(p, RING), -1) });
async function othersStill(ctx, s, players, why, fn) {
  const others = players.filter((p) => p !== s && !p.finished && !p.stopped);
  const before = new Map();
  for (const p of others) before.set(p, await snapOf(p));
  await fn();
  for (const p of others) {
    if (p.finished || p.stopped) continue;
    const b = before.get(p), a = await snapOf(p);
    if (a.done === '1' && b.done !== '1' && !p.finished) finding(ctx, p, p.step, `${why} ended this player's creation`, JSON.stringify({ before: b, after: a }));
    // Only what cannot have moved by this player's own step meanwhile: the pack's package and
    // the journal go up only at the captain, which this player was not at (checked by step).
    if (p.step !== 'sellus' && p.step !== 'exit' && (a.stage !== b.stage || a.pack !== b.pack)) {
      finding(ctx, p, p.step, `${why} moved this player's journal or package`, JSON.stringify({ before: b, after: a }));
    }
  }
}

// ---------------------------------------------------------------- the tutorial, one player
async function background(ctx, s, ms) {
  const c = s.c;
  let how = '', target = null, frozen = false;
  try {
    target = await c.cdp('Target.createTarget', { url: 'about:blank' });
    await ctx.sleep(1_500);
    const vis = String(await c.eval('document.visibilityState'));
    how = `another tab in front, this page ${vis}`;
    if (vis !== 'hidden') { await c.cdp('Page.setWebLifecycleState', { state: 'frozen' }); frozen = true; how += '; not hidden, so frozen'; }
  } catch (e) {
    how = `no second tab (${first(e)})`;
    try { await c.cdp('Page.setWebLifecycleState', { state: 'frozen' }); frozen = true; how += '; frozen'; } catch (e2) { how += `; not frozen either (${first(e2)})`; }
  }
  note(ctx, s, `BACKGROUND for ${ms / 1000} s: ${how}`);
  if (!frozen && !target) finding(ctx, s, s.step, 'the background-tab check could not hide or freeze the page (the harness, not the game)', how);
  await ctx.sleep(ms);
  if (frozen) await c.cdp('Page.setWebLifecycleState', { state: 'active' }).catch(() => {});
  if (target) await c.cdp('Target.closeTarget', { targetId: target.targetId }).catch(() => {});
  await c.cdp('Page.bringToFront').catch(() => {});
  await ctx.sleep(1_000);
  await resumeAudio(ctx, s); // a returning player clicks into the page
  note(ctx, s, `back in front: ${await safe(() => c.eval('document.visibilityState'))}, cell ${await safe(() => cellOf(c))}`);
}

async function tutorial(ctx, s, players, hooks) {
  const c = s.c, w = s.w;
  const outdoors = async () => OUTDOORS.test(await cellOf(c));
  const inOffice = async () => !!(await c.eval(inCell(OFFICE)));
  try {
    // SHIP. Jiub: 1 s, his line, EnableNameMenu (audio resumed by the player's first gesture).
    await step(ctx, s, players, 'ship', async () => {
      if (!(await c.eval(inCell(SHIP)))) throw new Error(`a new game starts in "${await cellOf(c)}", not the prison ship`);
      await focusCanvas(c);
      await resumeAudio(ctx, s);
      await ownWindow(ctx, s, 'ChargenName', "Jiub's name window", { budgetMs: 300_000, nudgeEveryMs: 10_000, nudge: () => resumeAudio(ctx, s) });
      // The escort: 8 s, the walk to the bunk, his line, the movement box; then the controls.
      await drive(ctx, s, async () => sawBox(s, /move forward and back|move side to side|thumbstick/i), "the escort's movement box (CharGenWalkNPC state 30)",
        { budgetMs: 360_000, nudgeEveryMs: 15_000, nudge: () => resumeAudio(ctx, s) });
      const g = await probeOf(c, REC.escort), me = await poseOf(c);
      note(ctx, s, `the escort stands ${g && me ? Math.round(Math.hypot(g.x - me.x, g.y - me.y)) : '?'} u away at his box`);
      await walkRoute(ctx, s, 'ship', 'the hatch');
      // The hatch's ladder stops a player about 77 u east of UNDER_HATCH (every player, every run on
      // 2cdbf4ea); the hatch is within reach of Activate from there.
      await walkLeg(ctx, s, UNDER_HATCH, 90, 'under the hatch');
      await use(ctx, s, REC.hatch, AT.hatch, outdoors, 'the hatch');
      if ((await cellOf(c)) !== SEYDA) throw new Error(`the hatch led to "${await cellOf(c)}", not ${SEYDA}`);
    });
    // DOCK. Down the gangway to the guard; his race window within 108 u.
    await step(ctx, s, players, 'dock', async () => {
      s.dockOthers = players.filter((p) => p !== s && stepIdx(p) >= STEP_INDEX.socucius).map((p) => `${p.w.label}@${p.finished ? 'done' : p.step}`);
      note(ctx, s, `on the dock; already in the office: ${JSON.stringify(s.dockOthers)}`);
      if (hooks.backgroundOnDock) await background(ctx, s, 20_000);
      await walkRoute(ctx, s, 'dock', 'the dock guard');
      const guard = await probeOf(c, REC.dockGuard);
      if (!guard) finding(ctx, s, 'dock', "the dock guard is not in this player's world at the dock (another player's Socucius disabled him?)", `already in the office: ${JSON.stringify(s.dockOthers)}`);
      await ownWindow(ctx, s, 'ChargenRace', "the dock guard's race window", {
        budgetMs: 360_000, nudgeEveryMs: 10_000,
        nudge: async () => { const g = await probeOf(c, REC.dockGuard); if (g) await walkLeg(ctx, s, [g.x, g.y, g.z], 90, 'the dock guard'); },
      });
    });
    // OFFICE DOOR.
    await step(ctx, s, players, 'office-door', async () => {
      await calm(ctx, s, 'after the race');
      await walkRoute(ctx, s, 'toCustoms', 'the customs door');
      await walkLeg(ctx, s, AT.customs, 110, 'the customs door');
      await use(ctx, s, REC.customs, AT.customs, inOffice, 'the customs door');
    });
    // SOCUCIUS: class (the choice, then the list or the questions), birthsign, review, his boxes.
    // CharGenClassNPC: GetDistance, Player < 100 -> his line, DisablePlayerControls, state 10. The
    // controls are gone from there on, so the walk ends when his state leaves 0 (OT3-1437).
    const socuciusStarted = async () => Number((await lscript(c, REC.socucius))?.vars?.state ?? 0) !== 0;
    await step(ctx, s, players, 'socucius', async () => {
      await walkRoute(ctx, s, 'toSocucius', 'Socucius');
      await walkLeg(ctx, s, AT.socucius, 85, 'Socucius', { done: socuciusStarted });
      await drive(ctx, s, async () => sawBox(s, /papers/i), "Socucius's \"Read your papers\" box (class, birthsign, review)", {
        budgetMs: 720_000, nudgeEveryMs: 15_000, nudge: () => walkLeg(ctx, s, AT.socucius, 85, 'Socucius', { done: socuciusStarted }),
      });
      const missing = ['ChargenClass', 'ChargenBirth', 'ChargenClassReview'].filter((m) => !s.done.get(m));
      if (missing.length) finding(ctx, s, 'socucius', `Socucius reached the papers but ${JSON.stringify(missing)} never came up`, s.hist.slice(-15).join(' | '));
      const way = s.done.get('ChargenClassGenerate') ? 'questions' : s.done.get('ChargenClassPick') ? 'pick' : 'none';
      if (way !== w.way) finding(ctx, s, 'socucius', `the class was to be made by ${w.way}, it was made by ${way} (the class choice's button offsets?)`, s.hist.slice(-10).join(' | '));
      s.made = await whoami(c);
      note(ctx, s, `made: ${JSON.stringify(s.made)}`);
      if (s.made.name !== w.name) finding(ctx, s, 'socucius', `typed "${w.name}", is called "${s.made.name}"`);
      if (!(s.made.race && s.made.class && s.made.sign)) finding(ctx, s, 'socucius', `race, class and sign are not all set: ${JSON.stringify(s.made)}`);
    });
    // PAPERS: first the hall door, which must still be locked for this player; then the papers.
    await step(ctx, s, players, 'papers', async () => {
      await walkRoute(ctx, s, 'toDoorGuard', 'the hall door, before the papers');
      await ctx.sleep(1_500); // the nearest-door mirror (every 0.5 s)
      const locked = await st(c, 'doorLocked');
      note(ctx, s, `beside the hall door without the papers: doorLocked=${locked} doorOpen=${await st(c, 'doorOpen')}`);
      if (locked === 'false') finding(ctx, s, 'papers', 'the hall door is already unlocked for a player WITHOUT the papers (another player\'s door guard reached this world?)', `others: ${players.filter((p) => p !== s).map((p) => `${p.w.label}@${p.step}`).join(', ')}`);
      await walkLeg(ctx, s, ROUTES.toDoorGuard.pts[0], 56, 'back to the desk');
      await use(ctx, s, REC.papers, AT.papers, async () => (await cnt(s, REC.papers)) >= 1, 'the release papers');
      await expectBoxes(ctx, s, [/Inventory Menu/i, /Like all menus/i], "the papers' two inventory boxes");
    });
    // HALL: the door guard sees the papers and unlocks the hall door; through it, the stuff room, out.
    await step(ctx, s, players, 'hall', async () => {
      await walkRoute(ctx, s, 'toDoorGuard', 'the door guard');
      const ok = await c.waitFor('window.omw.state.doorLocked === "false"', 120_000, 'the hall door unlocked').then(() => true, () => false);
      if (!ok) finding(ctx, s, 'hall', 'the door guard did not unlock the hall door for a player carrying the papers', await report(ctx, s));
      await use(ctx, s, REC.hall, AT.hall, async () => (await st(c, 'doorOpen')) === 'true', 'the hall door');
      await walkRoute(ctx, s, 'hallToDoorExit', 'the courtyard door', { from: 1 });
      await walkLeg(ctx, s, AT.doorExit, 110, 'the courtyard door');
      await use(ctx, s, REC.doorExit, AT.doorExit, outdoors, 'the courtyard door');
    });
    // RING: this player's own ring from the barrel.
    await step(ctx, s, players, 'ring', async () => {
      await walkRoute(ctx, s, 'toBarrel', 'the barrel');
      await walkLeg(ctx, s, AT.barrel, 110, 'the barrel');
      await use(ctx, s, REC.barrel, AT.barrel, async () => (await cnt(s, RING)) >= 1, "Fargoth's ring from the barrel");
      const n = await cnt(s, RING);
      if (n !== 1) finding(ctx, s, 'ring', `holds ${n} x ${RING} after the barrel, not 1`);
      hooks.ringTaken(s);
    });
    // CAPTAIN'S DOOR (refuses without the ring).
    await step(ctx, s, players, 'captain-door', async () => {
      await calm(ctx, s, "the ring's magic-menu boxes");
      await walkRoute(ctx, s, 'toCaptainDoor', "the captain's door", { from: 1 });
      await walkLeg(ctx, s, AT.captainDoor, 110, "the captain's door");
      await use(ctx, s, REC.captainDoor, AT.captainDoor, inOffice, "the captain's door");
    });
    // SELLUS: the exit door first (refuses without the package), then the captain.
    await step(ctx, s, players, 'sellus', async () => {
      await walkRoute(ctx, s, 'toExitDoor', 'the exit door', { from: 1 });
      await walkLeg(ctx, s, AT.exitDoor, 110, 'the exit door');
      await use(ctx, s, REC.exitDoor, AT.exitDoor, async () => sawBox(s, /Sellus Gravius/i) || !(await inOffice()), 'the exit door without the package');
      if (!(await inOffice())) finding(ctx, s, 'sellus', `the exit door let this player out WITHOUT the package (now in "${await cellOf(c)}")`);
      if ((await st(c, 'chargenDone')) === '1') finding(ctx, s, 'sellus', 'the refused exit door ended creation');
      await walkLeg(ctx, s, ROUTES.toExitDoor.pts[1], 56, 'back to the captain');
      await walkLeg(ctx, s, AT.captain, 120, 'Sellus Gravius');
      await expectBoxes(ctx, s, [/talk to the Captain/i], 'the captain\'s "press Activate to talk" box', 30_000);
      s.gold0 = await gold(s);
      const hello = await talkTo(ctx, c, REC.captain, { side: w.side });
      const lock = JSON.parse(await c.eval('window.omw.state.dialogueLock||"null"'));
      if (talkPartner(lock, REC.captain) !== 'npc') finding(ctx, s, 'sellus', `the conversation is not with the captain (dialogueLock ${JSON.stringify(lock)})`);
      note(ctx, s, `captain: greeting INFO ${hello.info}, offered ${JSON.stringify(hello.topics)}`);
      if (!hello.adopted && String(hello.info) !== INFO.papersGreeting) finding(ctx, s, 'sellus', `the captain greeted with INFO ${hello.info}, not his papers greeting ${INFO.papersGreeting}`, `topics ${JSON.stringify(hello.topics)}`);
      if (!hello.topics.includes('morrowind')) finding(ctx, s, 'sellus', 'the captain did not greet the papers carrier with the papers greeting ("Morrowind" not offered)', `INFO ${hello.info}; topics ${JSON.stringify(hello.topics)}`);
      if ((await cnt(s, REC.papers)) !== 0) finding(ctx, s, 'sellus', 'the papers greeting did not take the papers');
      const told = await pickTopic(c, 'morrowind');
      if (!told.topics.includes('duties')) finding(ctx, s, 'sellus', `"Morrowind" did not teach "duties" (INFO ${told.info})`);
      const r = await pickTopic(c, 'duties');
      if (String(r.info) !== INFO.duties) finding(ctx, s, 'sellus', `"duties" was answered by INFO ${r.info}, not ${INFO.duties}`, JSON.stringify(r.responses));
      await c.waitFor(stageExpr(QUEST, 1), 60_000, `"duties" wrote ${QUEST} 1 (INFO ${r.info})`);
      await goodbye(c);
      // Not `gold`: a const of that name in this block shadowed gold() from its first line, and
      // s.gold0 = await gold(s) threw "Cannot access 'gold' before initialization" (OT3-1437).
      const [pkg, dirs, goldNow] = [await cnt(s, PACKAGE), await cnt(s, DIRECTIONS), await gold(s)];
      if (pkg !== 1 || dirs !== 1 || goldNow !== s.gold0 + 87) finding(ctx, s, 'sellus', `"duties" gave package ${pkg}, directions ${dirs}, gold ${s.gold0} -> ${goldNow} (want 1, 1, +87)`);
    });
    // EXIT: with the package the door ends creation and opens onto Seyda Neen.
    await step(ctx, s, players, 'exit', async () => {
      await othersStill(ctx, s, players, `${w.label}'s exit`, async () => {
        await walkLeg(ctx, s, AT.exitDoor, 110, 'the exit door');
        await use(ctx, s, REC.exitDoor, AT.exitDoor, outdoors, 'the exit door with the package');
        if ((await cellOf(c)) !== SEYDA) finding(ctx, s, 'exit', `the exit door led to "${await cellOf(c)}", not ${SEYDA}`);
        await c.waitFor('window.omw.state.chargenDone === "1"', 60_000, 'the exit door ended creation (CharGenState -1)');
        await expectBoxes(ctx, s, [/journal/i], 'the journal box outside');
        const until = Date.now() + 90_000;
        let filed = null;
        while (!filed && Date.now() < until) {
          filed = srvEvents(ctx, 'character.created').find((e) => String(e.account ?? '').toLowerCase().includes(w.label));
          if (!filed) await ctx.sleep(2_000);
        }
        if (!filed) finding(ctx, s, 'exit', `the server filed no character.created for ${w.label}`, srvEvents(ctx, 'character.created').map((e) => JSON.stringify(e)).join(NL));
      });
    });
    s.finished = true; wake(s);
    note(ctx, s, 'FINISHED: in Seyda Neen, creation over');
    if (hooks.afterExit) await hooks.afterExit(s);
  } catch (e) {
    if (!(e instanceof Abort)) { finding(ctx, s, s.step, `unexpected: ${first(e)}`, String(e?.stack ?? e).split(NL).slice(0, 6).join(NL)); }
    s.stopped = true; wake(s);
  }
}

/** Player 1, finished, walks back into the office by the outside door and talks to the captain
 *  while the others are still in the tutorial; then out again. */
async function revisit(ctx, s, players) {
  const c = s.c;
  const inOffice = async () => !!(await c.eval(inCell(OFFICE)));
  note(ctx, s, '=== revisit: back to the captain after creation');
  try {
    await othersStill(ctx, s, players, `${s.w.label}'s visit to the captain after creation`, async () => {
      await walkLeg(ctx, s, AT.journalDoor, 110, 'the outside door of the office');
      await use(ctx, s, REC.journalDoor, AT.journalDoor, inOffice, 'the outside door of the office');
      await walkLeg(ctx, s, AT.captain, 120, 'Sellus Gravius again');
      const hello = await talkTo(ctx, c, REC.captain, { side: s.w.side });
      note(ctx, s, `captain after creation: INFO ${hello.info}, offered ${JSON.stringify(hello.topics)}`);
      await goodbye(c);
      await walkLeg(ctx, s, ROUTES.toExitDoor.pts[1], 56, 'the exit door again');
      await walkLeg(ctx, s, AT.exitDoor, 110, 'the exit door again');
      await use(ctx, s, REC.exitDoor, AT.exitDoor, async () => OUTDOORS.test(await cellOf(c)), 'the exit door after creation');
    });
    if ((await stageOf(c, QUEST)) !== 1 || (await cnt(s, PACKAGE)) !== 1) finding(ctx, s, 'revisit', 'the visit to the captain after creation changed this player\'s own journal or package');
  } catch (e) {
    finding(ctx, s, 'revisit', `the finished player's return to the captain failed: ${first(e)}`, await report(ctx, s));
  }
  checkErrors(ctx, s, 'revisit');
}

/** A finished player idles in Seyda Neen; no creation window may come up on them. */
async function idleWatch(ctx, s, allDone) {
  while (!allDone()) {
    const m = await safe(() => uiModeOf(s.c), 'none');
    if (/^Chargen/.test(m) && !s.leaked) { s.leaked = true; finding(ctx, s, 'finished', `a creation window (${m}) came up on a player who had finished (another player's?)`); }
    await ctx.sleep(5_000);
  }
}

// ---------------------------------------------------------------- the server's side
async function storedWhen(ctx, mark, ok) {
  const until = Date.now() + 120_000;
  let d = null;
  for (;;) {
    d = await docByGlobal(ctx, MARK, mark).catch(() => null);
    if (d && ok(d)) return d;
    if (Date.now() > until) return d;
    await ctx.sleep(3_000);
  }
}
const packOf = (d, id) => (d?.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((n, i) => n + Number(i.n || 0), 0);

function serverFindings(ctx, players) {
  // object.not_owner from a tutorial player in the tutorial's cells.
  const byLabel = (from) => players.find((p) => String(from ?? '').toLowerCase().includes(p.w.label));
  const groups = new Map();
  for (const e of srvEvents(ctx, 'object.not_owner')) {
    const p = byLabel(e.from);
    if (!p || !TUTORIAL_CELLS.test(String(e.cellKey ?? ''))) continue;
    const at = Date.parse(e.ts ?? '') || 0;
    const stepAt = [...p.stepLog].reverse().find((x) => x.at <= at)?.id ?? '?';
    const k = `${p.w.label}|${stepAt}|${e.name}|${e.cellKey}`;
    const g = groups.get(k) ?? { p, step: stepAt, name: e.name, cellKey: e.cellKey, keys: new Set(), n: 0 };
    g.keys.add(e.key); g.n++;
    groups.set(k, g);
  }
  for (const g of groups.values()) finding(ctx, g.p, g.step, `${g.n} object.not_owner refusal(s) of ${g.name} in ${g.cellKey}`, `refs ${[...g.keys].slice(0, 12).join(', ')}`);
}
async function sharedStateFindings(ctx, players) {
  // The dock refs Socucius disables: not disabled for everyone, not written by a tutorial player.
  try {
    const token = await ownerToken(ctx);
    for (const [rec, num] of Object.entries(DOCK_REFS)) {
      const r = await staffCommand(ctx, token, `/refstate ${SEYDA} c:${num}:1`);
      const text = String(r.message ?? r.output ?? JSON.stringify(r));
      ctx.log(`  /refstate ${rec}: ${text.replace(/\n/g, ' | ')}`);
      if (/DISABLED for everyone/.test(text)) finding(ctx, null, 'server', `"${rec}" is DISABLED for everyone in Seyda Neen (the next new player has no ${rec})`, text);
      for (const p of players) if (new RegExp(`sent by [^\\n]*${p.w.label}`, 'i').test(text)) finding(ctx, p, 'server', `a tutorial player's write of "${rec}" reached Seyda Neen's shared state`, text);
    }
  } catch (e) { ctx.log(`  (/refstate not read: ${first(e)})`); }
  // No chargen NPC's script variable filed in Seyda Neen's shared cell (the 2026-10-26 dock bug).
  try {
    const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
    let doc = null;
    try { const r = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(SEYDA); doc = r ? JSON.parse(r.doc) : null; } finally { db.close(); }
    const vars = Object.entries(doc?.memberVars ?? {}).filter(([k]) => CHARGEN_NPCS.some((n) => k.startsWith(`c:${n}:`)));
    if (vars.length) finding(ctx, null, 'server', "a chargen NPC's script variables are filed in Seyda Neen's shared cell (world.db memberVars)", JSON.stringify(vars));
    const off = Object.entries(doc?.enabled ?? {}).filter(([k, v]) => v === false && Object.values(DOCK_REFS).some((n) => k.startsWith(`c:${n}:`)));
    if (off.length) finding(ctx, null, 'server', 'dock refs are stored disabled in Seyda Neen\'s shared cell (world.db enabled)', JSON.stringify(off));
  } catch (e) { ctx.log(`  (world.db not read: ${first(e)})`); }
}

// ---------------------------------------------------------------- the run
export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  FINDINGS.length = 0; SEAMS.length = 0;
  const players = [], runs = [];
  const charIds = new Map();
  const rings = [];
  let failedBoots = 0;
  const allDone = () => players.length + failedBoots === WHO.length && players.every((p) => p.finished || p.stopped);
  const launch = async (i) => {
    const w = WHO[i];
    const charId = 'c' + randomBytes(12).toString('hex');
    charIds.set(w.label, charId);
    const c = await ctx.launchClient(w.label, '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId });
    await c.dismissTour(15_000).catch(() => {});
    const s = newState(c, w, i);
    if ((await st(c, 'chargenDone')) === '1') finding(ctx, s, 'boot', 'a fresh slot did not start in character creation');
    const inCreation = srvEvents(ctx, 'conn.chargen_state').some((e) => e.inChargen === true && String(e.player).toLowerCase().includes(w.label));
    if (!inCreation) finding(ctx, s, 'boot', 'the server does not have this player in creation (conn.chargen_state inChargen=true)');
    players.push(s);
    ctx.log(`${w.label} (${w.name}, class by ${w.way}) boots now; the others: ${players.filter((p) => p !== s).map((p) => `${p.w.label}@${p.finished ? 'done' : p.step}`).join(', ') || 'none'}`);
    return s;
  };
  const hooksFor = (s) => ({
    backgroundOnDock: s.idx === 1,
    ringTaken: (p) => rings.push(p.w.label),
    afterExit: s.idx === 0 ? (p) => revisit(ctx, p, players) : null,
  });
  const start = (s) => { if (s) runs.push(tutorial(ctx, s, players, hooksFor(s)).then(() => (s.finished ? idleWatch(ctx, s, allDone) : null))); };
  const boot = async (i) => {
    try { return await launch(i); } catch (e) {
      failedBoots++;
      finding(ctx, null, 'boot', `${WHO[i].label} never joined: ${first(e)}`);
      return null;
    }
  };

  // 1 and 2 together; 3 when 1 reaches Socucius; 4 when 1 reaches the exit door.
  const [s1, s2] = [await boot(0), await boot(1)];
  start(s1); start(s2);
  if (s1) await reached(s1, 'socucius');
  start(await boot(2));
  if (s1) await reached(s1, 'exit');
  start(await boot(3));
  await Promise.all(runs);
  ctx.log(`all four ran: ${players.map((p) => `${p.w.label} ${p.finished ? 'finished' : `stopped at ${p.step}`}`).join(', ')}; rings taken in the order ${JSON.stringify(rings)}`);

  // The late dock: someone reached the dock with another player already in the office.
  if (!players.some((p) => (p.dockOthers ?? []).length > 0)) finding(ctx, null, 'dock', 'no player reached the dock while another was already in the office: the late-dock case was not played (the stagger)', players.map((p) => `${p.w.label}: ${JSON.stringify(p.dockOthers ?? null)}`).join('; '));

  // ---- the end: all four in Seyda Neen, themselves, with what the tutorial gives.
  const done = players.filter((p) => p.finished);
  for (const p of done) {
    const c = p.c;
    const cell = await cellOf(c);
    if (cell !== SEYDA) finding(ctx, p, 'end', `stands in "${cell}" at the end, not Seyda Neen (${SEYDA})`);
    const cg = await safe(() => globalOf(c, 'chargenstate'), undefined);
    if ((await st(c, 'chargenDone')) !== '1' || (cg !== undefined && cg !== null && Number(cg) !== -1)) finding(ctx, p, 'end', `creation is not over (chargenDone=${await st(c, 'chargenDone')}, CharGenState=${cg})`);
    const me = await whoami(c);
    for (const k of ['name', 'race', 'class', 'sign']) if (p.made && me[k] !== p.made[k]) finding(ctx, p, 'end', `${k} is "${me[k]}", was made "${p.made[k]}"`);
    const counts = {};
    for (const id of [REC.papers, RING, PACKAGE, DIRECTIONS, ...CLOTHES]) counts[id] = await cnt(p, id);
    const want = { [REC.papers]: 0, [RING]: 1, [PACKAGE]: 1, [DIRECTIONS]: 1 };
    for (const [id, n] of Object.entries(want)) if (counts[id] !== n) finding(ctx, p, 'end', `holds ${counts[id]} x ${id}, not ${n}`, JSON.stringify(counts));
    for (const id of CLOTHES) if (!(counts[id] >= 1)) finding(ctx, p, 'end', `the vanilla starting ${id} is missing`, JSON.stringify(counts));
    if ((await stageOf(c, QUEST)) !== 1) finding(ctx, p, 'end', `${QUEST} is at ${await stageOf(c, QUEST)}, not 1`);
    p.goldEnd = await gold(p); // OT3-1437: was gold(s), no `s` in this loop (ReferenceError once the run got this far)
    if (p.gold0 !== null && p.goldEnd !== p.gold0 + 87) finding(ctx, p, 'end', `gold ${p.goldEnd}, not ${p.gold0} + 87`);
    p.counts = counts;
  }
  // Each sees the others (their bodies, through the peer's town).
  for (const p of done) await p.c.waitFor('Number(window.omw.state.playerId||0) > 0', 60_000, 'its id').catch(() => {});
  const ids = new Map();
  for (const p of done) ids.set(p, Number(await safe(() => p.c.eval('window.omw.state.playerId'), 0)));
  for (const p of done) {
    for (const q of done) {
      if (p === q) continue;
      const ok = await p.c.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(${JSON.stringify(String(ids.get(q)))})`, 90_000, 'sees').then(() => true, () => false);
      if (!ok) finding(ctx, p, 'end', `does not see ${q.w.label} in Seyda Neen`, `puppets ${await safe(() => p.c.eval('window.omw.state.puppets'))}`);
    }
  }
  serverFindings(ctx, players);

  // ---- relog: each comes back as themselves, and the stored record agrees.
  for (const p of done) {
    const w = p.w;
    try {
      await p.c.cmd(`gvar:${MARK}:${w.mark}`);
      await ctx.sleep(3_000);
      await p.c.close();
      await ctx.sleep(3_000);
      const c2 = await ctx.launchClient(w.label, '', { retail: true, joinTimeoutMs: 420_000, charId: charIds.get(w.label) });
      await c2.waitFor('window.omw.state.restored === "1"', 90_000, 'the rejoin restore applied');
      await ctx.sleep(3_000);
      const back = await whoami(c2);
      for (const k of ['name', 'race', 'class', 'sign']) if (p.made && back[k] !== p.made[k]) finding(ctx, p, 'relog', `${k} came back "${back[k]}", was made "${p.made[k]}"`);
      if ((await st(c2, 'chargenDone')) !== '1') finding(ctx, p, 'relog', 'the relog put the character back into creation');
      if ((await stageOf(c2, QUEST)) !== 1) finding(ctx, p, 'relog', `${QUEST} came back at ${await stageOf(c2, QUEST)}`);
      for (const id of [PACKAGE, RING, DIRECTIONS]) { const n = await countOf(c2, id); if (n !== 1) finding(ctx, p, 'relog', `came back with ${n} x ${id}`); }
      if (await goldOf(c2) !== p.goldEnd) finding(ctx, p, 'relog', `gold came back ${await goldOf(c2)}, was ${p.goldEnd}`);
      const d = await storedWhen(ctx, w.mark, (x) => pick(x.journal ?? {}, QUEST) === 1 && packOf(x, PACKAGE) === 1);
      if (!d) finding(ctx, p, 'relog', `no stored record with the marker ${MARK}=${w.mark}`);
      else {
        const rec = { stage: pick(d.journal ?? {}, QUEST), package: packOf(d, PACKAGE), directions: packOf(d, DIRECTIONS), ring: packOf(d, RING), papers: packOf(d, REC.papers), gold: packOf(d, 'gold_001') };
        if (rec.stage !== 1 || rec.package !== 1 || rec.directions !== 1 || rec.ring !== 1 || rec.papers !== 0 || rec.gold !== p.goldEnd) finding(ctx, p, 'relog', 'the stored record does not agree with the character', JSON.stringify(rec));
      }
      const lua = c2.luaErrors();
      if (lua.length) finding(ctx, p, 'relog', `${lua.length} Lua error(s) after the relog`, lua.slice(0, 5).join(NL));
    } catch (e) { finding(ctx, p, 'relog', `the relog failed: ${first(e)}`); }
  }
  await sharedStateFindings(ctx, players);

  if (SEAMS.length) ctx.log(`SEAMS used: ${SEAMS.join(' | ')}`);
  if (FINDINGS.length) {
    throw new Error(`${FINDINGS.length} FINDING(s):${NL}${FINDINGS.map((f, i) => `${i + 1}. [${f.player} @ ${f.step}] ${f.what}${f.evidence ? `${NL}     ${String(f.evidence).slice(0, 1_500).split(NL).join(`${NL}     `)}` : ''}`).join(NL)}`);
  }
  ctx.log('PASS: four new players walked the whole vanilla tutorial at once, staggered, on the game\'s own scripts and real input; each ended in Seyda Neen as themselves, saw the others, and came back the same after a relog');
}
