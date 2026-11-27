// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-763: where play/index.html tells the multiplayer keys after the one-time unlock tour: the
// creation toast, the corner reminder that fades once Enter and O have been used, and the
// Controls window (Social's header) with the tour on replay. Executes the page's KEYHINT block;
// the rest is asserted on the source. Also the maintainer's call that the top-right corner is the
// connection indicator's alone (no Friends button).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { STRINGS } from '../src/l10n';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

type Used = { chat: boolean; social: boolean };
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
type View = { creation: boolean; hint: boolean; chat: boolean; social: boolean };
type Block = {
  load(s: Store | null): Used; use(s: Store | null, u: Used, act: string): Used; reset(s: Store | null): Used;
  view(s: { ready?: boolean; joined?: boolean; netHold?: boolean; used?: Used }): View;
  controls: { k: string[]; d: string }[]; KEY: string;
};
function block(): Block {
  const m = /\/\*KEYHINT\*\/([\s\S]*?)\/\*END KEYHINT\*\//.exec(html);
  assert.ok(m, 'KEYHINT block present');
  return new Function(`${m[1]}; return { load: omwKeyHintLoad, use: omwKeyHintUse, reset: omwKeyHintReset, view: omwKeyHintView, controls: OMW_CONTROLS, KEY: OMW_KEYHINT_KEY };`)() as Block;
}
function memStore(): Store & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } };
}
const broken: Store = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };

test('the reminder: shown after the unlock until each key has been used, remembered per browser', opts, () => {
  const b = block();
  const st = memStore();
  let u = b.load(st);
  assert.deepEqual(u, { chat: false, social: false });
  let v = b.view({ ready: true, joined: true, used: u });
  assert.deepEqual(v, { creation: false, hint: true, chat: true, social: true });
  assert.equal(b.view({ ready: false, joined: true, used: u }).hint, false, 'never before the unlock');
  assert.equal(b.view({ ready: true, netHold: true, used: u }).hint, false, 'not behind Reconnecting');
  u = b.use(st, u, 'social');
  v = b.view({ ready: true, used: u });
  assert.deepEqual([v.hint, v.chat, v.social], [true, true, false], 'O used: only Enter is named');
  u = b.use(st, u, 'chat');
  assert.equal(b.view({ ready: true, used: u }).hint, false, 'both used: it fades');
  assert.deepEqual(b.load(st), { chat: true, social: true }, 'a reload remembers it');
  assert.equal(b.use(st, u, 'giveup'), u, 'other actions do not count');
  u = b.reset(st);
  assert.equal(st.m.has(b.KEY), false, 'Controls clears it');
  assert.equal(b.view({ ready: true, used: u }).hint, true, 'and the reminder is back');
});

test('the reminder works with storage that throws (private mode, blocked site data)', opts, () => {
  const b = block();
  let u = b.load(broken);
  assert.deepEqual(u, { chat: false, social: false });
  u = b.use(broken, u, 'chat'); u = b.use(broken, u, 'social');
  assert.equal(b.view({ ready: true, used: u }).hint, false, 'the state holds for this page');
  assert.deepEqual(b.load(null), { chat: false, social: false }, 'no storage at all');
  assert.deepEqual(b.reset(null), { chat: false, social: false });
  const junk = memStore(); junk.setItem(b.KEY, '{not json');
  assert.deepEqual(b.load(junk), { chat: false, social: false });
});

test('the creation toast: in the world before the character exists; its line names Enter and O', opts, () => {
  const b = block();
  assert.equal(b.view({ ready: false, joined: true }).creation, true);
  assert.equal(b.view({ ready: false, joined: false }).creation, false, 'not over the boot screen');
  assert.equal(b.view({ ready: true, joined: true }).creation, false);
  const line = STRINGS.en['page.keys.cg_line'] as string;
  assert.match(line, /\{chat\}/); assert.match(line, /\{social\}/); assert.match(line, /Census office/);
  assert.match(html, /pageT\('page\.keys\.cg_line', \{ chat: keyCap\('Enter'\), social: keyCap\('O'\) \}\)/);
  assert.match(html, /keyHintTick\(ready, \(m\.state \|\| ''\) === 'Joined'\); \/\/ OT3-763/, 'the mirror poll drives it');
  assert.match(html, /<div id="omw-cgnote" role="status" aria-live="polite"><\/div>/);
});

test('Controls lists every multiplayer key, all text through page.* codes', opts, () => {
  const b = block();
  const keys = b.controls.flatMap((r) => r.k);
  for (const k of ['Enter', 'Tab', '/r', '/stuck', 'O', 'Y', 'N', 'page.keys.k_activate', 'G', 'H', 'T', 'Esc']) assert.ok(keys.includes(k), k);
  const en = STRINGS.en as Record<string, string>;
  for (const r of b.controls) {
    assert.ok(typeof en[r.d] === 'string', `${r.d} is in en.json`);
    for (const k of r.k) if (k.startsWith('page.')) assert.ok(typeof en[k] === 'string', `${k} is in en.json`);
  }
  for (const c of ['page.keys.title', 'page.keys.kicker', 'page.keys.note', 'page.keys.tour', 'page.keys.ok', 'page.keys.close',
    'page.keys.open', 'page.keys.open_aria', 'page.keys.hint_chat', 'page.keys.hint_social']) {
    assert.ok(typeof en[c] === 'string', c);
    assert.ok(html.includes(`'${c}'`), `${c} is used by the page`);
  }
});

test('the Controls window: a named modal dialog, reachable from Social, closed by Escape, replays the tour', opts, () => {
  const tag = /<div id="omw-keys"[^>]*>/.exec(html)?.[0] ?? '';
  assert.match(tag, /role="dialog"/); assert.match(tag, /aria-modal="true"/); assert.match(tag, /aria-labelledby="omw-keys-title"/);
  assert.match(html, /<button type="button" class="btn" id="omw-social-keys"><\/button>\s*<button class="x" id="omw-social-close"/, 'in the Social header');
  assert.match(html, /skBtn\.addEventListener\('click', openKeys\);/);
  assert.match(html, /var ids = \['omw-ask', 'omw-keys', 'omw-tour', 'omw-social'\];/, 'Tab is trapped in it');
  assert.match(html, /var OVERLAYS = '[^']*#omw-keys';/, 'clicks in it never reach the game');
  // OT3-775: Escape closes the overlay opened last (omwEscTop over escStack), the keys window among them.
  assert.match(html, /keys: keysEl\.classList\.contains\('show'\),/);
  assert.match(html, /else if \(escTop === 'keys'\)\{ e\.preventDefault\(\); e\.stopPropagation\(\); closeKeys\(\); \}/);
  assert.match(html, /closeKeys\(\); tourShown\.unlocked = false; openTour\('unlocked'\);/, 'Show the tour again');
  assert.match(html, /keyHintUsed = omwKeyHintReset\(keyStore\(\)\); keyHintLast = null;/, 'and the reminder comes back');
  assert.match(html, /if \(ready\) keyHintMark\(act\);/, 'a key the page routes counts as used');
});

test('the top-right corner is the connection indicator\'s alone (maintainer, OT3-763)', opts, () => {
  assert.doesNotMatch(html, /cgBtn/, 'the Friends button is gone');
  assert.doesNotMatch(html, /'Friends and whispers'/);
  // The single-player Download save button is the only page element pinned top right, and
  // multiplayer never shows it (window.__omwSpSource).
  const pinned = [...html.matchAll(/position:\s*fixed;\s*top:\s*\d+px;\s*right:\s*\d+px/g)].map((m) => html.slice(Math.max(0, m.index! - 400), m.index!));
  assert.equal(pinned.length, 1, 'one fixed top-right element in the page');
  assert.match(pinned[0]!, /sp-dl-save/);
  const css = /#omw-keyhint\{[^}]*\}/.exec(html)?.[0] ?? '';
  assert.match(css, /left:12px; bottom:/, 'the reminder sits bottom left');
  const toast = /#omw-cgnote\{[^}]*\}/.exec(html)?.[0] ?? '';
  assert.match(toast, /left:12px; top:12px;/, 'the creation toast sits top left');
  assert.doesNotMatch(css + toast, /gradient/, 'flat: no gradients');
  // A whisper a friend sends in creation still comes on screen.
  assert.match(html, /var show = \(chatReady \|\| chatOpen \|\| whisperIn\(\)\) && !chatHidden\(\);/);
});

// OT3-860 (s910 failed both tries in a sweep on a client at about 1 fps).
test('a key the page handles never reaches the engine: no late openSocial echo counts as a second O', opts, () => {
  // The chat/social branch of the keydown shield: the engine (SDL, the same node, registered
  // later) must not see the O the page just acted on, or its A_Social echo, landing after the
  // 800 ms window, toggles Social again and marks O used after Controls reset the reminder.
  const m = /if \(act !== 'chat' && act !== 'social'\) return;([\s\S]*?)if \(act === 'chat'\)\{/.exec(html);
  assert.ok(m, 'the chat/social branch of the key handler');
  assert.match(m[1] ?? '', /e\.preventDefault\(\); e\.stopImmediatePropagation\(\); suppressSignals\(\);/);
  assert.doesNotMatch(m[1] ?? '', /e\.stopPropagation\(\)/, 'stopPropagation alone lets SDL on the same node see the key');
});

test('a dialog\'s deferred first focus does not scroll it (a late timer moved "Show the tour again" from under the click)', opts, () => {
  const m = /\/\*A11YDIALOG\*\/([\s\S]*?)\/\*END A11YDIALOG\*\//.exec(html);
  assert.ok(m);
  const calls: unknown[] = [];
  const x = { offsetParent: {}, getAttribute: () => null, focus(o?: unknown) { calls.push(o); } };
  const keys = { classList: { contains: () => true }, querySelectorAll: () => [x], contains: () => false };
  const timers: (() => void)[] = [];
  const fakeDoc = { getElementById: () => null, activeElement: undefined, body: {}, contains: () => true };
  const { focusDialog } = new Function('document', 'setTimeout', `${m[1]}; return { focusDialog };`)(
    fakeDoc, (f: () => void) => { timers.push(f); return 0; }) as { focusDialog(d: object): void };
  focusDialog(keys);
  assert.equal(calls.length, 0, 'deferred');
  timers.forEach((f) => f());
  assert.deepEqual(calls, [{ preventScroll: true }]);
});

test('OT3-932: a control is told with its key: Activate is Space, and a duel challenge says where to accept it', () => {
  const en = STRINGS.en as Record<string, string>;
  assert.match(en['page.keys.k_activate']!, /Space/, 'the Controls window names the default Activate key');
  assert.match(en['srv.pvp.challenged_by']!, /Social \(O\)/, 'the challenge says the row is in Social');
  assert.match(en['srv.pvp.challenged_by']!, /challenges you to a duel/, 'the words s370/s650 wait for are kept');
});
