// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 584 and 585: what a player sees when a session cannot start or ends for good. The page's own
// failure watch and its message box (play/index.html) run here against a stub page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STRINGS } from '../src/l10n';

const path = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const html = existsSync(path) ? readFileSync(path, 'utf8') : '';
const opts = html === '' ? { skip: 'play/index.html is not part of the server image' } : {};
const cut = (from: string, to: string) => {
  const i = html.indexOf(from), j = html.indexOf(to, i);
  assert.ok(i >= 0 && j > i, `found ${from}`);
  return html.slice(i, j);
};
const T = (c: string, a: Record<string, string> = {}) => (STRINGS.en[c] ?? c).replace(/\{(\w+)\}/g, (_, k: string) => a[k] ?? '');

let focused: El | null = null;
class El {
  kids: El[] = []; id = ''; className = ''; style: Record<string, string> = {}; onclick: (() => void) | null = null; own = '';
  constructor(public tag: string) {}
  get textContent(): string { return this.own + this.kids.map((k) => k.textContent).join(''); }
  set textContent(v: string) { this.own = v; this.kids = []; }
  set innerHTML(v: string) { this.own = ''; this.kids = [...v.matchAll(/<(\w+)[^>]*>([^<]*)<\/\1>/g)].map((m) => { const e = new El(m[1]!); e.own = m[2]!; return e; }); }
  querySelector(t: string): El | null { for (const k of this.kids) { if (k.tag === t) return k; const d = k.querySelector(t); if (d) return d; } return null; }
  all(t: string): El[] { return [...(this.tag === t ? [this] : []), ...this.kids.flatMap((k) => k.all(t))]; }
  appendChild(e: El) { this.kids.push(e); return e; }
  setAttribute() {} focus() { focused = this; }
}

/** One page load of engine `ver`; `store` is the tab's sessionStorage, kept across reloads. */
function page(ver: string, store: Map<string, string>) {
  const body = new El('body'), did: string[] = [];
  const state: Record<string, string> = {};
  let tick = () => {};
  const find = (e: El, id: string): El | null => (e.id === id ? e : e.kids.reduce<El | null>((a, k) => a ?? find(k, id), null));
  const window: Record<string, any> = { omw: { state }, OMW_L10N: { render: (m: { code: string; text: string }) => T(m.code) || m.text },
    __omwExitToLauncher: (u: string) => did.push('leave ' + u), Module: {} };
  const code = cut('function mpErrorCode(', '// OT3-1492 ENGINE WATCH: BEGIN') + '\nfunction omwEngineWatch(){}\n'
    + cut('(function(){\n               var handled = false;', '// Content chain:');
  new Function('window', 'document', 'sessionStorage', 'location', 'Module', 'killEngine', 'T', '__ENGINE_VER', 'setInterval', 'console', 'append', code)(
    window, { getElementById: (id: string) => find(body, id), createElement: (t: string) => new El(t), body },
    { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    { reload: () => did.push('reload') }, window.Module, () => did.push('stop'), T, ver, (f: () => void) => { tick = f; }, { log: () => {} }, () => {});
  /** The session ends the way global.lua says it: the code, its sentence and the server's detail. */
  const fail = (c: string, detail = '') => {
    state.lastError = `${c} ${detail}`; state.netfailMsg = JSON.stringify({ code: 'cl.fail.' + c, text: 'x', ...(detail ? { detail } : {}) }); state.state = 'Failed'; tick();
  };
  const box = () => find(body, 'mp-error-modal');
  return { did, fail, join: () => { state.state = 'Joined'; tick(); }, box,
    title: () => box()?.all('h2')[0]?.textContent ?? '', says: () => box()?.all('p')[0]?.textContent ?? '', buttons: () => box()?.all('button') ?? [] };
}

test('584: a page from before an update reloads itself, once for each version', opts, () => {
  const tab = new Map<string, string>();
  const old = page('aaaaaaaaaaaa', tab);
  old.join();
  old.fail('BAD_ENGINE', "engine hash aaaaaaaaaaaa differs from session's bbbbbbbbbbbb");
  assert.deepEqual(old.did, ['reload'], 'nothing for the player to read or press');
  assert.equal(old.box(), null);
  // The reload brought the new game: it joins, and the next update works the same way.
  const next = page('bbbbbbbbbbbb', tab);
  next.join();
  next.fail('BAD_ENGINE', '');
  assert.deepEqual(next.did, ['reload']);
});

test('584: when the reload brings the same version back, it stops there and says what to do', opts, () => {
  const tab = new Map<string, string>();
  page('aaaaaaaaaaaa', tab).fail('BAD_ENGINE', 'engine hash a differs');
  const again = page('aaaaaaaaaaaa', tab);
  again.fail('BAD_ENGINE', 'engine hash a differs');
  assert.ok(!again.did.includes('reload'), 'no reload loop');
  assert.match(again.says(), /updated/i);
  assert.equal(again.buttons()[0]!.textContent, 'Reload');
});

test('585: every failure says what happened and what to do, in plain words', opts, () => {
  const reload = ['BAD_PROTO', 'RATE', 'CLIENT_ERROR', 'UNREACHABLE', 'SHUTDOWN'];
  for (const c of ['AUTH_FAILED', 'BANNED', 'KICKED', 'SUPERSEDED', 'TEST_BUILD', ...reload]) {
    const p = page('a', new Map([['opentes3-mp-session', '{}']]));
    p.fail(c, 'resume token expired or unknown');
    const s = p.says();
    assert.match(s, /^[A-Z].*\.$/s, `${c}: a sentence, not a fragment: "${s}"`);
    if (c !== 'BANNED' && c !== 'KICKED') assert.doesNotMatch(s, /protocol|token|hash|client|build|flood|logged/i, `${c}: internal words`);
    assert.equal(p.buttons()[0]!.textContent, reload.includes(c) ? 'Reload' : 'Back to your characters', c);
    assert.equal(p.buttons().length, reload.includes(c) ? 2 : 1, c);
  }
});

test('2831: too many games from one address is named, and a box that says Reload has the button', opts, () => {
  const p = page('a', new Map());
  p.fail('IP_CAP', 'too many connections from your address');
  assert.match(p.says(), /Too many games are open from your internet address.*Close one of them, then reload\.$/);
  for (const c of ['IP_CAP', 'REDIRECT', 'A_NEW_CODE']) {
    const q = page('a', new Map()); q.fail(c, 'x');
    assert.match(q.says(), /reload/i, c); assert.equal(q.buttons()[0]!.textContent, 'Reload', c);
  }
});

test('585: a reason meant for the player is kept, as text', opts, () => {
  const p = page('a', new Map());
  p.join();
  p.fail('KICKED', 'Disconnected after 30 minutes idle. Log in again any time.');
  assert.equal(p.title(), 'Disconnected');
  assert.match(p.says(), /Disconnected after 30 minutes idle\. Log in again any time\.$/);
  const b = page('a', new Map());
  b.fail('BANNED', 'account banned: <b>x</b>');
  assert.match(b.says(), /<b>x<\/b>/, 'a typed reason is shown, never run as markup');
});

test('585: a player who was in the world reads "Disconnected", not "can\'t join"', opts, () => {
  const p = page('a', new Map());
  p.join();
  p.fail('UNREACHABLE', 'could not reach the server');
  assert.equal(p.title(), 'Disconnected');
  const q = page('a', new Map());
  q.fail('UNREACHABLE', 'could not reach the server');
  assert.notEqual(q.title(), 'Disconnected');
});

test('1942: the box takes the focus, so a player without a mouse and a screen reader have the way on', opts, () => {
  const p = page('a', new Map());
  p.join(); p.fail('KICKED', 'idle');
  assert.ok(focused && p.buttons()[0] === focused, 'its first button');
});
