// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-763 told the multiplayer keys three ways after the one-time unlock tour: a creation toast,
// a corner reminder above the HUD bars ("Enter chat", "O social") that faded once both keys were
// used, and a Controls window behind a button in Social's header. OT3-1033: the maintainer had the
// reminder and the Controls window removed ("JUST NO", "AGAIN no remove that dude"); the reminder
// had come back once before, so this file fails if either does, on the page, in the string table
// or in the client Lua. The creation toast stays (the CGNOTE block, executed here), and so does
// the maintainer's call that the page puts nothing in the top-right corner (the connection indicator that sat there went in OT3-1036).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { STRINGS } from '../src/l10n';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const luaDir = new URL('../../openmw/files/data/scripts/mp/', import.meta.url);
const luaOpts = existsSync(luaDir) ? {} : { skip: 'the client Lua is not part of the server image' };

test('OT3-1033: no corner key reminder on the page (the "Enter chat · O social" tile above the health bar)', opts, () => {
  for (const s of ['omw-keyhint', 'keyHint', 'KeyHint', 'KEYHINT', 'opentes3-mp-keyhint', 'hudPartyBox', 'page.keys.hint_']) {
    assert.ok(!html.includes(s), `the page still has ${s}`);
  }
  // Whatever it is called next time: no fixed element is put bottom left above the HUD bars.
  srcNoMatch(html, /left:\s*\d+px;\s*bottom:\s*calc\([^)]*--omw-hud-reserve-b/, 'a fixed element above the HUD bars, bottom left');
  // And no page code writes the two keys side by side as a reminder.
  srcNoMatch(html, /keyCap\('Enter'\)[^\n]*(chat|hint)[^\n]*keyCap\('O'\)[^\n]*social/i, 'Enter and O named together outside the creation toast');
  const enter = [...html.matchAll(/keyCap\('Enter'\)/g)].length;
  assert.equal(enter, 1, 'the creation toast is the only place the page draws an Enter key cap');
});

test('OT3-1033: no Controls button in Social and no Controls window', opts, () => {
  for (const s of ['omw-keys', 'omw-social-keys', '__omwOpenControls', 'openKeys', 'closeKeys', 'OMW_CONTROLS', 'page.keys.open', 'page.keys.title']) {
    assert.ok(!html.includes(s), `the page still has ${s}`);
  }
  // Social's header: the title, the availability selector and the close button, nothing else.
  const hd = /<div id="omw-social"[^>]*>\s*<div class="panel">\s*<div class="hd">([\s\S]*?)\n {2}<\/div>/.exec(html);
  assert.ok(hd, "Social's header");
  const buttons = [...hd[1]!.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(buttons.length, 1, `one button in Social's header: ${buttons.join(' ')}`);
  srcMatch(buttons[0]!, /id="omw-social-close"/);
  srcNoMatch(hd[1]!, />\s*Controls\s*</);
  // Escape, the Tab trap and the click shield list no keys window.
  srcMatch(html, /var order = \['tour', 'chat', 'social'\];/);
  srcMatch(html, /var ids = \['omw-ask', 'omw-tour', 'omw-social'\];/);
  srcMatch(html, /var OVERLAYS = '#omw-social, #omw-chat, #omw-uname, #omw-tour, #omw-ask';/);
});

test('OT3-1033: the string table and the client Lua carry neither', luaOpts, () => {
  const en = STRINGS.en as Record<string, string>;
  const keys = Object.keys(en).filter((k) => k.startsWith('page.keys.'));
  assert.deepEqual(keys, ['page.keys.cg_line'], 'only the creation toast\'s line is left of page.keys.*');
  for (const v of Object.values(en)) srcNoMatch(v, /Enter chat|O social|Show the tour again/, v);
  for (const f of readdirSync(luaDir).filter((n) => n.endsWith('.lua'))) {
    const src = readFileSync(new URL(f, luaDir), 'utf8');
    srcNoMatch(src, /hudPartyBox|page\.keys\.(?!cg_line)|Enter chat|O social/, `${f} draws or feeds a key reminder`);
  }
});

type CgBlock = { due(s: { ready?: boolean; joined?: boolean }): boolean };
function cgBlock(): CgBlock {
  const m = /\/\*CGNOTE\*\/([\s\S]*?)\/\*END CGNOTE\*\//.exec(html);
  assert.ok(m, 'CGNOTE block present');
  return new Function(`${m[1]}; return { due: omwCgNoteDue };`)() as CgBlock;
}

test('the creation toast: in the world before the character exists; its line names Enter and O', opts, () => {
  const b = cgBlock();
  assert.equal(b.due({ ready: false, joined: true }), true);
  assert.equal(b.due({ ready: false, joined: false }), false, 'not over the boot screen');
  assert.equal(b.due({ ready: true, joined: true }), false);
  const line = STRINGS.en['page.keys.cg_line'] as string;
  srcMatch(line, /\{chat\}/); srcMatch(line, /\{social\}/); srcMatch(line, /Census office/);
  // finding 035: the Social key named is the one bound (O when unchanged or not yet mirrored).
  srcMatch(html, /pageT\('page\.keys\.cg_line', \{ chat: keyCap\('Enter'\), social: keyCap\(omwKeyLabel\(omwSdlKeyCode\(\(mpState\(\) \|\| \{\}\)\.socialKey\)\) \|\| 'O'\) \}\)/);
  srcMatch(html, /cgNoteTick\(ready, \(m\.state \|\| ''\) === 'Joined'\); \/\/ OT3-763/, 'the mirror poll drives it');
  srcMatch(html, /<div id="omw-cgnote" role="status" aria-live="polite"><\/div>/);
  srcMatch(html, /if \(act === 'locked'\)\{ showCgNote\(\); return; \}/, 'Enter or O before the unlock says why');
});

test('2837: a server line in creation is shown, and Enter does not open a chat with nobody to answer', opts, () => {
  const body = /function whisperIn\(answer\)\{([\s\S]*?)\n  \}/.exec(html);
  assert.ok(body);
  const ask = (line: object, answer?: boolean): boolean =>
    new Function('chatReady', 'chatLines', 'answer', body[1]!)(false, () => [line], answer) as boolean;
  const server = { channel: 'whisper', text: 'refused' }, friend = { channel: 'whisper', from: 'Ann', text: 'hi' };
  assert.deepEqual([ask(server), ask(server, true)], [true, false]);
  assert.deepEqual([ask(friend), ask(friend, true)], [true, true]);
  assert.equal(ask({ channel: 'whisper', to: 'Ann', text: 'hi' }, true), false, 'our own');
  srcMatch(html, /whisperIn: !ready && whisperIn\(true\),/);
});

test('nothing of the page in the top-right corner (maintainer, OT3-763; the indicator there is gone, OT3-1036)', opts, () => {
  srcNoMatch(html, /cgBtn/, 'the Friends button is gone');
  srcNoMatch(html, /'Friends and whispers'/);
  // The single-player Download save button is the only page element pinned top right, and
  // multiplayer never shows it (window.__omwSpSource).
  const pinned = [...html.matchAll(/position:\s*fixed;\s*top:\s*\d+px;\s*right:\s*\d+px/g)].map((m) => html.slice(Math.max(0, m.index! - 400), m.index!));
  assert.equal(pinned.length, 1, 'one fixed top-right element in the page');
  srcMatch(pinned[0]!, /sp-dl-save/);
  const toast = /#omw-cgnote\{[^}]*\}/.exec(html)?.[0] ?? '';
  srcMatch(toast, /left:12px; top:12px;/, 'the creation toast sits top left');
  srcNoMatch(toast, /gradient/, 'flat: no gradients');
  // A whisper a friend sends in creation still comes on screen.
  srcMatch(html, /var show = \(chatReady \|\| chatOpen \|\| whisperIn\(\)\) && !chatHidden\(\);/);
});

// OT3-860 (s910 failed both tries in a sweep on a client at about 1 fps).
test('a key the page handles never reaches the engine: no late openSocial echo toggles Social twice', opts, () => {
  // The chat/social branch of the keydown shield: the engine (SDL, the same node, registered
  // later) must not see the O the page just acted on, or its A_Social echo, landing after the
  // 800 ms window, toggles Social again.
  const m = /if \(act !== 'chat' && act !== 'social'\) return;([\s\S]*?)if \(act === 'chat'\)\{/.exec(html);
  assert.ok(m, 'the chat/social branch of the key handler');
  srcMatch(m[1] ?? '', /e\.preventDefault\(\); e\.stopImmediatePropagation\(\); suppressSignals\(\);/);
  srcNoMatch(m[1] ?? '', /e\.stopPropagation\(\)/, 'stopPropagation alone lets SDL on the same node see the key');
});

test('a dialog\'s deferred first focus does not scroll it (a late timer moved a button from under the click)', opts, () => {
  const m = /\/\*A11YDIALOG\*\/([\s\S]*?)\/\*END A11YDIALOG\*\//.exec(html);
  assert.ok(m);
  const calls: unknown[] = [];
  const x = { offsetParent: {}, getAttribute: () => null, focus(o?: unknown) { calls.push(o); } };
  const dlg = { classList: { contains: () => true }, querySelectorAll: () => [x], contains: () => false };
  const timers: (() => void)[] = [];
  const fakeDoc = { getElementById: () => null, activeElement: undefined, body: {}, contains: () => true };
  const { focusDialog } = new Function('document', 'setTimeout', `${m[1]}; return { focusDialog };`)(
    fakeDoc, (f: () => void) => { timers.push(f); return 0; }) as { focusDialog(d: object): void };
  focusDialog(dlg);
  assert.equal(calls.length, 0, 'deferred');
  timers.forEach((f) => f());
  assert.deepEqual(calls, [{ preventScroll: true }]);
});

test('OT3-932: a duel challenge says where to accept it', () => {
  const en = STRINGS.en as Record<string, string>;
  srcMatch(en['srv.pvp.challenged_by']!, /Social \(O\)/, 'the challenge says the row is in Social');
  srcMatch(en['srv.pvp.challenged_by']!, /challenges you to a duel/, 'the words s370/s650 wait for are kept');
});
