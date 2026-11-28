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
// NOT PROVEN HERE: Firefox (the harness drives Chrome only, over CDP); an operating-system IME's
// own candidate window (the composition is the renderer's, fed by CDP, not by ibus/MS-IME).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IME_KEYS, imeTyping, letterKey } from '../harness-input.mjs';
import { focus } from './_realfight.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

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

/** In the world, overlays unlocked, no tour over the game. */
async function inWorld(ctx, c) {
  await c.waitFor(`(function(){ var l = document.getElementById('loading'); return !l || l.style.display === 'none' || l.classList.contains('hide'); })()`,
    120_000, `${c.name}: the boot loading screen cleared`);
  await c.waitFor(`window.omw.state.chargenDone === '1'`, 120_000, `${c.name}: the character exists`);
  await c.waitFor(`document.getElementById('omw-chat').style.display !== 'none'`, STEP, `${c.name}: the overlay unlocked multiplayer (hotkeys live)`);
  await ctx.sleep(1500); // the 'unlocked' tour opens on the poll tick after
  await c.dismissTour(3000).catch(() => {});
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
  const b = await ctx.launchClient('reader', '', BOOT);
  for (const c of [a, b]) await inWorld(ctx, c);

  await imeChat(ctx, a, b);
  await firstEsc(ctx, a);

  const lua = [...a.luaErrors(), ...b.luaErrors()];
  assert.equal(lua.length, 0, 'Lua errors during the run:\n' + [...new Set(lua)].slice(0, 5).join('\n'));
}
