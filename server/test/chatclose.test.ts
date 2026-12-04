// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-971: on a touch screen the chat had no on-screen close. closeChat() ran only from Esc, an
// Enter on an empty line, a session reset or the engine's openChat toggle; a tablet has no Esc, the
// touch controls are hidden while chat is open and the canvas takes no pointer. The chat's input
// row now has an x: a tap/click closes it, Enter/Space on it closes it, its press does not move the
// focus, and closing hands the focus back to the game canvas. Executes the page's own code.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const block = () => {
  const m = /\/\*CHATCLOSE\*\/([\s\S]*?)\/\*END CHATCLOSE\*\//.exec(html);
  assert.ok(m, 'the CHATCLOSE block is in the page (the chat had no close of its own)');
  return m[1]!;
};

test('the chat has an on-screen close: a labelled button in its input row, touch-sized on a coarse pointer', opts, () => {
  const chat = /<div id="omw-chat"[\s\S]*?<div class="hint">/.exec(html)?.[0] ?? '';
  const r2 = /<div class="r2">([\s\S]*?)<\/div>/.exec(chat)?.[1] ?? '';
  const btn = /<button[^>]*id="omw-chat-close"[^>]*>/.exec(r2)?.[0];
  assert.ok(btn, 'a close button in the chat\'s input row');
  srcMatch(btn!, /type="button"/);
  srcMatch(btn!, /aria-label="Close chat"/, 'an accessible name');
  srcMatch(html, /#omw-chat button\.cx\{[^}]*width:32px; height:32px;/);
  srcMatch(html, /@media \(any-pointer:coarse\)\{ #omw-chat button\.cx\{ width:44px; height:44px;/, '44px on a touch screen');
  srcMatch(html, /#omw-chat \.bar\{ display:none;/, 'hidden with the bar while the chat is shut');
});

test('omwChatCloseKey: Enter, Space or NumpadEnter, never mid-composition', opts, () => {
  const k = new Function(`${block()}; return omwChatCloseKey;`)() as (e: unknown) => boolean;
  assert.equal(k({ key: 'Enter' }), true);
  assert.equal(k({ key: ' ' }), true);
  assert.equal(k({ key: 'Enter', code: 'NumpadEnter' }), true);
  assert.equal(k({ key: 'a' }), false);
  assert.equal(k({ key: 'Tab' }), false);
  assert.equal(k({ key: 'Enter', isComposing: true }), false);
  assert.equal(k({ key: 'Enter', keyCode: 229 }), false);
  assert.equal(k(null), false);
});

test('omwChatClosePress matches the close and what is inside it only', opts, () => {
  const p = new Function(`${block()}; return omwChatClosePress;`)() as (t: unknown) => boolean;
  assert.equal(p({ closest: (s: string) => (s === '#omw-chat-close' ? {} : null) }), true);
  assert.equal(p({ closest: () => null }), false, 'the field, a channel tab');
  assert.equal(p(null), false);
});

/** closeChat as the page has it, the close's wiring, with the DOM stubbed. */
function chatPage() {
  const closeFn = /(function closeChat\(\)\{[\s\S]*?uiHold\(false\); \})/.exec(html)?.[1];
  assert.ok(closeFn, 'closeChat found');
  const wiring = /(var chatCloseBtn = document\.getElementById\('omw-chat-close'\);[\s\S]*?\}\);)\n/.exec(html)?.[1];
  assert.ok(wiring, 'the close\'s click wiring');
  const log: string[] = [];
  const listeners: Record<string, (e: unknown) => void> = {};
  const btn = { addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f; } };
  const doc = { getElementById: (id: string) => (id === 'omw-chat-close' ? btn : null) };
  const chatEl = { style: { display: '' }, classList: { remove: (c: string) => log.push('remove:' + c) } };
  const tx = { blur: () => log.push('tx.blur') };
  const canvasEl = { focus: (o: { preventScroll?: boolean }) => log.push('canvas.focus' + (o && o.preventScroll ? ':noscroll' : '')) };
  const api = new Function('document', 'chatEl', 'tx', 'canvasEl', 'log', `
    var chatOpen = true, chatReady = true;
    function escDrop(n){ log.push('escDrop:' + n); }
    function renderFeed(){}
    function uiHold(on){ log.push('uiHold:' + on); }
    function suppressSignals(){ log.push('suppress'); }
    ${closeFn}
    ${block()}
    ${wiring}
    return { isOpen: function(){ return chatOpen; }, btn: chatCloseBtn };`)(doc, chatEl, tx, canvasEl, log) as { isOpen(): boolean; btn: unknown };
  return { api, log, listeners };
}

test('a tap on the close shuts the chat, gives the touch controls back and hands the focus to the game', opts, () => {
  const { api, log, listeners } = chatPage();
  assert.equal(typeof listeners['click'], 'function', 'the close listens for click (a tap is one)');
  let prevented = false;
  listeners['click']!({ preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(api.isOpen(), false, 'the chat is shut');
  assert.ok(prevented);
  assert.deepEqual(log, ['suppress', 'escDrop:chat', 'remove:active', 'tx.blur', 'uiHold:false', 'canvas.focus:noscroll'],
    'closed the way Esc closes it (uiHold(false): canvas pointer and touch controls back), THEN the canvas has the focus');
  log.length = 0;
  listeners['click']!({ preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(log, ['suppress', 'canvas.focus:noscroll'], 'a second tap closes nothing twice (uiHold is not released again)');
});

test('the wiring: the press keeps the focus, Enter/Space on the close closes before the key route takes it', opts, () => {
  const shield = /\['pointerdown','mousedown','pointerup','mouseup'\]\.forEach\(function\(type\)\{[\s\S]*?\n  \}\);/.exec(html)?.[0] ?? '';
  srcMatch(shield, /if \(\(type === 'pointerdown' \|\| type === 'mousedown'\) && omwChatClosePress\(e\.target\)\) e\.preventDefault\(\);/,
    'the overlay shield withholds the press\'s default (focus) on the close');
  const h = html.indexOf("window.addEventListener('keydown', function(e){\n    // OT3-929");
  assert.ok(h > 0, 'the overlay key handler');
  const esc = html.indexOf("else if (escTop === 'social')", h);
  const mine = html.indexOf('if (chatOpen && e.target === chatCloseBtn && omwChatCloseKey(e)){', h);
  const typing = html.indexOf('    if (typing(e)){', h);
  const route = html.indexOf('var act = omwKeyRoute(e,', h);
  assert.ok(esc > 0 && mine > esc && mine < typing && typing < route, 'after Esc, before the field shield and the Enter-opens-chat route');
  srcMatch(html.slice(mine, mine + 200), /e\.preventDefault\(\); e\.stopImmediatePropagation\(\); suppressSignals\(\); omwChatCloseTo\(closeChat, canvasEl\); return;/);
  srcMatch(html, /Esc or &times; close/, 'the hint names the x');
});
