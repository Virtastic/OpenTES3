// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Shared steps for the DAY-ONE JOURNEY scenarios s400-s407 (OT3-158; JOURNEY.md lists them). Named
// _dayone so it does not collide with _journey.mjs (the s425-s430 scenarios' own helper).
// Library, not a scenario (leading underscore). Nothing here is new machinery: each step is the
// form an existing scenario already uses (named beside it), with a wait on state and a failure
// message that says what was missing and prints the server's side of it.
import { NL, STEP, srvEvents } from './_phase.mjs';
import { bot } from './_dialogue.mjs';

export const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
export const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
export const uiModeOf = async (c) => String(await c.eval('window.omw.state.uiMode||"none"')) || 'none';
export const barsOf = async (c) => {
  const m = /^(\d+)\/(\d+)$/.exec(String(await c.eval('window.omw.state.selfStats') ?? ''));
  return m ? { c: Number(m[1]), b: Number(m[2]) } : null;
};

/** Server log lines matching `re`, newest last, clipped: what a failure message appends. */
export function srvLines(ctx, re, n = 20) {
  return String(ctx.serverLogTail(200_000)).split(NL).filter((l) => re.test(l)).slice(-n).map((l) => '  srv ' + l.slice(0, 320)).join(NL);
}
/** Runs `fn`; on failure appends the server lines matching `re` and each client's `[mp]` tail. */
export async function withEvidence(ctx, clients, re, fn) {
  try { return await fn(); } catch (e) {
    const cl = clients.map((c) => `--- ${c.name} [mp] lines ---${NL}` + c.logMatches(/\[mp\]/).slice(-12).map((l) => '  ' + l.slice(0, 260)).join(NL)).join(NL);
    e.message = `${e.message}${NL}--- server lines matching ${re} ---${NL}${srvLines(ctx, re) || '  (none)'}${NL}${cl}`;
    throw e;
  }
}

/** The pack's count of a record, through the count: hook, waited for (s198's countOf). */
export async function countOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.count = null; 'cleared';");
  await c.cmd(`count:${id}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 15_000, `${c.name}: the count: hook answered for ${id}`);
  return Number(await c.eval('window.omw.state.count'));
}

// "<record>=<n>": the character's own server tally for the last record it was told about
// (actors.lua killCountOf; s198).
export const tallyOf = async (c, rec) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m && m[1].toLowerCase() === rec.toLowerCase() ? Number(m[2]) : 0;
};
export const tallyExpr = (rec, n) => `(function(){var m=String(window.omw.state.killCountOf||"").match(/^(.*)=(\\d+)$/);`
  + `return !!m&&m[1].toLowerCase()===${JSON.stringify(rec.toLowerCase())}&&Number(m[2])===${Number(n)};})()`;

/** The tally once it has settled: the engine's live dead count can run one above the server's for
 *  a 0.5 s tick before the mirror writes it back (s486 on 31b30b2e and 846a5381), so re-read until
 *  three reads 0.6 s apart agree. */
export const settledTallyOf = async (c, rec, timeoutMs = 10_000) => {
  const end = Date.now() + timeoutMs; let last = await tallyOf(c, rec), same = 1;
  while (Date.now() < end && same < 3) {
    await new Promise((r) => setTimeout(r, 600));
    const v = await tallyOf(c, rec);
    if (v === last) same++; else { last = v; same = 1; }
  }
  return last;
};

/** The tally has reached at least n (a blow can kill the next one before killCountOf, refreshed
 *  every 0.5 s, ever shows n; s486 on a8e57a07). */
export const tallyAtLeastExpr = (rec, n) => `(function(){var m=String(window.omw.state.killCountOf||"").match(/^(.*)=(\\d+)$/);`
  + `return !!m&&m[1].toLowerCase()===${JSON.stringify(rec.toLowerCase())}&&Number(m[2])>=${Number(n)};})()`;

/** A bigger health pool, filled (s118, s149): a level-1 character does not outlast a cave. Raised by
 *  LEGAL base steps: the server takes a health maximum that moves at most MAX_BASE_STEP (60) once per
 *  BASE_STEP_WINDOW_MS (10 s; playerstate.ts) and refuses anything else as `state.implausible_gain
 *  base_step` (the anti-cheat, by design). s1313 asked for +200 at once on d302fd67 ("base_step hp
 *  35 -> 235", refused on every re-say) and never got past its setup; a bigger `by` is now climbed
 *  60 at a time, 11 s apart, each step seen on the peer before the next. */
export const POOL_STEP = 60;
const POOL_STEP_GAP_MS = 11_000;
export async function raisePool(c, by = POOL_STEP) {
  await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars (driving)`);
  const b0 = await barsOf(c);
  if (!b0) throw new Error(`${c.name}: no peer-reported bars (selfStats) to raise: is the cell held by the peer?`);
  let base = b0.b;
  for (let left = by; left > 0;) {
    const step = Math.min(POOL_STEP, left);
    if (base !== b0.b) await new Promise((r) => setTimeout(r, POOL_STEP_GAP_MS)); // the server's step window
    await c.cmd(`sethpbase:${base + step}`);
    await c.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) >= ${base + step - 2}`, STEP,
      `${c.name}: the peer reports the raised health maximum (${b0.b} + ${base + step - b0.b}${by > POOL_STEP ? ` of ${by}, in ${POOL_STEP}-point steps` : ''})`);
    base += step; left -= step;
  }
  await c.cmd(`sethp:${base}`);
  await c.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[0]) >= ${base - 10}`, STEP, `${c.name}: the peer reports the filled pool`);
}

/** snapto: a spot {x,y,z}, then wait until the pose mirror is within `within` u of it (flat) and,
 *  when `cell` is given, the cell mirror names it. The snap lands on the ground (onGround). */
export async function snapTo(ctx, c, spot, { cell = null, within = 400, what = 'the spot', timeoutMs = 60_000 } = {}) {
  await c.cmd(`snapto:${Math.round(spot.x)},${Math.round(spot.y)},${Math.round(spot.z)}`);
  const near = `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${Math.round(spot.x)}),p.y-(${Math.round(spot.y)}))<${Number(within)};})()`;
  const inCell = cell === null ? 'true' : `(String(window.omw.state.cell||"").toLowerCase()===${JSON.stringify(String(cell).toLowerCase())})`;
  try {
    await c.waitFor(`${near} && ${inCell}`, timeoutMs, `${c.name} stands at ${what} (snapto ${Math.round(spot.x)},${Math.round(spot.y)}${cell === null ? '' : ', cell ' + cell})`);
  } catch (e) {
    throw new Error(`${e.message}${NL}after the snap: cell="${await cellOf(c).catch(() => '?')}" pose=${JSON.stringify(await poseOf(c).catch(() => null))}`);
  }
}

/** Through the NEAREST load door (door:enter, s117/s118) and into a cell matching `wantRe`.
 *  The failure names the door the hook chose (the doorEnter mirror) and where the player is. */
export async function throughDoor(ctx, c, wantRe, what, timeoutMs = 60_000) {
  const from = await cellOf(c);
  await c.eval("window.omw.state.doorEnter = ''; 'cleared'");
  await c.cmd('door:enter');
  try {
    await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(from)}`, timeoutMs, `${c.name} went through the door to ${what}`);
  } catch (e) {
    throw new Error(`${e.message}${NL}door:enter chose: ${await c.eval('window.omw.state.doorEnter||"(nothing mirrored)"')}; still in "${await cellOf(c)}"`);
  }
  const now = await cellOf(c);
  if (!wantRe.test(now)) throw new Error(`${c.name}: the nearest load door led to "${now}", not ${what} (door:enter chose: ${await c.eval('window.omw.state.doorEnter||"?"')})`);
  return now;
}

/** The cell this client stands in is simulated by the peer, and the client puppets it. */
export async function heldByPeer(c, where, timeoutMs = 180_000) {
  await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', timeoutMs, `${c.name}: ${where} has a holder (the managed peer anchors it)`);
  await c.waitFor('window.omw.state.isHolder === "false"', STEP, `${c.name} does not hold ${where} itself (the peer does)`);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', timeoutMs, `${c.name} puppets the actors of ${where}`);
}

/** No engine window is up (a menu holds the use bit: no swing reaches the avatar). Closes what
 *  is open by its mode (svc:close:<Mode>, player.lua), then Escape, as a player would. */
export async function closeWindows(ctx, c) {
  for (let i = 0; i < 4; i++) {
    const mode = await uiModeOf(c);
    if (mode === 'none') return;
    // A tutorial box has no mode of its own ('MessageBox'): Space presses its OK (_realfight.mjs).
    if (mode === 'MessageBox') { await c.eval(`document.getElementById('canvas').focus()`); await c.key({ key: ' ', code: 'Space', keyCode: 32, text: ' ' }); }
    else if (/^[A-Za-z]+$/.test(mode)) await c.cmd(`svc:close:${mode}`);
    if (await c.waitFor('String(window.omw.state.uiMode||"none") === "none"', 4_000, 'the window closed').then(() => true, () => false)) return;
    await c.eval(`document.getElementById('canvas').focus()`);
    await c.key({ key: 'Escape', code: 'Escape', keyCode: 27, text: '' });
    await ctx.sleep(800);
  }
  throw new Error(`${c.name}: an engine window would not close (uiMode=${await uiModeOf(c)})`);
}

/** Server events named `event` whose JSON mentions every one of `needles` (strings). */
export const srvWith = (ctx, event, ...needles) => srvEvents(ctx, event).filter((e) => { const s = JSON.stringify(e); return needles.every((n) => s.includes(n)); });

// ---------------------------------------------------------------- character creation windows
// s183's way of answering the real chargen windows, shared so a second scenario does not carry
// a second copy: each window is opened by its UI mode (the window the dialogue result's
// Enable*Menu opens), the name is typed on the keyboard, a list row and OK are real clicks.
// Needs `export const windowSize = '1280,720'` (the race window alone is 640x433).
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };

/** What character creation made of us: {name, race, class, sign} (the whoami hook). */
export async function whoami(c) {
  await c.eval("window.omw.state.whoami = ''; 'cleared'");
  await c.cmd('whoami');
  await c.waitFor('String(window.omw.state.whoami||"").length > 0', 15_000, `${c.name}: the whoami hook answered`);
  const raw = String(await c.eval('window.omw.state.whoami||""'));
  if (!raw.startsWith('{')) throw new Error(`${c.name}: whoami answered ${raw}`);
  return JSON.parse(raw);
}

/** Escape until no engine window is up (a forced greeting, a message box of the opening). A
 *  creation window is left alone: Escape would drop it, and the script that opened it (Jiub's
 *  EnableNameMenu) does not open it again (OT3-671). */
export async function escapeWindows(ctx, c, tries = 4) {
  for (let i = 0; i < tries && !/^(none|Chargen.*)$/.test(await uiModeOf(c)); i++) {
    await c.eval(`document.getElementById('canvas').focus()`);
    await c.key(ESC);
    await ctx.sleep(900);
  }
}

// A point inside a centred MyGUI window, in page coordinates.
const inWindow = (c, winW, winH, x, y) => c.eval(`(function(){ var cv = document.getElementById('canvas'),
  r = cv.getBoundingClientRect(), sx = r.width / cv.width, sy = r.height / cv.height;
  var L = Math.floor((cv.width - ${Number(winW)}) / 2), T = Math.floor((cv.height - ${Number(winH)}) / 2);
  return { x: r.left + (L + ${Number(x)}) * sx, y: r.top + (T + ${Number(y)}) * sy }; })()`);

async function openMode(ctx, c, mode) {
  for (let i = 0; i < 3 && (await uiModeOf(c)) !== mode; i++) {
    await c.cmd(`ui:${mode}`);
    await c.waitFor(`window.omw.state.uiMode === ${JSON.stringify(mode)}`, 15_000, `${mode} opened`).catch(() => {});
  }
  if ((await uiModeOf(c)) !== mode) throw new Error(`${c.name}: the ${mode} window never opened (uiMode=${await uiModeOf(c)})`);
  await ctx.sleep(800);
}

async function typeName(c, name) {
  await c.eval(`document.getElementById('canvas').focus()`);
  for (const ch of name) await c.key({ key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch });
  await c.key(ENTER);
  await c.waitFor(`window.omw.state.uiMode !== 'ChargenName'`, 10_000, 'the name was accepted').catch(async () => {
    const q = await inWindow(c, 320, 97, 285, 71); await c.clickAt(q.x, q.y); // the OK button
  });
  await c.waitFor(`window.omw.state.uiMode !== 'ChargenName'`, 10_000, `${c.name}: the name window closed after typing "${name}" (Enter, then its OK button)`);
}

/** The name window: opened by the ui: hook, typed, then Enter (or its OK button). */
export async function chargenName(ctx, c, name) {
  await openMode(ctx, c, 'ChargenName');
  await typeName(c, name);
}

// The page starts audio only on a user gesture: a DevTools gesture, as s590 does (OT3-682; from
// that engine bake a line on a suspended output also ends by itself after its length).
const resumeAudio = (c) => c.evalGesture(`(function(){ if (typeof window.__omwResumeAudio === 'function') window.__omwResumeAudio(); return 'asked'; })()`).catch(() => {});

/** JIUB'S OWN NAME WINDOW (OT3-671). His script (CharGenNameNPC) says his first line and then
 *  calls EnableNameMenu by itself. A name window opened by the hook BEFORE that does not stop
 *  his: it comes later, over whatever is up, and since creation is then past the name, its
 *  Enter opens the race window, and so on (CharacterCreation::handleDialogDone). So the name is
 *  typed into HIS window, which closes to nothing (creation starts there). If it never comes
 *  within `budgetMs`, the hook opens one and that is logged as a seam (returns 'hook'). */
export async function chargenNameOwn(ctx, c, name, budgetMs = 180_000) {
  const t0 = Date.now();
  let lastResume = 0;
  while (Date.now() - t0 < budgetMs) {
    const mode = await uiModeOf(c);
    if (mode === 'ChargenName') break;
    if (mode === 'MessageBox') { await c.eval(`document.getElementById('canvas').focus()`); await c.key({ key: ' ', code: 'Space', keyCode: 32, text: ' ' }); }
    if (Date.now() - lastResume > 10_000) { lastResume = Date.now(); await resumeAudio(c); }
    await ctx.sleep(1_000);
  }
  if ((await uiModeOf(c)) !== 'ChargenName') {
    ctx.log(`  SEAM ${c.name}: Jiub's name window did not come by itself in ${Math.round(budgetMs / 1000)} s (uiMode=${await uiModeOf(c)}); opened by the ui: hook`);
    await chargenName(ctx, c, name);
    return 'hook';
  }
  ctx.log(`  ${c.name}: Jiub's own name window after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await ctx.sleep(800);
  await typeName(c, name);
  const now = await uiModeOf(c);
  if (/^Chargen/.test(now)) throw new Error(`${c.name}: Jiub's name window closed into ${now}, not to nothing (creation was already past the name: a window opened before his?)`);
  return 'own';
}

// Click a row of a list, then OK. OK sits bottom-right in the button box (or at a fixed spot);
// sweep from the right edge inward so OK -- the rightmost button -- is met before Back.
// `backTo`: the window this one's BACK button opens. Landing there means the click pressed Back
// (OT3-671: s405 clicked the race window at 557,412, its Back, and left a name window up from
// there to the end: MenuMode 1, every chargen script frozen).
// THE OPENING'S OWN TUTORIAL BOX (OT3-671, s405 on 177300fd and 1d545cd5). Once Jiub's name is
// in, the boat guard's CharGenWalkNPC counts 8 s, walks up (the client logs "AiTravel: 90, -90,
// -88"), says his line and, when it ends (on silent audio too since OT3-682), puts up
// MessageBox "^ActionForward and ^ActionBack move ...", "Ok". An interactive box is MODAL: over a
// race window opened by the ui: hook it takes every click, so no OK or Back could close the window,
// while the uiMode mirror still read "ChargenRace" (player.lua reports 'MessageBox' only when no
// mode is up). A player sees the box on top and presses its Ok first; so does this. The box is
// read and answered by the bot (questbot.lua bot:msgbox, OT3-626: the button's own click handler,
// TEST_HOOKS builds), whatever window is under it. Returns the texts answered.
export async function answerBoxes(ctx, c, max = 4) {
  const answered = [];
  for (let i = 0; i < max; i++) {
    const r = await bot(c, 'msgbox', { allowFail: true, what: 'the message box on screen' }).catch(() => null);
    if (!r || !r.ok || !r.msgbox) break; // none up (or an engine without the hook: nothing to answer with)
    const buttons = Array.isArray(r.msgboxButtons) ? r.msgboxButtons : [];
    const n = Math.max(0, buttons.findIndex((b) => /^ok$/i.test(String(b))));
    ctx.log(`  ${c.name}: a message box is up (${JSON.stringify(String(r.msgboxText).slice(0, 80))} ${JSON.stringify(buttons)}): pressing "${buttons[n] ?? n}"`);
    await bot(c, `msgbox:${n}`, { allowFail: true, what: `the box's "${buttons[n] ?? n}" button` });
    answered.push(String(r.msgboxText));
  }
  return answered;
}

async function pickAndOk(ctx, c, mode, win, row, okFixed, backTo) {
  await answerBoxes(ctx, c);
  await openMode(ctx, c, mode);
  const r = await inWindow(c, win.w, win.h, row.x, row.y);
  const tries = okFixed ? [okFixed, { x: okFixed.x, y: okFixed.y + 6 }, { x: okFixed.x - 8, y: okFixed.y }]
    : [14, 22, 30, 38].flatMap((dx) => [12, 18, 24].map((dy) => ({ x: win.w - dx, y: win.h - dy })));
  // Two rounds: a box that came up over the window after it opened is answered between them (the
  // walk guard's line can end at any moment of these clicks), and the row is clicked again.
  for (let round = 0; round < 2; round++) {
    if (round > 0 && (await answerBoxes(ctx, c)).length === 0) break;
    await c.clickAt(r.x, r.y);
    await ctx.sleep(600);
    for (const p of tries) {
      const q = await inWindow(c, win.w, win.h, p.x, p.y);
      await c.clickAt(q.x, q.y);
      await ctx.sleep(1000);
      const now = await uiModeOf(c);
      if (now !== mode) {
        ctx.log(`  ${c.name} ${mode}: OK at ${p.x},${p.y} -> ${now}`);
        if (backTo && now === backTo) throw new Error(`${c.name}: the click at ${p.x},${p.y} of the ${win.w}x${win.h} ${mode} window pressed its BACK button, not OK: it closed into ${backTo}, the window Back opens (OK is the rightmost button of the bottom row)`);
        return;
      }
    }
  }
  // WHAT TOOK THE CLICKS (sweep 177300fd: s405's A failed here twice in 62 s, keys had worked a
  // moment before, s183's identical single-client clicks passed). Name the element on top of the
  // OK point, the canvas's pointer-events and the open page overlays, so a page layer that sits
  // over the canvas (a tour, a notice, the loading screen) is named instead of guessed at.
  const ok = await inWindow(c, win.w, win.h, (okFixed ?? { x: win.w - 14 }).x, (okFixed ?? { y: win.h - 12 }).y);
  const cover = await c.eval(`(function(){ var e = document.elementFromPoint(${ok.x}, ${ok.y}), cv = document.getElementById('canvas');
    var d = function(n){ return n ? (n.tagName + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\\s+/).join('.') : '')) : 'none'; };
    var up = [].slice.call(document.querySelectorAll('[id^="omw-"].show, [id^="omw-"].on, #loading:not(.hide)')).map(d);
    return JSON.stringify({ top: d(e), topIsCanvas: e === cv, canvasPE: getComputedStyle(cv).pointerEvents, open: up, uiMode: String(window.omw.state.uiMode),
      pointerLocked: !!document.pointerLockElement }); })()`).catch((e) => String(e));
  const box = await bot(c, 'msgbox', { allowFail: true }).then((b) => (b.msgbox ? `${JSON.stringify(b.msgboxText)} ${JSON.stringify(b.msgboxButtons)}` : 'none'), (e) => `unreadable: ${e.message}`);
  throw new Error(`${c.name}: no click on ${mode}'s OK button closed it; at the OK point: ${cover}; message box on screen: ${box}`);
}

/** RACE (640x433, list at 264,39; its bottom row an HBox "0 393 626 28" in a client inset by 4,
 *  right-aligned: OK ends at x 630, Back at about 529-582, so OK at 616,411), CLASS PICK
 *  (491x316, list at 8,8), BIRTHSIGN (527x378, list at 8,8): one row of each list, `rowDy` GUI
 *  units below the first row (0 = the first row, s183; two players pass different offsets to end
 *  up different characters). Each must close to nothing: no creation window is left up (OT3-671). */
export async function chargenPicks(ctx, c, rowDy = 0) {
  await pickAndOk(ctx, c, 'ChargenRace', { w: 640, h: 433 }, { x: 344, y: 49 + rowDy }, { x: 616, y: 411 }, 'ChargenName');
  await pickAndOk(ctx, c, 'ChargenClassPick', { w: 491, h: 316 }, { x: 100, y: 17 + rowDy }, null, 'ChargenClass');
  await pickAndOk(ctx, c, 'ChargenBirth', { w: 527, h: 378 }, { x: 120, y: 17 + rowDy }, null, 'ChargenClass');
  const left = await uiModeOf(c);
  if (/^Chargen/.test(left)) throw new Error(`${c.name}: a creation window is still up after the race, class and birthsign windows (uiMode=${left}): MenuMode 1 freezes every chargen script`);
}

/** Out of the prison ship through its hatches into the Seyda Neen exterior, still in creation
 *  (s187/s313's loop). Returns the exterior cell key. */
export async function leaveShip(ctx, c) {
  const outdoors = /^-?\d+,-?\d+$/;
  for (let tries = 0; tries < 6 && !outdoors.test(await cellOf(c)); tries++) {
    await escapeWindows(ctx, c);
    await c.cmd('door:enter');
    await c.waitFor(`/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))`, 8_000, 'outdoors').catch(() => {});
    ctx.log(`  ${c.name} hatch try ${tries}: cell=${await cellOf(c)} uiMode=${await uiModeOf(c)} door=${await c.eval('window.omw.state.doorEnter||""')}`);
  }
  const cell = await cellOf(c);
  if (!outdoors.test(cell)) throw new Error(`${c.name} never reached the Seyda Neen exterior (still in "${cell}")`);
  return cell;
}
