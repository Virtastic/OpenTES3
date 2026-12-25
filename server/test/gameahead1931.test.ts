// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1931 (OT3-3037): between the sign-in and Play the line was idle: the engine and the content files, 50 MB that every first
// start waits for, were asked for by the game page only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';

const PLAY = join(import.meta.dirname, '..', '..', 'play');
const skip = existsSync(join(PLAY, 'launcher.html')) ? false : 'play/ is not in this build context';
const read = (f: string) => readFileSync((f === 'launcher.html' && process.env.LAUNCHERSRC) || join(PLAY, f), 'utf8');
const LIST = JSON.stringify([{ p: 'Morrowind.esm', s: 79837557, m: 1700000000 }, { p: 'Morrowind.bsa', s: 310420368, m: 1 }, { p: 'Sound/x.esm', s: 5, m: 1 }, { p: 'Blood moon.esm', s: 9631798, m: 0 }]);

/** The page's own code from the marker to enterWorld's first request, in a browser of our own. */
async function door(o: { version?: string; manifest?: string | null; origin?: string; store?: 'none' | 'there' | 'refused'; saveData?: boolean; hold?: boolean; agent?: string } = {}) {
  const h = read('launcher.html'), from = h.indexOf('/*GAME AHEAD*/') < 0 ? h.indexOf(' async function enterWorld(') : h.indexOf('/*GAME AHEAD*/');
  const code = h.slice(from, h.indexOf(' // Exit from the game lands on', from));
  const links: { href: string; rel: string; onload?: () => void }[] = [], steps: string[] = [];
  const answer = (body: string | null | undefined, origin = '') => ({ ok: body != null, headers: { get: (k: string) => (k === 'x-mwdata-origin' ? origin : null) }, text: async () => body });
  const ctx: Record<string, any> = {
    window: {}, NO_ANSWER: '', $: () => ({ classList: { add() {} } }), launcherError: async () => {}, backToSignIn: () => steps.push('back'), JSON, Promise, encodeURI,
    ensureProfile: async () => { steps.push('name'); await new Promise((r) => setTimeout(r, 30)); return true; }, runCharacterSelect: async () => { steps.push('character'); return { id: 1 }; }, bootGame: async () => { steps.push('play'); },
    ask: async (u: string) => (u === '/engine-version.txt' ? answer(o.version ?? '0123456789ab') : u === '/mwdata-manifest.json' ? answer(o.manifest === undefined ? LIST : o.manifest, o.origin) : answer(null)),
    navigator: { userAgent: o.agent ?? 'Chrome/140', connection: { saveData: !!o.saveData }, storage: { getDirectory: async () => ({ getDirectoryHandle: async (n: string) => {
      assert.ok(read('streamfs.js').includes(`getDirectoryHandle('${n}'`), 'the store\'s own name');
      if (o.store === 'there') return {};
      throw Object.assign(new Error('x'), { name: o.store === 'refused' ? 'SecurityError' : 'NotFoundError' });
    } }) } },
    document: { createElement: () => ({}), head: { appendChild: (l: any) => { links.push(l); if (!o.hold) setTimeout(() => (links.length === 2 ? l.onerror() : l.onload()), 0); } } },
  };
  vm.runInNewContext(`${code}\nthis.enter = enterWorld;`, ctx);
  await ctx.enter({ gwHttp: '', lockerToken: 't' }, 'ticket');
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(steps, ['name', 'character', 'play'], 'nobody waits for it');
  return links.map((l) => { assert.equal(l.rel, 'prefetch'); return l.href; });
}
const ENGINE = ['openmw.js', 'streamfs.js', 'openmw.wasm', 'openmw.data'].map((f) => `/e/0123456789ab/${f}`);
const ESM = [`/mwdata/Blood%20moon.esm?v=${(9631798).toString(36)}.0&z=1`, `/mwdata/Morrowind.esm?v=${(79837557).toString(36)}.${(1700000000).toString(36)}&z=1`];

test('finding 1931: a first visit has the engine and the content files on the way while the name is typed, the small ones first', { skip }, async () => {
  assert.deepEqual(await door(), [...ENGINE, ...ESM]);
});
test('finding 1931: one at a time, and one that never ends holds nobody up', { skip }, async () => {
  assert.deepEqual(await door({ hold: true }), ENGINE.slice(0, 1));
});
test('finding 1931: a browser that has played has the content files in its own store: only the engine, which may be new', { skip }, async () => {
  assert.deepEqual(await door({ store: 'there' }), ENGINE);
  assert.deepEqual(await door({ store: 'refused' }), ENGINE, 'a browser that does not say');
});
test('finding 1931: Firefox drops a download when the page changes: not the 32 MB one there', { skip }, async () => {
  assert.deepEqual(await door({ agent: 'Mozilla/5.0 (Windows NT 10.0; rv:162.0) Gecko/20100101 Firefox/162.0' }), [...ENGINE, ESM[0]]);
});
test('finding 1931: no files from this server, files on another host, no version, a line that saves data', { skip }, async () => {
  assert.deepEqual(await door({ manifest: null }), ENGINE);
  assert.deepEqual(await door({ origin: 'https://data.example' }), ENGINE);
  assert.deepEqual(await door({ version: '<html>', manifest: null }), []);
  assert.deepEqual(await door({ saveData: true }), []);
});
test('finding 1931: these are the addresses the game page asks for', { skip }, () => {
  const page = read('index.html');
  srcMatch(page, /'mwdata\/' \+ encodeURI\(f\.p\) \+ '\?v=' \+ f\.s\.toString\(36\) \+ '\.' \+ \(f\.m \|\| 0\)\.toString\(36\)/);
  srcMatch(page, /"e\/" \+ __ENGINE_VER \+ "\/"/);
  srcMatch(read('streamfs.js'), /f\.url \+ \(f\.url\.indexOf\('\?'\) < 0 \? '\?' : '&'\) \+ 'z=1'/);
});
