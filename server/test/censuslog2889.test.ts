// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2889: the harness says for every client how much the engine's Lua holds (wasm-build/census-log.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const at = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const opts = { skip: existsSync(at('wasm-build/census-log.mjs')) ? false : 'wasm-build/ is absent (a copy of server/ alone)' };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Client = { name: string; eval: (e: string) => Promise<string>; close: () => string; stuck?: string };
type Mod = { watchCensus(c: Client, file: string, say: (l: string) => void): void; POLL_MS: number };
const figures = (mb: number) => ({ 'Lua UsedMemory': mb * 1048576, 'Cell Count': 212, 'Ref Count': 61022, 'Image Bytes': 120 * 1048576 });

test('a line every five minutes, one for a page that loads again, one when the client is closed', opts, async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const m = await import(at('wasm-build/census-log.mjs')) as Mod;
  const said: string[] = [];
  let ms = 0, mb = 40, closed = 0;
  const c: Client = { name: 'a-1', eval: async () => JSON.stringify([ms ? figures(mb) : null, ms]), close: () => { closed++; return 'gone'; } };
  m.watchCensus(c, 's9.mjs', (l) => said.push(l));
  const poll = async () => { t.mock.timers.tick(m.POLL_MS); for (let i = 0; i < 5; i++) await Promise.resolve(); };
  await poll();
  assert.equal(said.length, 0, 'nothing to say yet');
  ms = 299_000; await poll();
  assert.equal(said.length, 0);
  ms = 301_000; await poll(); ms = 311_000; await poll();
  assert.deepEqual(said.splice(0), ['[census] s9.mjs a-1 so far: 5.0 min, Lua 40.0 MB, 212 cells, 61022 refs, pictures 120 MB']);
  ms = 20_000; mb = 25; await poll();
  assert.match(said.splice(0).join(), /before the page loaded again: 5\.2 min, Lua 40\.0 MB/);
  assert.equal(c.close(), 'gone');
  c.close();
  assert.deepEqual([closed, said.length], [2, 1], 'closed twice, said once');
  assert.match(said[0]!, /at the end: 0\.3 min, Lua 25\.0 MB/);
});

test('a page that does not answer holds nothing up, and one never seen in the game says so', opts, async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const m = await import(at('wasm-build/census-log.mjs')) as Mod;
  const said: string[] = [];
  let asked = 0;
  const c: Client = { name: 'b-1', eval: () => { asked++; return new Promise(() => {}); }, close: () => 'gone' };
  m.watchCensus(c, 's9.mjs', (l) => said.push(l));
  t.mock.timers.tick(m.POLL_MS * 5);
  assert.equal(asked, 1, 'not asked again while the first question is open');
  assert.equal(c.close(), 'gone');
  assert.match(said.join(), /b-1 at the end: no figures/);
});

test('the line says whether the page mounted the asset pack (finding 2134)', opts, async () => {
  const m = await import(at('wasm-build/census-log.mjs')) as Any, page = at('play/index.html');
  const line = (pack: unknown) => m.censusLine('s9.mjs', 'a-1', 'at the end', [figures(40), 60_000, pack]);
  assert.match(line('openmw-web-assets.bsa'), /pictures 120 MB, asset pack mounted$/);
  assert.match(line(null), /, asset pack NOT mounted$/); assert.match(line('?'), /, asset pack unknown$/);
  const read = (g: object) => JSON.parse(vm.runInNewContext(m.CENSUS_EXPR, { performance: { now: () => 5 }, ...g }));
  assert.deepEqual([read({}), read({ __assetPack: null }), read({ __assetPack: 'x.bsa' })], [[null, 5, '?'], [null, 5, null], [null, 5, 'x.bsa']]);
  if (existsSync(page)) assert.match(readFileSync(page, 'utf8'), /mountAssetPack\(\)\.then\(function\(n\)\{ window\.__assetPack = n; \}\)/);
});

test('the harness watches every client it launches', opts, () => {
  assert.match(readFileSync(at('wasm-build/mp-harness.mjs'), 'utf8'), /clients\.push\(c\);\n\s+watchCensus\(c, file\);/);
});
