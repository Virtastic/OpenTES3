// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 586: the browser drops the cookie the game files are read with 24 hours after it was last set, and
// only the character screen's Play set it again. The page's own code runs here against a stub server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageFn } from './pagecut';

const path = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const html = existsSync(path) ? readFileSync(path, 'utf8') : '';
const opts = html === '' ? { skip: 'play/index.html is not part of the server image' } : {};

/** One hosted boot's file list. `cookie`: the browser still holds it; `signedIn`: the token still counts. */
function boot(o: { cookie: boolean; signedIn: boolean; token?: string; online?: boolean; first?: (number | 'down')[]; needed?: number }) {
  const asked: string[] = [], shown: { title: string; text: string; href: string }[] = [], timers: { f: () => void; ms: number }[] = [];
  let cookie = o.cookie;
  const window: Record<string, any> = { __omwLockerToken: o.token ?? 'tok', __omwMPEnabled: o.online ?? true };
  const fetch = async (url: string, q: { headers?: Record<string, string> } = {}) => {
    asked.push(url);
    const bad = url === 'mwdata-manifest.json' ? o.first?.shift() : /needed$/.test(url) ? o.needed : undefined;
    if (bad === 'down') throw new TypeError('Failed to fetch');
    if (bad) return { ok: false, status: bad, headers: { get: () => null }, json: async () => ({ error: 'busy' }) };
    if (/\/locker\/needed$/.test(url)) {
      const ok = o.signedIn && q.headers?.authorization === 'Bearer tok';
      if (ok) cookie = true;
      return { ok, status: ok ? 200 : 401, headers: { get: () => null }, json: async () => (ok ? { owned: true, files: [] } : { error: 'sign_in_first' }) };
    }
    return { ok: cookie, status: cookie ? 200 : 404, headers: { get: () => null }, json: async () => (cookie ? [{ p: 'Morrowind.esm', s: 1 }] : null) };
  };
  const i = html.indexOf('function noGameData('), j = html.indexOf('// DISCOVER what the host', i);
  const k = html.indexOf("window.__mwRootFiles = new Map();", j), l = html.indexOf('.then(function(list){', k);
  assert.ok(i > 0 && j > i && k > j && l > k, 'the boot chain was found');
  const helpers = ['omwAnswer', 'omwRenewFiles', 'omwFileFetch'].map((f) => pageFn(html, f) ?? '').join('\n');
  const run = new Function('window', 'fetch', 'fatalOverlay', 'setInterval', 'location', 'setTimeout', 'clearTimeout',
    `${helpers}\n${html.slice(i, j)}\n${html.slice(k, l).replace(/(omwFileFetch|fetch)\('mwdata-manifest\.json'\)/, 'return $&')}`) as (...a: unknown[]) => Promise<unknown>;
  const list = run(window, fetch, (title: string, text: string, _r: boolean, q: { actionHref: string }) => shown.push({ title, text, href: q.actionHref }),
    (f: () => void, ms: number) => { timers.push({ f, ms }); return 1; }, { origin: 'x' }, (f: () => void, ms: number) => (ms < 5000 ? setImmediate(f) : 0), () => {});
  return { list, asked, shown, timers };
}

test('586: a reload more than a day after Play still gets the game files', opts, async () => {
  const b = boot({ cookie: false, signedIn: true });
  assert.deepEqual(await b.list, [{ p: 'Morrowind.esm', s: 1 }]);
  assert.deepEqual(b.shown, [], 'no error screen');
});

test('586: a boot whose cookie is good asks for nothing more', opts, async () => {
  const b = boot({ cookie: true, signedIn: true });
  await b.list;
  assert.deepEqual(b.asked, ['mwdata-manifest.json']);
});

test('586: the cookie is renewed while the game runs, well inside its 24 hours', opts, async () => {
  const b = boot({ cookie: true, signedIn: true });
  await b.list;
  const t = b.timers.find((x) => x.ms >= 3600e3 && x.ms <= 12 * 3600e3);
  assert.ok(t, 'a renewal is planned');
  t.f(); await new Promise((r) => setImmediate(r));
  assert.ok(b.asked.some((u) => /\/locker\/needed$/.test(u)));
});

test('586: a sign-in that has really ended says so and leads to the sign-in page', opts, async () => {
  const b = boot({ cookie: false, signedIn: false });
  await assert.rejects(b.list);
  assert.doesNotMatch(b.shown[0]!.title + b.shown[0]!.text, /operator|does not host/i);
  assert.match(b.shown[0]!.text, /sign in/i);
  assert.match(b.shown[0]!.href, /not_signed_in/);
});

test('586: single player without a sign-in keeps its own message', opts, async () => {
  const b = boot({ cookie: false, signedIn: false, token: '', online: false });
  await assert.rejects(b.list);
  assert.match(b.shown[0]!.title, /^Sign in to play the server/);
  assert.deepEqual(b.asked, ['mwdata-manifest.json']);
});

test('1717: a server that does not answer, or is restarting, is neither "no game data" nor "your session has ended"', opts, async () => {
  const back = boot({ cookie: true, signedIn: true, first: ['down'] });
  assert.deepEqual(await back.list, [{ p: 'Morrowind.esm', s: 1 }], 'asked once more');
  for (const first of [['down', 'down'], [502, 502], [429, 503]] as (number | 'down')[][]) {
    const b = boot({ cookie: true, signedIn: true, first }); await assert.rejects(b.list);
    assert.equal(b.shown.length, 1); assert.match(b.shown[0]!.title, /^The server did not answer/);
  }
  const renew = boot({ cookie: false, signedIn: true, needed: 503 }); await assert.rejects(renew.list);
  assert.match(renew.shown[0]!.title, /^The server did not answer/);
});

test('1717: the list of the server\'s mods: 404 is "none", no answer stops with the reason', opts, async () => {
  const fn = /async function mountServerMods\(\)\{[\s\S]*?\n       \}/.exec(html)![0], shown: string[] = [];
  const mount = (answer: () => Promise<unknown>) => (new Function('location', 'omwFileFetch', 'fatalOverlay', 'append', 'window', `${fn}; return mountServerMods();`) as (...a: unknown[]) => Promise<{ content: unknown[] }>)(
    { search: '' }, answer, (t: string) => shown.push(t), () => {}, {});
  assert.deepEqual((await mount(async () => ({ ok: false, status: 404 }))).content, []); assert.deepEqual(shown, []);
  await assert.rejects(mount(async () => { throw new Error('HTTP 503'); })); assert.deepEqual(shown, ['The server did not answer']);
});
