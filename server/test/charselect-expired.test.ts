// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 583: A SIGN-IN THAT RAN OUT LOOKED LIKE LOST CHARACTERS. A sign-in lasts 24 hours. After that
// /auth/characters answers 401, and the character screen read any answer without a list as "this account
// has no characters": the list was empty but for "New character", it tried to make one, and the only
// words were the server's own code, "sign_in_first". The screen's own function is run here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const path = join(import.meta.dirname, '..', '..', 'play', 'launcher.html');
const html = existsSync(path) ? readFileSync(path, 'utf8') : '';
const opts = html === '' ? { skip: 'play/launcher.html is not part of the server image' } : {};
const cut = (from: string, to: string) => {
  const i = html.indexOf(from), j = html.indexOf(to, i);
  assert.ok(i >= 0 && j > i, `found ${from}`);
  return html.slice(i, j);
};
const ASK = html === '' ? '' : cut('function ask(', '/*BACKTODOOR*/'); // the time limit (finding 1713)

class El {
  children: El[] = []; attrs: Record<string, string> = {}; className = ''; disabled = false; title = ''; tabIndex = 0; type = '';
  onclick: ((e?: unknown) => unknown) | null = null; onfocus: unknown; ondblclick: unknown; onkeydown: unknown;
  private text = ''; private inner = new Map<string, El>();
  classList = { set: new Set<string>(), add: (c: string) => { this.classList.set.add(c); }, remove: (c: string) => { this.classList.set.delete(c); } };
  get textContent(): string { return this.text + this.children.map((c) => c.textContent).join(' ') + [...this.inner.values()].map((c) => c.textContent).join(' '); }
  set textContent(v: string) { this.text = v; this.children = []; this.inner.clear(); }
  set innerHTML(v: string) { this.textContent = v.replace(/<[^>]*>/g, ' '); }
  querySelector(s: string): El | null { if (s === '.cs-create') return null; if (!this.inner.has(s)) this.inner.set(s, new El()); return this.inner.get(s)!; }
  querySelectorAll(): El[] { return this.children; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  appendChild(e: El) { this.children.push(e); }
  focus() {} remove() {}
}

function screen(answer: (method: string) => { status: number; body: unknown } | Error) {
  const els = new Map<string, El>();
  const $ = (id: string) => { if (!els.has(id)) els.set(id, new El()); return els.get(id)!; };
  const calls: string[] = [], went: string[] = [], store = new Map([['opentes3-mp-session', '{}']]);
  const fetch = async (_: string, o: { method?: string } = {}) => {
    const m = o.method ?? 'GET'; calls.push(m);
    const a = answer(m); if (a instanceof Error) throw a;
    return { ok: a.status < 400, status: a.status, json: async () => a.body };
  };
  const src = cut('function runCharacterSelect(', '// Distinguishes "the platform is full');
  const run = new Function('$', 'document', 'fetch', 'location', 'sessionStorage', 'localStorage', 'prompt',
    `${ASK}; ${src}; return runCharacterSelect;`)($, { createElement: () => new El(), body: new El() }, fetch,
    { replace: (u: string) => went.push(u), reload: () => {} }, { removeItem: (k: string) => store.delete(k) }, {}, () => null) as (h: string, t: string) => Promise<unknown>;
  const chosen: { v?: unknown } = {};
  void run('', 'tok').then((v) => { chosen.v = v; });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  return { $, calls, went, store, settle, chosen };
}

test('583: an expired sign-in goes to the sign-in page, which says so', opts, async () => {
  const s = screen(() => ({ status: 401, body: { error: 'sign_in_first' } }));
  await s.settle();
  assert.deepEqual(s.calls, ['GET'], 'no character is made on the way');
  assert.deepEqual(s.went, ['/play#mperror=not_signed_in']);
  assert.equal(s.store.has('opentes3-mp-session'), false, 'and the dead sign-in is forgotten, or the chooser leads back here');
  assert.doesNotMatch(s.$('cs-bd').textContent + s.$('cs-note').textContent, /sign_in_first/);
  const front = readFileSync(join(import.meta.dirname, '..', 'web', 'play.js'), 'utf8');
  assert.match(front, /not_signed_in: 'Your session has ended\. Sign in again\.'/);
});

test('583: a list that cannot be read is not an empty one, and can be asked for again', opts, async () => {
  let up = false;
  const list = { characters: [{ id: 'c-1', name: 'Old Friend', level: 7, lastPlayedAt: 1 }], max: 8 };
  const s = screen((m) => (m !== 'GET' ? { status: 200, body: { ok: true, character: { id: 'c-new' } } } : up ? { status: 200, body: list } : { status: 503, body: { error: 'busy' } }));
  await s.settle();
  assert.deepEqual(s.calls, ['GET'], 'a busy server does not start a new character');
  assert.equal(s.chosen.v, undefined);
  assert.match(s.$('cs-note').textContent, /^Could not load your characters\./);
  assert.equal(s.$('cs-play').textContent, 'Try again');
  assert.equal(s.$('cs-play').disabled, false);
  up = true;
  s.$('cs-play').onclick!();
  await s.settle();
  assert.match(s.$('cs-grid').textContent, /Old Friend/);
  assert.equal(s.$('cs-play').textContent, 'Play');
});

test('583: an account with no characters still goes straight to creation', opts, async () => {
  const s = screen((m) => ({ status: 200, body: m === 'GET' ? { characters: [], max: 8 } : { ok: true, character: { id: 'c-new', needsChargen: true } } }));
  await s.settle();
  assert.deepEqual(s.calls, ['GET', 'POST']);
  assert.deepEqual(s.chosen.v, { id: 'c-new', needsChargen: true });
});

test('583: a sign-in that runs out while the list is open says so on New character', opts, async () => {
  const s = screen((m) => (m === 'GET' ? { status: 200, body: { characters: [], max: 8 } } : { status: 401, body: { error: 'sign_in_first' } }));
  await s.settle();
  assert.deepEqual(s.went, ['/play#mperror=not_signed_in']);
});

test('583: Play with an expired sign-in goes to the sign-in page; a server that does not answer is not a sign-in that ended', opts, async () => {
  const boot = cut('async function bootGame(', '// Exit from the game lands on');
  const run = async (status: number) => {
    const went: string[] = [], said: string[] = [];
    const location = { protocol: 'https:', host: 'x', set href(u: string) { went.push(u.slice(0, 12)); } };
    const fetch = async (u: string) => u.endsWith('/auth/ticket')
      ? { ok: status < 400, status, json: async () => ({ ticket: 't' }) } : { ok: true, status: 200, json: async () => ({ wsPath: '/w/v' }) };
    const bootGame = new Function('window', 'fetch', 'location', 'launcherError', 'signInEnded', 'CapacityError', `${ASK}; ${boot}; return bootGame;`)(
      {}, fetch, location, (t: string) => said.push(t), () => went.push('sign-in'), class extends Error {}) as (...a: unknown[]) => Promise<void>;
    await bootGame({ gwHttp: '', gwUrl: 'wss://x/ws', lockerToken: 'tok', account: 'a' }, '', { id: 'c-1', name: 'n' });
    return { went, said };
  };
  assert.deepEqual(await run(401), { went: ['sign-in'], said: [] });
  assert.deepEqual(await run(503), { went: [], said: ['Could not open the world'] });
  assert.deepEqual(await run(200), { went: ['index.html#m'], said: [] });
});
