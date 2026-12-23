// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// THE WAY FROM THE SIGN-IN TO THE WORLD (findings 1711 to 1713). The script of the /join page is run here as the
// browser runs it, against a page of a few elements and a server that answers what the test says: where does the
// player end up, and what do they read?
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const path = join(import.meta.dirname, '..', '..', 'play', 'launcher.html');
const html = existsSync(path) ? readFileSync(path, 'utf8') : '';
const opts = html === '' ? { skip: 'play/launcher.html is not part of the server image' } : {};
const from = html.indexOf(" 'use strict';\n const $ ="), src = html.slice(from, html.indexOf('</script>', from));

class El {
  children: El[] = []; attrs: Record<string, string> = {}; className = ''; disabled = false; title = ''; value = ''; hidden = false;
  style: Record<string, string> = {}; onclick: ((e?: unknown) => unknown) | null = null; on: Record<string, (e: unknown) => void> = {};
  private text = ''; private inner = new Map<string, El>();
  shown = new Set<string>();
  classList = { add: (c: string) => { this.shown.add(c); }, remove: (c: string) => { this.shown.delete(c); }, contains: (c: string) => this.shown.has(c) };
  get textContent(): string { return this.text + this.children.map((c) => c.textContent).join(' ') + [...this.inner.values()].map((c) => c.textContent).join(' '); }
  set textContent(v: string) { this.text = v; this.children = []; this.inner.clear(); }
  set innerHTML(v: string) { this.textContent = v.replace(/<[^>]*>/g, ' '); }
  querySelector(s: string): El | null { if (s === '.cs-create') return null; if (!this.inner.has(s)) this.inner.set(s, new El()); return this.inner.get(s)!; }
  querySelectorAll(): El[] { return this.children; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  appendChild(e: El) { this.children.push(e); }
  addEventListener(t: string, f: (e: unknown) => void) { this.on[t] = f; }
  focus() {} remove() {} click() { return this.onclick?.(); }
}
type Answer = { status?: number; body?: unknown } | 'hang';
const ONE = { max: 8, characters: [{ id: 'c1', name: 'Ann', level: 3, lastPlayedAt: 1 }] };

function page(hash: string, more: Record<string, Answer> = {}) {
  const answers: Record<string, Answer> = {
    'GET /auth/profile': { body: { username: 'Tester', hasEmail: true, needsProfile: false } }, 'GET /auth/characters': { body: ONE },
    'POST /worlds': { body: { wsPath: '/w/v' } }, 'HEAD /mwdata-manifest.json': {}, 'POST /auth/ticket': { body: { ticket: 't2' } }, ...more };
  const els = new Map<string, El>(), went: string[] = [], calls: string[] = [], limits: number[] = [];
  const $ = (id: string) => { if (!els.has(id)) els.set(id, new El()); return els.get(id)!; };
  const session = new Map<string, string>([['opentes3-mp-session', JSON.stringify({ account: 'a', lockerToken: 'tok' })]]);
  const store = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() });
  const location = { protocol: 'https:', host: 'x', pathname: '/join', search: '', hash, get href() { return 'https://x/join'; }, set href(u: string) { went.push(u); }, replace: (u: string) => void went.push(u), reload: () => void went.push('reload') };
  class TimeoutError extends Error { override name = 'TimeoutError'; }
  const g: Record<string, unknown> = {
    location, URL, URLSearchParams, JSON, setTimeout: (f: () => void) => setImmediate(f), history: { replaceState() {} }, addEventListener() {}, prompt: () => 'DELETE',
    document: { getElementById: $, createElement: () => new El(), addEventListener() {}, body: new El() }, sessionStorage: store(session), localStorage: store(new Map()),
    AbortSignal: { timeout: (ms: number) => { limits.push(ms); return { ms }; } },
    fetch: async (u: string, o: { method?: string; signal?: unknown } = {}) => {
      const k = `${o.method ?? 'GET'} ${u.replace(/^https:\/\/x/, '').split('?')[0]}`; calls.push(k);
      const a = answers[k]; assert.ok(a !== undefined, `the test knows ${k}`);
      if (a === 'hang') { if (!o.signal) return new Promise(() => {}); throw new TimeoutError('signal timed out'); }
      const status = a.status ?? 200; return { ok: status < 400, status, json: async () => a.body, blob: async () => ({}) };
    },
  };
  g.window = g;
  vm.runInNewContext(src, g);
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  return { $, went, calls, limits, session, settle, answers, open: (id: string) => $(id).shown.has('show'),
    trash: () => ($('cs-grid').children[0]!.children[0]!.onclick!({ stopPropagation() {} })) };
}
const SIGNED_IN = '#mpticket=t&mpaccount=a&mplocker=tok', AGAIN = '#characters';
const OVER: Answer = { status: 401, body: { error: 'sign_in_first' } };
const NAMELESS: Answer = { body: { username: null, hasEmail: true, needsProfile: true } };
const END = ['/play#mperror=not_signed_in'];

test('1711: the username is asked on every way to the character screen, not only right after the sign-in', opts, async () => {
  for (const way of [SIGNED_IN, AGAIN]) {
    const p = page(way, { 'GET /auth/profile': NAMELESS, 'POST /auth/profile': { body: { ok: true, username: 'Tester1' } } }); await p.settle();
    assert.ok(p.open('ob-bd'), `${way}: asked`);
    assert.ok(!p.open('cs-bd'), `${way}: no way round it`);
    p.answers['GET /auth/profile'] = { body: { username: 'Tester1', hasEmail: true, needsProfile: false } };
    p.$('ob-username').value = 'Tester1'; p.$('ob-continue').click(); await p.settle();
    assert.ok(p.open('cs-bd') && !p.open('ob-bd'), `${way}: and then on to the characters`);
    assert.equal((JSON.parse(p.session.get('opentes3-mp-session')!) as { username?: string }).username, 'Tester1');
  }
});

test('1711: a sign-in that ran out goes to the sign-in page from every button, never "sign_in_first"', opts, async () => {
  const cases: [string, string, (p: ReturnType<typeof page>) => unknown][] = [
    ['Play', 'POST /worlds', (p) => p.$('cs-play').click()],
    ['Delete a character', 'DELETE /auth/characters', (p) => { p.trash(); return p.$('cd-confirm').click(); }],
    ['Download my data', 'GET /auth/account/export', (p) => p.$('cs-export').click()],
    ['Delete my account', 'POST /auth/account/delete', (p) => p.$('cs-delacct').click()],
  ];
  for (const [what, key, press] of cases) {
    const p = page(AGAIN, { [key]: OVER }); await p.settle();
    await press(p); await p.settle();
    assert.deepEqual(p.went, END, what);
    assert.ok(!p.session.has('opentes3-mp-session'), `${what}: the dead sign-in is forgotten`);
  }
  const p = page(SIGNED_IN, { 'GET /auth/profile': NAMELESS, 'POST /auth/profile': OVER }); await p.settle();
  p.$('ob-username').value = 'Tester1'; p.$('ob-continue').click(); await p.settle();
  assert.deepEqual(p.went, END, 'the username');
});

test('1712: "Back to sign-in" goes to the sign-in, on both ways in and from the username', opts, async () => {
  for (const way of [SIGNED_IN, AGAIN]) {
    const p = page(way); await p.settle(); p.$('cs-back').click(); await p.settle();
    assert.deepEqual(p.went, ['/play#pick=1'], way);
    const q = page(way, { 'GET /auth/profile': NAMELESS }); await q.settle(); q.$('ob-back').click(); await q.settle();
    assert.deepEqual(q.went, ['/play#pick=1'], `${way}, username`);
  }
});

test('1713: a server that does not answer is said so, and there is a next press: Play, the list, the username, Delete', opts, async () => {
  const p = page(AGAIN, { 'POST /worlds': 'hang' }); await p.settle(); p.$('cs-play').click(); await p.settle();
  assert.ok(p.open('modal-bd'));
  assert.match(p.$('modal-body').textContent, /The server did not answer\. It may be restarting\. Try again in a minute\./);
  assert.ok(Math.max(...p.limits) === 30000 && Math.min(...p.limits) >= 8000, 'no limit is short enough to cut an honest answer');

  const t = page(AGAIN, { 'POST /auth/ticket': 'hang' }); await t.settle(); t.$('cs-play').click(); await t.settle();
  assert.match(t.$('modal-body').textContent, /did not answer/);

  const l = page(AGAIN, { 'GET /auth/characters': 'hang' }); await l.settle();
  assert.equal(l.$('cs-play').textContent, 'Try again'); assert.equal(l.$('cs-play').disabled, false);

  const n = page(SIGNED_IN, { 'GET /auth/profile': 'hang' }); await n.settle();
  assert.ok(n.open('cs-bd'), 'a name check without an answer does not leave the page empty');

  const u = page(SIGNED_IN, { 'GET /auth/profile': NAMELESS, 'POST /auth/profile': 'hang' }); await u.settle();
  u.$('ob-username').value = 'Tester1'; u.$('ob-continue').click(); await u.settle();
  assert.match(u.$('ob-note').textContent, /Could not reach the server/); assert.equal(u.$('ob-continue').disabled, false);

  const d = page(AGAIN, { 'DELETE /auth/characters': 'hang' }); await d.settle(); d.trash(); d.$('cd-confirm').click(); await d.settle();
  assert.match(d.$('cd-note').textContent, /Could not reach the server/); assert.equal(d.$('cd-confirm').disabled, false);
});
