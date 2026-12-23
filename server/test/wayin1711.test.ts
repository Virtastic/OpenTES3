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

function page(hash: string, more: Record<string, Answer | Answer[]> = {}, tab: [string, string][] = []) {
  const answers: Record<string, Answer | Answer[]> = {
    'GET /auth/profile': { body: { username: 'Tester', hasEmail: true, needsProfile: false } }, 'GET /auth/characters': { body: ONE },
    'POST /worlds': { body: { wsPath: '/w/v' } }, 'HEAD /mwdata-manifest.json': {}, 'POST /auth/ticket': { body: { ticket: 't2' } }, ...more };
  const els = new Map<string, El>(), went: string[] = [], calls: string[] = [], limits: number[] = [];
  const $ = (id: string) => { if (!els.has(id)) els.set(id, new El()); return els.get(id)!; };
  const session = new Map<string, string>([['opentes3-mp-session', JSON.stringify({ account: 'a', lockerToken: 'tok' })], ...tab]);
  const local = new Map<string, string>();
  const store = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() });
  const location = { protocol: 'https:', host: 'x', pathname: '/join', search: '', hash, get href() { return 'https://x/join'; }, set href(u: string) { went.push(u); }, replace: (u: string) => void went.push(u), reload: () => void went.push('reload') };
  class TimeoutError extends Error { override name = 'TimeoutError'; }
  const g: Record<string, unknown> = {
    location, URL, URLSearchParams, JSON, setTimeout: (f: () => void) => setImmediate(f), history: { replaceState() {} }, addEventListener() {}, prompt: () => 'DELETE',
    document: { getElementById: $, createElement: () => new El(), addEventListener() {}, body: new El() }, sessionStorage: store(session), localStorage: store(local),
    AbortSignal: { timeout: (ms: number) => { limits.push(ms); return { ms }; } },
    fetch: async (u: string, o: { method?: string; signal?: unknown } = {}) => {
      const k = `${o.method ?? 'GET'} ${u.replace(/^https:\/\/x/, '').split('?')[0]}`; calls.push(k);
      const list = answers[k], a = Array.isArray(list) ? (list.length > 1 ? list.shift() : list[0]) : list; assert.ok(a !== undefined, `the test knows ${k}`);
      if (a === 'hang') { if (!o.signal) return new Promise(() => {}); throw new TimeoutError('signal timed out'); }
      const status = a.status ?? 200; return { ok: status < 400, status, json: async () => a.body, blob: async () => ({}) };
    },
  };
  g.window = g;
  vm.runInNewContext(src, g);
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  return { $, went, calls, limits, session, local, settle, answers, ok: async () => { $('modal-close').on.click!({}); await settle(); }, open: (id: string) => $(id).shown.has('show'),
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

const HEAD = 'HEAD /mwdata-manifest.json', NO = /The server did not answer/;
test('1717: a slow server is no "no": it does not send an invited player to the ownership check', opts, async () => {
  const late = page(AGAIN, { [HEAD]: ['hang', {}] }); await late.settle(); late.$('cs-play').click(); await late.settle();
  assert.match(late.went[0] ?? '', /^index\.html#mwdata=1&/, 'asked once more'); assert.ok(!late.open('modal-bd'));

  for (const silent of ['hang', { status: 502 }, { status: 503 }, { status: 429 }] as Answer[]) {
    const p = page(AGAIN, { [HEAD]: silent }); await p.settle(); p.$('cs-play').click(); await p.settle();
    assert.deepEqual(p.went, [], JSON.stringify(silent)); assert.match(p.$('modal-body').textContent, NO);
    p.answers[HEAD] = {}; await p.ok();
    assert.ok(p.open('cs-bd') && !p.open('modal-bd')); assert.equal(p.$('cs-play').disabled, false); assert.deepEqual(p.went, [], 'still on the characters');
    p.$('cs-play').click(); await p.settle();
    assert.match(p.went[0] ?? '', /^index\.html#mwdata=1&/, 'and Play works once it answers');
  }
  for (const status of [401, 403, 404]) {
    const p = page(AGAIN, { [HEAD]: { status } }); await p.settle(); p.$('cs-play').click(); await p.settle();
    assert.match(p.went[0] ?? '', /^index\.html#mphome=/, `${status} is an answer: the check decides`);
  }
});

test('1717: a name check without an answer is made again before the world, never skipped', opts, async () => {
  const p = page(SIGNED_IN, { 'GET /auth/profile': ['hang', NAMELESS] }); await p.settle(); p.$('cs-play').click(); await p.settle();
  assert.ok(p.open('ob-bd') && !p.open('cs-bd')); assert.ok(!p.calls.includes('POST /worlds'));
  p.answers['POST /auth/profile'] = { body: { ok: true, username: 'Tester1' } }; p.$('ob-username').value = 'Tester1'; p.$('ob-continue').click(); await p.settle();
  assert.match(p.went[0] ?? '', /^index\.html#/, 'and then into the world with the character chosen before');

  const q = page(SIGNED_IN, { 'GET /auth/profile': 'hang' }); await q.settle(); q.$('cs-play').click(); await q.settle();
  assert.match(q.$('modal-body').textContent, NO); assert.ok(!q.calls.includes('POST /worlds'));
});

test('1717: a world that did not open leaves a new player on the characters, and makes nothing by itself', opts, async () => {
  const p = page(SIGNED_IN, { 'GET /auth/characters': { body: { max: 8, characters: [] } }, 'POST /auth/characters': { body: { ok: true, character: { id: 'c9', name: 'New character', needsChargen: true } } }, 'POST /worlds': 'hang' });
  await p.settle(); assert.match(p.$('modal-body').textContent, NO); await p.ok();
  assert.equal(p.calls.filter((c) => c === 'POST /auth/characters').length, 1); assert.equal(p.$('cs-play').textContent, 'Create character'); assert.equal(p.$('cs-play').disabled, false);
  p.answers['POST /worlds'] = { body: { wsPath: '/w/v' } }; p.$('cs-play').click(); await p.settle();
  assert.match(p.went[0] ?? '', /mpnew=1/);
});

// What the game leaves in the tab for a reload: whose sign-in and character it is, the resume key, the chat, a letter.
const left = (account: string): [string, string][] => [['opentes3:bootfrag', `mwdata=1&mplocker=tok&mpaccount=${account}&mpchar=c1`], ['opentes3:resume', 'r'], ['opentes3:chatlog', '{}'], ['opentes3:letter', '{}'], ['opentes3:invite', 'code']];
test('1832: "Back to sign-in" signs out: the tab keeps nothing of the player', opts, async () => {
  const p = page(AGAIN); for (const [k, v] of left('a')) p.session.set(k, v);
  await p.settle(); p.$('cs-back').click(); await p.settle();
  assert.deepEqual([...p.session.keys()], []);
});

test('1832: another account that signs in finds nothing of the last one, the same account keeps its own', opts, async () => {
  for (const [who, stays] of [['b', false], ['a', true]] as const) {
    const q = page(`#mpticket=t&mpaccount=${who}&mplocker=tok2`, {}, left('a')); await q.settle();
    assert.deepEqual(left('a').map(([k]) => q.session.has(k)), left('a').map(() => stays), who);
    assert.equal((JSON.parse(q.session.get('opentes3-mp-session')!) as { account: string }).account, who);
  }
});

test('1833: deleting the account takes what is this account\'s in the browser, not single player\'s books or another account\'s progress', opts, async () => {
  const p = page(AGAIN, { 'POST /auth/account/delete': { body: { ok: true } } }); await p.settle();
  const others = ['opentes3:outbox:c7', 'opentes3.sp.saveProfiles.local', 'opentes3.sp.migrated.v1', 'opentes3.reviveMode'];
  for (const k of ['opentes3:outbox:c1', 'opentes3-mp-tour:c1', ...others]) p.local.set(k, '1');
  p.local.set('opentes3:creation', JSON.stringify({ account: 'a', answers: {} }));
  await p.$('cs-delacct').click(); await p.settle();
  assert.deepEqual([...p.local.keys()], others); assert.deepEqual([...p.session.keys()], []);
});

// Finding 2046: what the server answers a program ("no_account", "bad json", "internal") stood on the page as the reason, and
// a server closed for work was titled "busy" with a guess about the player's line behind it.
test('2046: a code word of the server is never the reason a player reads; a sentence of it is', opts, async () => {
  const taken = 'That username is taken.';
  const cases: [string, string, (p: ReturnType<typeof page>) => unknown, string][] = [
    ['Delete a character', 'DELETE /auth/characters', (p) => { p.trash(); return p.$('cd-confirm').click(); }, 'cd-note'],
    ['Delete my account', 'POST /auth/account/delete', (p) => p.$('cs-delacct').click(), 'cs-note'],
    ['a new character', 'POST /auth/characters', (p) => p.$('cs-play').click(), 'cs-note'],
    ['the username', 'POST /auth/profile', (p) => { p.$('ob-username').value = 'Tester1'; return p.$('ob-continue').click(); }, 'ob-note']];
  for (const [what, key, press, note] of cases) for (const code of ['no_account', 'bad_body', 'method_not_allowed', 'internal', taken]) {
    const p = page(AGAIN, { [key]: { status: code === taken ? 200 : 404, body: { ok: false, error: code } },
      ...(note === 'ob-note' ? { 'GET /auth/profile': NAMELESS } : {}), ...(key === 'POST /auth/characters' ? { 'GET /auth/characters': { body: { max: 8, characters: [] } } } : {}) });
    await p.settle(); await press(p); await p.settle();
    const said = p.$(note).textContent.trim();
    if (code === taken) assert.equal(said, taken, what); else assert.match(said, /^Could not [a-z ]+\. Try again( in a moment)?\.$/, `${what}: ${code} gave "${said}"`);
  }
});

test('2046: Play says what stopped it in a sentence, and what is closed for work is not "busy"', opts, async () => {
  const play = async (status: number, body: unknown) => {
    const p = page(AGAIN, { 'POST /worlds': { status, body } }); await p.settle(); p.$('cs-play').click(); await p.settle();
    return [p.$('modal-body').querySelector('h3')!.textContent.trim(), p.$('modal-body').querySelector('p')!.textContent.trim()];
  };
  assert.deepEqual(await play(503, { error: 'maintenance', message: 'the server is in maintenance' }), ['Down for maintenance', 'The world opens again when the work is done. Try again in a few minutes.']);
  assert.deepEqual(await play(503, { error: 'maintenance', message: 'Back at 20:00 <3' }), ['Down for maintenance', 'Back at 20:00 <3'], 'the staff\'s own words, as text');
  for (const error of ['bad json', 'bad request', 'internal error', 'internal', undefined])
    assert.deepEqual(await play(error ? 500 : 400, { error }), ['Could not open the world', 'Something went wrong on the server. Try again in a minute.'], String(error));
});

// Finding 2049: a newcomer's first character is made by itself. When the server could not, nothing was selected and Play stayed grey.
test('2049: when the first character could not be made, Play makes it at the next press', opts, async () => {
  for (const bad of [{ status: 500, body: { ok: false, error: 'internal' } }, { status: 429, body: { ok: false, error: 'Too many changes; wait a minute and try again.' } }, 'hang'] as Answer[]) {
    const p = page(SIGNED_IN, { 'GET /auth/characters': { body: { max: 8, characters: [] } }, 'POST /auth/characters': bad }); await p.settle();
    assert.match(p.$('cs-note').textContent, /ry again/);
    assert.equal(p.$('cs-play').disabled, false, 'there is a next press'); assert.equal(p.$('cs-play').textContent, 'Create character');
    p.answers['POST /auth/characters'] = { body: { ok: true, character: { id: 'c9', name: 'New character', needsChargen: true } } };
    p.$('cs-play').click(); await p.settle();
    assert.match(p.went.join(), /^index\.html#.*mpchar=c9.*mpnew=1/);
  }
});
test('2049: the first character is still made once, also when Play is pressed meanwhile', opts, async () => {
  const p = page(SIGNED_IN, { 'GET /auth/characters': { body: { max: 8, characters: [] } }, 'POST /auth/characters': { body: { ok: true, character: { id: 'c9', needsChargen: true } } } });
  for (let i = 0; i < 40; i++) { await new Promise((r) => setImmediate(r)); if (!p.$('cs-play').disabled) p.$('cs-play').click(); }
  assert.equal(p.calls.filter((c) => c === 'POST /auth/characters').length, 1);
});

// Finding 2048: every row was a stop for Tab and a stop selects, so on the way to Play it ended on "New character", and Play made one.
test('2048: Tab stops at the selected character alone; Play stays theirs', opts, async () => {
  const p = page(AGAIN, { 'GET /auth/characters': { body: { max: 8, characters: [1, 2, 3].map((i) => ({ id: `c${i}`, name: `N${i}`, level: i, lastPlayedAt: i === 2 ? 9 : 1 })) } } }); await p.settle();
  const rows = p.$('cs-grid').children as (El & { tabIndex: number })[];
  assert.deepEqual(rows.map((r) => r.tabIndex), [-1, 0, -1, -1], 'played last, selected first');
  assert.equal(p.$('cs-play').textContent, 'Play');
  rows[3]!.onclick!(); assert.deepEqual(rows.map((r) => r.tabIndex), [-1, -1, -1, 0]);
  assert.equal(p.$('cs-play').textContent, 'Create character', 'only when the player chose that row');
});

// Finding 2070: a character is on the list once its creation is finished. Whoever came back before that was thrown into the game again.
const NONE: Answer = { body: { max: 8, characters: [] } }, MADE: Answer = { body: { ok: true, character: { id: 'c9', name: 'New character', needsChargen: true } } };
test('2070: a newcomer goes straight into the game after the sign-in, and nowhere by themselves on a way back', opts, async () => {
  const fresh = page(SIGNED_IN, { 'GET /auth/characters': NONE, 'POST /auth/characters': MADE }); await fresh.settle();
  assert.match(fresh.went.join(), /^index\.html#.*mpchar=c9.*mpnew=1/, 'without a press');
  // Exit in creation, "Back to your characters" and "Morrowind Online" in a signed-in tab all come this way.
  const p = page(AGAIN, { 'GET /auth/characters': NONE, 'POST /auth/characters': MADE }); await p.settle();
  assert.deepEqual(p.went, []); assert.ok(!p.calls.includes('POST /auth/characters'), 'and no character is made');
  assert.ok(p.open('cs-bd')); assert.equal(p.$('cs-play').disabled, false); assert.equal(p.$('cs-play').textContent, 'Create character');
  const row = p.$('cs-grid').children[0]!; assert.match(row.textContent, /New character/); assert.equal(row.attrs['aria-selected'], 'true');
  p.$('cs-play').click(); await p.settle();
  assert.match(p.went.join(), /^index\.html#.*mpchar=c9.*mpnew=1/); assert.equal(p.calls.filter((c) => c === 'POST /auth/characters').length, 1);
});
test('2070: signing out works there', opts, async () => {
  const p = page(AGAIN, { 'GET /auth/characters': NONE }); await p.settle();
  p.$('cs-back').onclick!(); await p.settle();
  assert.deepEqual(p.went, ['/play#pick=1']); assert.equal(p.session.has('opentes3-mp-session'), false);
});
test('2070: the three ways back lead to that page, and a reload in the middle of creation does not', opts, () => {
  const game = readFileSync(join(path, '..', 'index.html'), 'utf8');
  assert.ok(html.includes("if (s && s.lockerToken) { location.href = '/join#characters'; return; }"), 'Morrowind Online, signed in');
  assert.ok(game.includes("window.__omwLeaveTo(dest || '/join#characters')"), 'Exit'); assert.ok(game.includes("window.__omwExitToLauncher(signedIn ? '/join#characters' : '/')"), 'the error panel');
  const a = game.indexOf(" try {\n   if (!location.hash && (location.search"), b = game.indexOf('} catch (e) {}\n if (location.pathname.endsWith', a); assert.ok(a > 0 && b > a);
  const reload = (frag: string) => {
    const at: string[] = [], asked: string[] = [];
    new Function('location', 'sessionStorage', 'history', 'fetch', 'window', game.slice(a, b) + '} catch (e) { throw e; }')(
      { hash: '', search: '', pathname: '/index.html', replace: (u: string) => at.push(u) }, { getItem: () => frag, removeItem() {} },
      { replaceState: (_a: unknown, _b: unknown, u: string) => at.push(u) }, (u: string) => { asked.push(u); return new Promise(() => {}); }, {});
    return { at, asked };
  };
  const frag = 'mp=w&mplocker=tok&mpchar=c9&mpnew=1';
  assert.deepEqual(reload(frag), { at: [`/index.html#${frag}`], asked: [] }, 'F5 goes on with the same creation, and nobody asks whether it is on the list');
  // The upload ends in a reload of the game page with the same creation, not on the characters' page.
  const c = game.indexOf("var hf = String(window.__omwBootFrag"), d = game.indexOf("hf = hf.join('&');", c);
  const hf = new Function('window', 'location', 'TOKEN', game.slice(c, d) + "return hf.join('&');")({ __omwBootFrag: `${frag}&mpticket=t` }, {}, 'tok') as string;
  assert.match(hf, /mpchar=c9&mpnew=1/); assert.match(hf, /mwdata=1/); assert.doesNotMatch(hf, /mpticket/);
});
