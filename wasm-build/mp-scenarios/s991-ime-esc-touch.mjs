// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s991: THE CHECKS LEFT FOR A PERSON, DONE IN A REAL CHROME (OT3-326).
//
// What was left on OT3-326 after the code was complete: "chat with a real IME (Chinese or
// Japanese)" and "the first Esc in Chrome on a baked build". Both are browser behaviour, not page
// logic, so a unit test of omwComposing / omwEscForward cannot stand in for them. Here Chrome's
// own input pipeline does the work:
//
//   1. IME CHAT. A opens chat with Enter and types through an input method: Input.imeSetComposition
//      and Input.insertText enter Chrome's IME path, so the field gets compositionstart/update/end
//      and input events with isComposing, and every keystroke is a keydown with keyCode 229
//      (harness-input.mjs imeStep; measured on Chromium 157). The romaji and pinyin are chosen to
//      hit game keys: "nihon" (O = Social), "watashi" (W/A/S move, T = Rest), "zhongwen" (O, W,
//      and the candidate pick is 1 = Quick Key 1). Asserted:
//        - Esc in the candidate window cancels the composition and does NOT close the chat;
//        - the preedit and each candidate update show in the field (わたし -> 私 -> 渡し -> 私);
//        - the Enter that commits a candidate does NOT send the half-typed line;
//        - the engine saw no key the whole time: its onKeyPress count (player.lua keyCount) did
//          not move, no keydown got past the page's shield (a document-capture probe), the
//          player did not move and Social did not open. Both counters are shown live first: one
//          'k' in play moves each of them.
//        - a plain Enter then sends "<nonce> 私中文", and it reaches the OTHER player's chat
//          (B's chatLog, through the server) exactly as committed.
//   2. THE FIRST ESC. With the game holding the pointer lock, ONE trusted Esc. Chrome keeps that
//      Esc to release the lock (measured: no keydown reaches the page, as on desktop Chrome and
//      Firefox), so the page's ESCFWD forwarder must press Escape for the game. Asserted: the game
//      menu (uiMode MainMenu) opens on that one press and is still open 3 s later (no second
//      delivery closed it), and exactly one path delivered it (forwarded, or the key itself).
//
//   3. A TABLET (OT3-321). B boots as one from its first line (launchClient opts.tablet:
//      Emulation touch on, no mouse, an iPad-class 1180x820 viewport at dpr 2; ?touchok) and plays
//      with fingers only (Input.dispatchTouchEvent, several fingers at once). Asserted: the page
//      sees a touch screen and no fine pointer; the one-time offer shows and a tap on "Turn on"
//      brings the controls up, and no tap ever takes the pointer lock; the Weapon button draws
//      (stance, and A sees the drawn bit on B's relayed pose); the stick walks B (B's pose, and
//      B's body on A's screen, both moved) and a second finger dragging on the look zone while
//      the stick is held turns B (B's yaw, and the yaw A draws for B's body); letting go stops;
//      the held Attack button swings B's avatar ON THE SIM PEER (its "avatar use press:", the
//      engine attacking 0.3 s in, the release; or the attacking bit on the authoritative state
//      stream when the server is not on the WoW model); the Use button, with the crosshair on him, TALKS to Fargoth (the
//      Dialogue window, and the server's DialogueLock granted for him) and Back closes it; the
//      Social button opens Social and its x closes it; the Chat button opens chat, a software
//      keyboard's text (Input.insertText) and Enter send it to A, and an Enter on the empty field
//      closes the chat; then the chat opens again and a tap on its on-screen x (OT3-971: 44 px,
//      labelled, on top) closes it, and the game canvas has the focus afterwards.
//
// NOT PROVEN HERE: Firefox (the harness drives Chrome only, over CDP); an operating-system IME's
// own candidate window (the composition is the renderer's, fed by CDP, not by ibus/MS-IME); a
// physical tablet: its GPU, frame rate, memory ceiling (about 1.5 GB) and Safari/iPadOS (memory64),
// a real touch digitiser's noise, and how a hand finds the buttons. The emulated tablet is desktop
// Chrome on this box's GPU, with the render buffer capped at 1280x720 (opts.tablet.maxPixels) so a
// dpr-2 client does not render 3.9 MP; S991_TABLET_FULLRES=1 drops the cap.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IME_KEYS, imeTyping, letterKey } from '../harness-input.mjs';
import { focus, poseOf, probeOf } from './_realfight.mjs';
import { bodyAim, crosshairZAt, moveNear, talkPartner } from './_dialogue.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
// equip: (the blade B draws with the touch Weapon button) is a test hook on unowned content.
export const serverRules = `
[content]
enforce = "off"
`;

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 30_000;
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13 };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const K = { key: 'k', code: 'KeyK', keyCode: 75 }; // bound to nothing in the stock layout (s64)
const SPACE = { key: ' ', code: 'Space', keyCode: 32 };
const TX = "document.getElementById('omw-tx')";

// The page's hotkeys are swallowed for 800 ms after an overlay closes and while an engine window
// owns the keys; a player presses again, so does this (s99's pressUntil).
async function pressUntil(ctx, c, key, cond, what) {
  await ctx.sleep(900);
  for (let i = 0; i < 3; i++) {
    await c.waitFor(`String(window.omw.state.uiMode||'none') === 'none'`, 5000, 'no engine window owns the keys').catch(() => {});
    await c.eval(`document.getElementById('canvas').focus()`);
    await c.key(key);
    if (await c.waitFor(cond, 5000, what).then(() => true, () => false)) return;
    ctx.log(`  press ${i + 1}: not yet (${what}); uiMode=${await c.eval('window.omw.state.uiMode')} active=${await c.eval('document.activeElement && document.activeElement.id')}`);
  }
  throw new Error(`${what}: three presses did nothing`);
}

const TOUR_UP = `(function(){ var t = document.getElementById('omw-tour'); return !!t && t.classList.contains('show'); })()`;
// A tablet closes the tour with a finger (a mouse click would make the page think a mouse is in use).
async function tapTours(ctx, t) {
  const until = Date.now() + 4000;
  while (!(await t.eval(TOUR_UP)) && Date.now() < until) await ctx.sleep(500);
  for (let i = 0; i < 3 && (await t.eval(TOUR_UP)); i++) {
    await t.tap('#omw-tour-x').catch((e) => ctx.log(`  (the tour's x: ${e.message})`));
    await ctx.sleep(700);
  }
  if (await t.eval(TOUR_UP)) throw new Error(`[${t.name}] the tour would not close to a tap on its x`);
}

/** In the world, overlays unlocked, no tour over the game. */
async function inWorld(ctx, c, { touch = false } = {}) {
  await c.waitFor(`(function(){ var l = document.getElementById('loading'); return !l || l.style.display === 'none' || l.classList.contains('hide'); })()`,
    120_000, `${c.name}: the boot loading screen cleared`);
  await c.waitFor(`window.omw.state.chargenDone === '1'`, 120_000, `${c.name}: the character exists`);
  await c.waitFor(`document.getElementById('omw-chat').style.display !== 'none'`, STEP, `${c.name}: the overlay unlocked multiplayer (hotkeys live)`);
  for (let i = 0; i < 2; i++) { // the first-join tour, then the 'unlocked' one on the poll tick after
    await ctx.sleep(1500);
    if (touch) await tapTours(ctx, c); else await c.dismissTour(3000).catch(() => {});
  }
  await ctx.sleep(900); // past the suppression a tour close arms
}

const valueOf = (c) => c.eval(`${TX}.value`);
async function expectValue(c, want, what) {
  const ok = await c.waitFor(`${TX}.value === ${JSON.stringify(want)}`, 5000, what).then(() => true, () => false);
  if (!ok) assert.fail(`${what}: the chat field holds ${JSON.stringify(await valueOf(c))}, not ${JSON.stringify(want)}`);
}
const chatOpen = (c) => c.eval(`document.getElementById('omw-chat').classList.contains('active') && document.activeElement === ${TX}`);
const sentLine = (text) => `JSON.parse(window.omw.state.chatLog||"[]").some(function(m){ return m && String(m.text) === ${JSON.stringify(text)}; })`;

// What would show a key that reached the game: the engine's own count, the probe behind the
// page's shield, the pose, the Social toggle, the UI mode.
async function seen(c) {
  return JSON.parse(await c.eval(`JSON.stringify({ keyCount: Number(window.omw.state.keyCount||0), doc: window.__s991.doc,
    docKeys: window.__s991.keys.slice(-6), pose: JSON.parse(window.omw.state.pose||"null"), openSocial: String(window.omw.state.openSocial||''),
    social: document.getElementById('omw-social').classList.contains('show'), uiMode: String(window.omw.state.uiMode||'none') })`));
}

async function imeChat(ctx, a, b) {
  // THE DETECTORS, LIVE. A capture listener on document runs after the page's shield (window,
  // capture), so it sees exactly the keydowns the shield let through to the engine's listeners.
  await a.eval(`window.__s991 = { doc: 0, keys: [] }; document.addEventListener('keydown', function(e){
    window.__s991.doc++; window.__s991.keys.push(e.key + '/' + e.code + '/' + e.keyCode); }, true); 1`);
  await a.eval(`document.getElementById('canvas').focus(); 1`);
  const k0 = await seen(a);
  await a.key(K);
  await a.waitFor(`Number(window.omw.state.keyCount||0) > ${k0.keyCount}`, 15_000, 'a key in play reaches the engine (the keyCount mirror moves)');
  const k1 = await seen(a);
  assert.ok(k1.doc > k0.doc, 'the document probe sees a key the page lets through');
  ctx.log(`ok: both detectors are live (keyCount ${k0.keyCount} -> ${k1.keyCount}, probe ${k0.doc} -> ${k1.doc})`);

  await pressUntil(ctx, a, ENTER, `document.activeElement === ${TX}`, 'Enter opened the chat with its field focused');
  await a.eval(`${TX}.value = ''; 1`);
  await ctx.sleep(500);
  const base = await seen(a);
  ctx.log(`chat open: uiMode ${base.uiMode}, keyCount ${base.keyCount}, probe ${base.doc}`);

  // A NONCE, typed with plain keys, so the line is this run's.
  const nonce = 'ime' + Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6);
  for (const ch of nonce) await a.key(letterKey(ch));
  await a.key(SPACE);
  const prefix = nonce + ' ';
  await expectValue(a, prefix, 'the nonce typed into the chat');

  // CANCEL: "nihon", then Esc in the candidate window. The Esc is a composing key (keyCode 229,
  // isComposing): the IME's, not the chat's.
  await a.imeCompose(imeTyping('nihon', ['n', 'に', 'にh', 'にほ', 'にほn']));
  await expectValue(a, prefix + 'にほn', 'the Japanese preedit shows in the field while composing');
  await a.imeCompose([{ ...IME_KEYS.escape, cancel: true }]);
  await expectValue(a, prefix, 'Esc in the candidate window threw the composition away');
  await ctx.sleep(1000);
  assert.ok(await chatOpen(a), 'the Esc that cancelled a composition closed the chat');
  ctx.log('ok: Esc during a composition cancels it and leaves the chat open');

  // JAPANESE: "watashi", converted with Space through two candidates and back, committed with the
  // Enter a Mac sends (key=Enter, keyCode 229).
  await a.imeCompose(imeTyping('watashi', ['w', 'わ', 'わt', 'わた', 'わたs', 'わたsh', 'わたし']));
  await expectValue(a, prefix + 'わたし', 'the romaji became わたし in the field');
  await a.imeCompose([
    { ...IME_KEYS.space, text: '私', selection: [0, 1] },
    { ...IME_KEYS.space, text: '渡し', selection: [0, 2] },
  ]);
  await expectValue(a, prefix + '渡し', 'the candidate update shows in the field');
  await a.imeCompose([{ ...IME_KEYS.space, text: '私', selection: [0, 1] }]);
  await expectValue(a, prefix + '私', 'back to the first candidate');
  await a.imeCompose([{ ...IME_KEYS.enter, downKey: 'Enter', commit: '私' }]);
  await expectValue(a, prefix + '私', 'the candidate committed');
  await ctx.sleep(2000);
  assert.ok(await chatOpen(a), 'the Enter that committed a candidate closed the chat');
  assert.equal(await a.eval(sentLine(prefix + '私')) || await a.eval(`(window.omw.state.chatLog||"").indexOf(${JSON.stringify(nonce)}) >= 0`), false,
    'the Enter that committed a candidate SENT the half-typed line');
  ctx.log('ok: the commit Enter is the IME\'s: nothing sent, the chat still open');

  // CHINESE: "zhongwen" in pinyin, candidate 1 picked with the 1 key.
  await a.imeCompose(imeTyping('zhongwen', ['z', 'zh', 'zho', 'zhon', 'zhong', "zhong'w", "zhong'we", "zhong'wen"]));
  await expectValue(a, prefix + "私zhong'wen", 'the pinyin preedit shows in the field');
  await a.imeCompose([{ ...IME_KEYS.digit1, commit: '中文' }]);
  const line = prefix + '私中文';
  await expectValue(a, line, 'the Chinese candidate committed');

  // NOTHING REACHED THE GAME. 22 composing keystrokes, three of them game keys more than once.
  await ctx.sleep(1500);
  const mid = await seen(a);
  assert.equal(mid.keyCount, base.keyCount, `the engine saw ${mid.keyCount - base.keyCount} key press(es) while A typed through an IME (onKeyPress count ${base.keyCount} -> ${mid.keyCount}, last ${await a.eval('window.omw.state.lastKey')})`);
  assert.equal(mid.doc, base.doc, `${mid.doc - base.doc} keydown(s) got past the page's shield while composing: ${JSON.stringify(mid.docKeys)}`);
  const moved = base.pose && mid.pose ? Math.hypot(mid.pose.x - base.pose.x, mid.pose.y - base.pose.y) : 0;
  assert.ok(moved < 40, `the player moved ${Math.round(moved)} u while A typed romaji (W/A/S reached the game)`);
  assert.equal(mid.openSocial, base.openSocial, 'an O typed into the IME toggled Social in the engine');
  assert.equal(mid.social, false, 'Social opened while A typed into the chat');
  assert.equal(mid.uiMode, base.uiMode, `the game's UI mode changed while A typed (${base.uiMode} -> ${mid.uiMode}: T is Rest, J the journal)`);
  ctx.log(`ok: no game key during the compositions (keyCount ${mid.keyCount}, probe ${mid.doc}, moved ${Math.round(moved)} u, uiMode ${mid.uiMode})`);

  // A PLAIN ENTER SENDS, and the other player reads exactly what was committed.
  await a.key({ ...ENTER, text: '\r' });
  await a.waitFor(`${TX}.value === ''`, 5000, 'Enter (no composition) sent the line');
  await a.waitFor(sentLine(line), STEP, 'A\'s own chat shows the line back from the server');
  await b.waitFor(sentLine(line), STEP, `B's chat shows A's line "${line}" (through the server)`);
  const got = JSON.parse(await b.eval(`JSON.stringify(JSON.parse(window.omw.state.chatLog||"[]").filter(function(m){ return m && String(m.text).indexOf(${JSON.stringify(nonce)}) >= 0; }))`));
  ctx.log(`ok: B received ${JSON.stringify(got)}`);
  const after = await seen(a);
  assert.equal(after.keyCount, base.keyCount, 'the sending Enter reached the engine');

  // Esc closes the chat, and that Esc is the chat's too.
  await a.key(ESC);
  await a.waitFor(`!document.getElementById('omw-chat').classList.contains('active')`, 5000, 'Esc closed the chat');
  await ctx.sleep(2000);
  const closed = await seen(a);
  assert.notEqual(closed.uiMode, 'MainMenu', 'the Esc that closed the chat also opened the game menu');
  ctx.log('ok: Esc closed the chat and nothing else');
}

async function firstEsc(ctx, a) {
  await a.waitFor(`String(window.omw.state.uiMode||'none') === 'none'`, STEP, 'back in play after the chat');
  // A real window has focus; a headless one may not say so, and ESCFWD forwards only to a focused page.
  const focused = await a.eval('document.hasFocus()');
  if (!focused) await a.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await a.eval(`(function(){
    var s = window.__s991esc = { fwd: [], trusted: 0, locks: [] };
    var send = window.__omwSendKey;
    window.__omwSendKey = function(t, n){ s.fwd.push(t + ':' + n); return send.apply(this, arguments); };
    window.addEventListener('keydown', function(e){ if (e.key === 'Escape' && e.isTrusted) s.trusted++; }, true);
    document.addEventListener('pointerlockchange', function(){ s.locks.push(!!document.pointerLockElement); });
    return 1; })()`);
  await focus(a); // into the game as a player clicks into it: the canvas takes the pointer lock
  await a.waitFor('!!document.pointerLockElement', 10_000, 'the game holds the pointer lock (clicked into the game)');
  await ctx.sleep(2000); // the lock settled; ESCFWD ignores a release within 1 s of a script's own
  await a.waitFor(`String(window.omw.state.uiMode||'none') === 'none'`, 10_000, 'in play, no window open');
  const k0 = Number(await a.eval('Number(window.omw.state.keyCount||0)'));

  await a.key(ESC); // ONE press
  await a.waitFor(`String(window.omw.state.uiMode) === 'MainMenu'`, STEP, 'the FIRST Esc opened the game menu');
  await ctx.sleep(3000);
  const st = JSON.parse(await a.eval(`JSON.stringify({ ui: String(window.omw.state.uiMode), locked: !!document.pointerLockElement, s: window.__s991esc, keyCount: Number(window.omw.state.keyCount||0) })`));
  assert.equal(st.ui, 'MainMenu', `the game menu did not stay open after one Esc (uiMode ${st.ui}: delivered twice?)`);
  assert.equal(st.locked, false, 'the pointer is still locked with the game menu open');
  const fwd = st.s.fwd.filter((x) => x === 'keydown:Escape').length;
  const path = fwd === 1 && st.s.trusted === 0 ? 'Chrome kept the Esc to release the lock; the page pressed Escape for the game (ESCFWD)'
    : fwd === 0 && st.s.trusted >= 1 ? 'the Esc reached the page and the game itself' : null;
  assert.ok(path, `one Esc must reach the game once: forwarded ${fwd}x, trusted Esc on the page ${st.s.trusted}x (lock changes ${JSON.stringify(st.s.locks)})`);
  ctx.log(`ok: the first Esc opened the game menu (${path}; page focused ${focused}; engine key presses +${st.keyCount - k0})`);

  await a.key(ESC);
  await a.waitFor(`String(window.omw.state.uiMode||'none') === 'none'`, STEP, 'Esc closed the game menu again');
  ctx.log('ok: Esc closed the game menu');
}

// ------------------------------------------------------------------ the tablet (OT3-321)

const MODE = (m) => `document.getElementById('omw-touch').getAttribute('data-mode') === ${JSON.stringify(m)}`;
const BTN = (op) => `#omw-touch [data-tc="${op}"]`;
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const arc = (a, b) => { const d = ((b - a) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; return Math.abs(d); };
const NL = String.fromCharCode(10);
const useLines = (ctx, edge) => String(ctx.peerLogTail(400_000)).split(NL).filter((l) => l.indexOf('[mp] avatar use ' + edge) >= 0);

/** A finger's spot on one of the two zones, as fractions of the viewport; it must land on that zone. */
async function spot(t, id, fx, fy) {
  const r = JSON.parse(await t.eval(`(function(){ var x = innerWidth * ${fx}, y = innerHeight * ${fy}, h = document.elementFromPoint(x, y);
    return JSON.stringify({ x: x, y: y, on: h ? (h.id || h.tagName) : null }); })()`));
  assert.equal(r.on, id, `a finger at (${fx}, ${fy}) of the screen lands on ${r.on}, not #${id}`);
  return r;
}
/** Tap until `cond` holds (a player taps again), never on a target that already did its job. */
async function tapUntil(ctx, t, sel, cond, what, tries = 3) {
  for (let i = 0; i < tries; i++) {
    if (i > 0 && await t.eval(cond)) return;
    await t.tap(sel);
    if (await t.waitFor(cond, 6000, what).then(() => true, () => false)) return;
    ctx.log(`  tap ${i + 1} on ${sel}: not yet (${what})`);
  }
  throw new Error(`${what}: ${tries} taps on ${sel} did nothing`);
}
/** OT3-994: WHY THE TOUCH CONTROLS ARE NOT IN PLAY, from outside the page: every input of the
 *  page's tcMode (index.html: on, ready, uiHold, locked, mouse; uiMode -> 'menu') and the
 *  overlays that take a uiHold. lastPointer is this scenario's own capture listener (tabletPlay). */
const TOUCH_WHY = `(function(){ var s = window.omw.state, q = function(id, c){ var e = document.getElementById(id); return !!e && e.classList.contains(c); };
  var pref = null; try { pref = localStorage.getItem('opentes3.touch'); } catch (e) {}
  return JSON.stringify({ mode: document.getElementById('omw-touch').getAttribute('data-mode'), uiMode: String(s.uiMode || 'none'),
    uiHold: !!window.__omwUiHold, locked: !!document.pointerLockElement, lastPointer: window.__s991ptr || null, pref: pref,
    state: s.state, chargenDone: s.chargenDone, simReady: s.simReady, tour: q('omw-tour', 'show'), ask: q('omw-ask', 'show'),
    keys: q('omw-keys', 'show'), social: q('omw-social', 'show'), chat: q('omw-chat', 'active'), uname: !!document.getElementById('omw-uname'),
    offer: q('omw-touch-offer', 'on'), stance: s.stance, dialogueLock: s.dialogueLock || null,
    msgBox: s.msgBox === undefined ? 'no mirror' : (s.msgBox || null), msgBoxRow: document.getElementById('omw-touch').getAttribute('data-msgbox') }); })()`;
const touchWhy = async (t) => JSON.parse(await t.eval(TOUCH_WHY));
/** OT3-995: a script's message box up (the page's answer row, #omw-tc-msgbox), its text from the
 *  engine's msgBox mirror and its page buttons; null when none is. */
const MSGBOX = `(function(){ var r = document.getElementById('omw-touch'); if (!r || r.getAttribute('data-mode') !== 'menu' || r.getAttribute('data-msgbox') !== 'on') return 'null';
  var v = null; try { v = JSON.parse(window.omw.state.msgBox || 'null'); } catch (e) {}
  return JSON.stringify({ text: v && v.t || '', buttons: Array.prototype.map.call(document.querySelectorAll('#omw-tc-msgbox button'), function(b){ return b.textContent; }) }); })()`;
/** OT3-995: answer a script's message box WITH A FINGER, as a tablet player must: 644b6c49 walked B
 *  past the CharGenJournalMessage activator by the census office ("Press J to use your journal ...
 *  Good luck." / "Ok") and the touch layer sat in menu mode with only Back, which cannot close such
 *  a box. Taps the box's first choice (the Ok of a tutorial box) on the page's answer row. */
async function answerBoxByTouch(ctx, t, what) {
  const box = JSON.parse(await t.eval(MSGBOX));
  if (!box) return false;
  assert.ok(box.buttons.length > 0, `${what}: a message box is up with no answer buttons on the page`);
  const back = await t.eval(`(function(){ var b = document.querySelector('#omw-touch [data-tc="back"]'); return !!b && b.getBoundingClientRect().width > 0; })()`);
  assert.equal(back, false, `${what}: Back shows under a message box it cannot close`);
  await t.tap('#omw-tc-msgbox button', 120);
  const gone = await t.waitFor(`String(window.omw.state.uiMode||'none') !== 'MessageBox' && !window.omw.state.msgBox`, 10_000, 'the tapped answer closed the box').then(() => true, () => false);
  assert.ok(gone, `${what}: a tap on "${box.buttons[0]}" did not close the message box "${box.text.slice(0, 120)}" ${JSON.stringify(await touchWhy(t))}`);
  ctx.log(`  ok: a script's message box ("${box.text.slice(0, 80)}", buttons ${JSON.stringify(box.buttons)}) answered with a finger (${what})`);
  return true;
}
/** The touch controls in play, or a failure that says which input hid them (the 01d9ab99 run
 *  timed out on "touch controls in play" with nothing to read). A script's message box on the way
 *  (a tutorial box the walk set off, OT3-995) is answered by touch first, as a player would. */
async function inPlay(ctx, t, what, ms = 15_000) {
  const until = Date.now() + ms;
  for (let boxes = 0; ; ) {
    if (await t.waitFor(`${MODE('game')} || (document.getElementById('omw-touch').getAttribute('data-msgbox') === 'on')`, Math.max(1000, until - Date.now()), what).then(() => true, () => false)) {
      if (await t.eval(MODE('game'))) return;
      if (boxes++ < 3 && await answerBoxByTouch(ctx, t, what)) continue;
    }
    if (Date.now() >= until || boxes > 3) break;
    await ctx.sleep(250);
  }
  throw new Error(`${what}: the touch controls stayed out of play ${JSON.stringify(await touchWhy(t))}`);
}
/** OT3-994: put the crosshair on the NPC's body as a hand does, from its live position (a
 *  townsman wanders between the approach and the tap), and say where the ray meets it. */
async function aimAtBody(ctx, t, npc) {
  const them = await probeOf(t, npc), me = await poseOf(t);
  if (!them || !me) return null;
  const aim = bodyAim(them);
  await t.cmd(`face:${aim.x},${aim.y},${aim.z}`);
  await ctx.sleep(400); // faceTick turns on one frame and zeroes the change on the next
  const now = await poseOf(t);
  return { d: Math.round(Math.hypot(them.x - me.x, them.y - me.y)), dz: Math.round(them.z - me.z),
    hitZ: Math.round(crosshairZAt(me, them, aim) - them.z), pitch: now && typeof now.pitch === 'number' ? Number(now.pitch.toFixed(2)) : null };
}
async function noLock(t, when) {
  assert.equal(await t.eval('!!document.pointerLockElement'), false, `a finger took the pointer lock (${when}): the touch controls hide under a lock`);
}

async function tabletPlay(ctx, a, t) {
  // 0. WHAT THE PAGE SEES: a touch screen and no mouse, the size and density of an iPad.
  const env = JSON.parse(await t.eval(`JSON.stringify({ coarse: matchMedia('(pointer: coarse)').matches, anyFine: matchMedia('(any-pointer: fine)').matches,
    hoverNone: matchMedia('(hover: none)').matches, touchPoints: navigator.maxTouchPoints, w: innerWidth, h: innerHeight, dpr: devicePixelRatio,
    gate: typeof omwTouchOnly === 'function' ? omwTouchOnly(function(q){ return matchMedia(q).matches; }, navigator.maxTouchPoints) : null,
    canvas: (function(){ var c = document.getElementById('canvas'); return c ? [c.width, c.height] : null; })(), actions: String(window.omw.state.touchActions||'') })`));
  ctx.log(`tablet as the page sees it: ${JSON.stringify(env)}`);
  await t.eval(`(function(){ window.addEventListener('pointerdown', function(e){ window.__s991ptr = e.pointerType; }, true); return 1; })()`); // touchWhy
  assert.equal(env.coarse, true, 'the page does not see a touch screen (pointer: coarse)');
  assert.equal(env.anyFine, false, 'the page sees a mouse on the tablet (any-pointer: fine)');
  assert.ok(env.touchPoints >= 1, `navigator.maxTouchPoints is ${env.touchPoints}`);
  assert.deepEqual([env.w, env.h, env.dpr], [1180, 820, 2], 'not the iPad-class viewport');
  if (env.gate !== null) assert.equal(env.gate, true, 'the touch-only gate would have let this device through without ?touchok');

  // 1. THE OFFER, answered with a finger; the controls come up in play; no lock.
  await t.waitFor(`document.getElementById('omw-touch-offer').classList.contains('on')`, STEP, 'the one-time touch offer shows on a touch screen');
  await tapUntil(ctx, t, '#omw-tc-yes', `(function(){ try { return localStorage.getItem('opentes3.touch') === 'on'; } catch (e) { return false; } })()`, '"Turn on" chose the touch controls');
  await t.waitFor(MODE('game'), STEP, 'the touch controls are up in play');
  await ctx.sleep(1500);
  await noLock(t, 'after the tour and the offer');
  ctx.log('ok: the offer took a tap and the touch controls are up (no pointer lock)');

  const idT = String(await t.eval('window.omw.state.playerId'));
  const pupOf = async () => JSON.parse(await a.eval(`JSON.stringify((JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idT)}])||null)`));
  await a.waitFor(`!!JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idT)}]`, 120_000, 'A draws B\'s body (a puppet of the tablet player)');
  const home = await poseOf(t);

  // 2. WEAPON: the blade in hand (setup), drawn with the touch button.
  await t.cmd('equip:iron longsword:16');
  await t.waitFor(`(window.omw.state.equippedIds||"").indexOf("iron longsword") >= 0`, 15_000, 'the blade is in hand');
  await inPlay(ctx, t, 'touch controls in play');
  await t.tap(BTN('weapon'));
  if (!(await t.waitFor(`window.omw.state.stance === "weapon"`, 15_000, 'the Weapon button drew').then(() => true, () => false))) {
    if (String(await t.eval('window.omw.state.stance')) !== 'weapon') await t.tap(BTN('weapon')); // a player taps again
    await t.waitFor(`window.omw.state.stance === "weapon"`, 15_000, 'the touch Weapon button drew the blade');
  }
  ctx.log('ok: the Weapon button drew the blade');

  // 3. THE STICK: open ground (-Y from the start, s172), the thumb down and pushed to the rim (run).
  await t.cmd(`face:${Math.round(home.x)},${Math.round(home.y - 3000)},${Math.round(home.z + 100)}`);
  await ctx.sleep(800);
  const p0 = await poseOf(t), q0 = await pupOf();
  const st = await spot(t, 'omw-tc-move', 0.2, 0.62);
  await t.touchDrag(1, st, { x: st.x, y: st.y - 70 }, { steps: 6, ms: 300 });
  await ctx.sleep(3500);
  const p1 = await poseOf(t);
  assert.ok(flat(p0, p1) > 150, `the stick moved B only ${Math.round(flat(p0, p1))} u in 3.5 s`);
  const seenMove = await (async () => { const until = Date.now() + 10_000; let q; while (Date.now() < until) { q = await pupOf(); if (q && q0 && flat(q0, q) > 100) return flat(q0, q); await ctx.sleep(300); } return q && q0 ? flat(q0, q) : 0; })();
  assert.ok(seenMove > 100, `A saw B's body move only ${Math.round(seenMove)} u (the stick's walk did not reach the server)`);
  ctx.log(`ok: the stick walked B ${Math.round(flat(p0, p1))} u; A saw B's body move ${Math.round(seenMove)} u`);
  // Read while B's poses are flowing (a body standing still may send none): the drawn blade rides them.
  await a.waitFor(`(Number((JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idT)}]||{}).flags||0) & 16) === 16`, STEP,
    'A sees B\'s weapon drawn (bit 4 of B\'s relayed pose)');
  ctx.log('ok: A sees the blade the touch button drew');

  // 4. LOOK with a SECOND finger while the stick thumb stays down.
  const y0 = (await poseOf(t)).yaw, py0 = (await pupOf())?.yaw;
  const lk = await spot(t, 'omw-tc-look', 0.62, 0.4);
  await t.touchDrag(2, lk, { x: lk.x + 240, y: lk.y }, { steps: 16, ms: 1600 });
  await ctx.sleep(1500);
  const y1 = (await poseOf(t)).yaw;
  assert.ok(typeof y0 === 'number' && typeof y1 === 'number', 'no yaw in B\'s pose mirror');
  assert.ok(arc(y0, y1) > 0.3, `a 240 px look drag turned B only ${arc(y0, y1).toFixed(2)} rad`);
  assert.equal(await t.eval(MODE('game')), true, 'the second finger knocked the touch controls out of play');
  // Two fingers are independent: the stick's knob is still held under the thumb (the page's own
  // stick state), and B kept going while it turned (logged: a wall can stop a body, not a thumb).
  assert.match(String(await t.eval(`document.getElementById('omw-tc-knob').className`)), /\bon\b/, 'the stick let go when the look finger landed');
  ctx.log(`  while turning B went on ${Math.round(flat(p1, await poseOf(t)))} u`);
  await t.touchUp(2);
  const seenTurn = await (async () => { const until = Date.now() + 10_000; let q; while (Date.now() < until) { q = await pupOf(); if (q && typeof q.yaw === 'number' && typeof py0 === 'number' && arc(py0, q.yaw) > 0.3) return arc(py0, q.yaw); await ctx.sleep(300); } return q && typeof q.yaw === 'number' && typeof py0 === 'number' ? arc(py0, q.yaw) : 0; })();
  assert.ok(seenTurn > 0.3, `A saw B's body turn only ${seenTurn.toFixed(2)} rad (the look did not reach the server)`);
  ctx.log(`ok: a second finger turned B ${arc(y0, y1).toFixed(2)} rad with the stick held; A saw B's body turn ${seenTurn.toFixed(2)} rad`);

  // 5. LET GO: the thumb lifts, B stops.
  await t.touchUp(1);
  await ctx.sleep(1500);
  const s0 = await poseOf(t);
  await ctx.sleep(1500);
  const s1 = await poseOf(t);
  assert.ok(flat(s0, s1) < 40, `B kept moving ${Math.round(flat(s0, s1))} u after the thumb lifted`);
  await noLock(t, 'after the stick and the look');
  ctx.log('ok: lifting the thumb stops B');

  // 6. ATTACK, held: the swing happens on the sim peer's avatar (s67's evidence, by the touch button).
  await t.cmd(`face:${Math.round(s1.x)},${Math.round(s1.y - 3000)},${Math.round(s1.z + 60)}`); // away from A: no PvP target in the arc
  await ctx.sleep(1500);
  const wow = String(await t.eval("String(window.omw.state.clientAuthority||'')")) === 'true';
  const press0 = useLines(ctx, 'press:').length, after0 = useLines(ctx, '+0.3s:').length, release0 = useLines(ctx, 'release:').length;
  const at = await t.touchPoint(BTN('use'));
  await t.touchDown(3, at.x, at.y);
  let bitSeen = false;
  const held = Date.now();
  try {
    if (wow) {
      const until = Date.now() + STEP;
      while (!useLines(ctx, 'press:')[press0]) {
        if (Date.now() > until) throw new Error('the held touch Attack never reached the avatar on the peer (no "[mp] avatar use press:")');
        if ((Number((await pupOf())?.flags || 0) & 8) === 8) bitSeen = true;
        await ctx.sleep(250);
      }
      const until2 = Date.now() + STEP;
      while (!useLines(ctx, '+0.3s:')[after0]) { if (Date.now() > until2) throw new Error('no +0.3 s probe of the avatar\'s swing'); await ctx.sleep(250); }
      const swing = useLines(ctx, '+0.3s:')[after0];
      assert.match(swing, /attacking=true/, `the avatar is not attacking 0.3 s into the touch press: ${swing.slice(swing.indexOf('[mp]'), swing.indexOf('[mp]') + 200)}`);
    } else {
      await t.waitFor('(Number(window.omw.state.selfFlags||0) & 8) === 8', STEP, 'the authoritative stream says B\'s avatar is attacking (touch Attack held)');
    }
    while (Date.now() - held < 4000) { if ((Number((await pupOf())?.flags || 0) & 8) === 8) bitSeen = true; await ctx.sleep(250); }
  } finally {
    await t.touchUp(3);
  }
  if (wow) {
    const until = Date.now() + STEP;
    while (!useLines(ctx, 'release:')[release0]) { if (Date.now() > until) throw new Error('the avatar\'s swing never released after the finger lifted'); await ctx.sleep(250); }
  } else {
    await t.waitFor('(Number(window.omw.state.selfFlags||0) & 8) === 0', STEP, 'the attacking bit clears once the finger lifts');
  }
  ctx.log(`ok: the held Attack button swung B's avatar on the ${wow ? 'sim peer (press, attacking at +0.3 s, release)' : 'server (selfFlags bit 3 up, then down)'}; A saw the attacking bit: ${bitSeen}`);

  // 7. TALK: beside Fargoth (setup), the Use button opens the conversation; Back closes it.
  // Put the blade away, as one does to talk. A tap while the swing still plays is ignored (Lua
  // setStance: "can't be interrupted; ignore setStance"), and a player taps again (01d9ab99: one
  // tap right after the release, the blade stayed out). Talking with it out works too.
  await tapUntil(ctx, t, BTN('weapon'), `window.omw.state.stance !== "weapon"`, 'the Weapon button put the blade away')
    .catch((e) => ctx.log(`  (the blade is still out: ${e.message})`));
  await t.cmd(`snapto:${Math.round(home.x)},${Math.round(home.y)},${Math.round(home.z + 10)}`);
  await t.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}").fargoth`, 60_000, 'B sees Fargoth');
  // OT3-994: the Use button is the engine's Activate, which takes what the CROSSHAIR is on (the
  // focus ray), not the nearest NPC: moveNear's own face: leaves the view level, and a level ray
  // at the eye passes over Fargoth's head (01d9ab99: three taps 62 u from him, no lock ever
  // asked). Each try aims at his body from where he stands now, then taps.
  const DIALOGUE = `String(window.omw.state.uiMode) === 'Dialogue'`;
  // OT3-1007: AN OPEN WINDOW IS NOT A TALK WITH HIM. On 0ed264dd Use 1 (aimed at Fargoth, 59 u)
  // opened a conversation with a Seyda Neen guard: the server granted and parked c:128967:1, a
  // guard (Fargoth is c:128964:1), held until the run ended, and the wait for a grant naming
  // Fargoth timed out. Whom the window is with is the client's granted lock (talkPartner); one
  // with anybody else is closed with Back, as a player who tapped the wrong person does, and the
  // next try comes from another side. A window with no grant after 5 s stays open: the lock
  // wait below fails on it, with the mirror (a talk the server never granted is the product's).
  const lockNow = async () => { try { return JSON.parse(String(await t.eval('window.omw.state.dialogueLock||"null"'))); } catch { return null; } };
  const withHim = async (what) => {
    let lock = await lockNow(), who = talkPartner(lock, 'fargoth');
    for (const until = Date.now() + 5000; !who && Date.now() < until; ) { await ctx.sleep(250); lock = await lockNow(); who = talkPartner(lock, 'fargoth'); }
    if (who !== 'other') { ctx.log(`  ${what}${who ? '' : ` (no grant yet: dialogueLock ${JSON.stringify(lock)})`}`); return true; }
    ctx.log(`  ${what}: the conversation is with "${lock.ref}", not Fargoth (the crosshair was on them: ${JSON.stringify(await probeOf(t, String(lock.ref)))}; Fargoth ${JSON.stringify(await probeOf(t, 'fargoth'))}, B ${JSON.stringify(await poseOf(t))}): Back closes it, aim again`);
    await t.waitFor(MODE('menu'), 15_000, 'in a window the touch controls shrink to Back').catch(() => {});
    await t.tap(BTN('back'));
    await t.waitFor(`String(window.omw.state.uiMode||'none') === 'none'`, STEP, `the touch Back button closed the conversation with "${lock.ref}"`);
    return false;
  };
  let talked = false;
  for (let i = 0; i < 4 && !talked; i++) {
    await moveNear(ctx, t, 'fargoth', { reach: 140, side: i * Math.PI / 2 });
    await ctx.sleep(800);
    if (i > 0 && await t.eval(DIALOGUE)) {
      if ((talked = await withHim(`(the conversation from Use ${i} opened after its 10 s)`))) break;
    }
    await inPlay(ctx, t, 'touch controls in play');
    const aim = await aimAtBody(ctx, t, 'fargoth');
    await t.tap(BTN('activate'), 150);
    const opened = await t.waitFor(DIALOGUE, 10_000, 'the Use button opened a conversation').then(() => true, () => false);
    if (!opened) ctx.log(`  Use ${i + 1}: no conversation (aimed ${JSON.stringify(aim)}, hitZ = where the crosshair ray meets him above his feet; ${JSON.stringify(await touchWhy(t))}, Fargoth ${JSON.stringify(await probeOf(t, 'fargoth'))}, B ${JSON.stringify(await poseOf(t))})`);
    else talked = await withHim(`Use ${i + 1}: aimed ${JSON.stringify(aim)}`);
  }
  assert.ok(talked, 'four taps on Use beside Fargoth never opened a conversation with him');
  await t.waitFor(`(function(){ try { var l = JSON.parse(window.omw.state.dialogueLock||"null"); return !!l && l.granted === true && String(l.ref).toLowerCase() === 'fargoth'; } catch (e) { return false; } })()`,
    STEP, 'the server granted the conversation with Fargoth (DialogueLock)')
    .catch(async (e) => { throw new Error(`${e.message} | dialogueLock=${await t.eval('window.omw.state.dialogueLock||""')} uiMode=${await t.eval('window.omw.state.uiMode||""')}`); });
  await t.waitFor(MODE('menu'), 15_000, 'in a window the touch controls shrink to Back').catch(async (e) => { throw new Error(`${e.message} ${JSON.stringify(await touchWhy(t))}`); });
  await t.tap(BTN('back'));
  await t.waitFor(`String(window.omw.state.uiMode||'none') === 'none'`, STEP, 'the touch Back button closed the conversation');
  await inPlay(ctx, t, 'the touch controls are back in play');
  ctx.log(`ok: Use talked to Fargoth (server lock granted), Back closed it (lock now ${await t.eval('window.omw.state.dialogueLock')})`);

  // 8. SOCIAL: the button opens the page's panel (a tablet has no O), its x closes it.
  await tapUntil(ctx, t, BTN('social'), `document.getElementById('omw-social').classList.contains('show')`, 'the touch Social button opened Social');
  await ctx.sleep(800);
  await tapUntil(ctx, t, '#omw-social-close', `!document.getElementById('omw-social').classList.contains('show')`, 'a tap on Social\'s x closed it');
  await inPlay(ctx, t, 'the touch controls are back in play after Social');
  ctx.log('ok: the Social button opened Social and a tap closed it');

  // 9. CHAT from the tablet: the Chat button, a software keyboard's text (insertText: what a
  //    keyboard's suggestion strip or dictation commits) and its Enter; an Enter on the empty line closes.
  await tapUntil(ctx, t, BTN('chat'), `document.getElementById('omw-chat').classList.contains('active')`, 'the touch Chat button opened the chat');
  await t.waitFor(`document.activeElement === ${TX}`, 5000, 'the chat field has the keyboard');
  const nonce = 'tab' + Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6);
  const line = `こんにちは ${nonce}`;
  await t.cdp('Input.insertText', { text: line });
  await expectValue(t, line, 'the software keyboard\'s text is in the field');
  await t.key({ ...ENTER, text: '\r' });
  await a.waitFor(sentLine(line), STEP, `A's chat shows the tablet's line "${line}"`);
  await expectValue(t, '', 'Enter sent the tablet\'s line');
  await t.key({ ...ENTER, text: '\r' });
  await t.waitFor(`!document.getElementById('omw-chat').classList.contains('active')`, 5000, 'an Enter on the empty line closed the chat');
  await inPlay(ctx, t, 'the touch controls are back in play after chat');
  ctx.log(`ok: the tablet chatted "${line}" to A, and an Enter on the empty line closed the chat`);
  // 10. OT3-971: THE CHAT'S x. A touch player has no Esc, and the Enter above is not something a
  //     player finds: the chat opens again and a tap on its on-screen close shuts it, the press
  //     leaves the field's focus alone, and the focus goes back to the game, not to the button.
  await tapUntil(ctx, t, BTN('chat'), `document.getElementById('omw-chat').classList.contains('active')`, 'the touch Chat button opened the chat again');
  await t.waitFor(`document.activeElement === ${TX}`, 5000, 'the chat field has the keyboard again');
  const cx = JSON.parse(await t.eval(`(function(){ var b = document.getElementById('omw-chat-close'); if (!b) return 'null';
    var r = b.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return JSON.stringify({ w: r.width, h: r.height, label: b.getAttribute('aria-label'), top: !!(h && (h === b || b.contains(h))) }); })()`));
  assert.ok(cx, 'the chat has no on-screen close (#omw-chat-close)');
  assert.ok(cx.w >= 44 && cx.h >= 44, `the chat's x is ${cx.w}x${cx.h} px on the tablet, under a 44 px touch target`);
  assert.equal(cx.label, 'Close chat');
  assert.ok(cx.top, 'something covers the chat\'s x');
  await tapUntil(ctx, t, '#omw-chat-close', `!document.getElementById('omw-chat').classList.contains('active')`, 'a tap on the chat\'s x closed it');
  const after = JSON.parse(await t.eval(`JSON.stringify({ focus: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null, hold: !!window.__omwUiHold })`));
  assert.equal(after.focus, 'canvas', `the focus went to ${after.focus} after the x, not back to the game`);
  assert.equal(after.hold, false, 'the chat\'s x left an overlay hold behind');
  await inPlay(ctx, t, 'the touch controls are back in play after the chat\'s x');
  await noLock(t, 'at the end');
  ctx.log(`ok: a tap on the chat's x (${cx.w}x${cx.h}) closed it, the game has the focus; free-cursor camera turns on the tablet: ${await t.eval('(window.__omwMouse||{}).free')}`);
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  if (!ctx.startSimPeer('-2,-9')) {
    ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).');
    return;
  }
  const a = await ctx.launchClient('ime', '', BOOT);
  const fullRes = process.env.S991_TABLET_FULLRES === '1';
  const b = await ctx.launchClient('tablet', '&touchok', { ...BOOT, tablet: fullRes ? true : { maxPixels: 1280 * 720 } });
  await inWorld(ctx, a);
  await inWorld(ctx, b, { touch: true });

  await imeChat(ctx, a, b);
  await firstEsc(ctx, a);
  await tabletPlay(ctx, a, b);

  const lua = [...a.luaErrors(), ...b.luaErrors()];
  assert.equal(lua.length, 0, 'Lua errors during the run:\n' + [...new Set(lua)].slice(0, 5).join('\n'));
}
