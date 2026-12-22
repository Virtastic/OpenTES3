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

class El {
  kids: El[] = []; id = ''; className = ''; style: Record<string, string> = {}; onclick: (() => void) | null = null; own = '';
  constructor(public tag: string) {}
  get textContent(): string { return this.own + this.kids.map((k) => k.textContent).join(''); }
  set textContent(v: string) { this.own = v; this.kids = []; }
  set innerHTML(v: string) { this.own = ''; this.kids = [...v.matchAll(/<(\w+)[^>]*>([^<]*)<\/\1>/g)].map((m) => { const e = new El(m[1]!); e.own = m[2]!; return e; }); }
  querySelector(t: string): El | null { for (const k of this.kids) { if (k.tag === t) return k; const d = k.querySelector(t); if (d) return d; } return null; }
  all(t: string): El[] { return [...(this.tag === t ? [this] : []), ...this.kids.flatMap((k) => k.all(t))]; }
  appendChild(e: El) { this.kids.push(e); return e; }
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
