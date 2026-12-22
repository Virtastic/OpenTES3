// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 660: the cell prefetch learns a model's textures by scanning the model's bytes in the
// worker, but it only had the bytes of the chunks THAT request fetched. A chunk already in the
// page's memory (184 of the boot's 281) or named by an earlier request was left out of the
// request, so every model inside it was skipped and its textures were never named: each one was
// a blocking read as it came into view (live 2026-12-10..22: Morrowind.bsa@252MB, 10 of the new
// characters leaving the prison ship, pf=0, 0.3-1.9 s each; tx_vine_01.dds, the Bitter Coast
// parasols). The scan now reads those chunks back from the device's store.
// Runs the real page and worker source of play/streamfs.js against each other.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
const skip = existsSync(SFS) ? false : 'play/ is not in this build context';
const CHUNK = 2048 * 1024;

type Msg = Record<string, any>;

/** A model of `size` bytes naming `tex` the way a NIF does: a run of printable bytes between others. */
function model(size: number, tex: string) {
  const b = new Uint8Array(size);
  b.set(new TextEncoder().encode(tex), size >> 1);
  return b;
}

function game(files: Record<string, Uint8Array>) {
  const src = readFileSync(SFS, 'utf8');
  const tpl = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(src);
  assert.ok(tpl, 'workerSource() template not found');
  const fetched: string[] = [];
  const store = new Map<string, Uint8Array>();
  const caches = { open: async () => ({
    match: async (k: string) => (store.has(k) ? new Response(store.get(k)! as ConstructorParameters<typeof Response>[0]) : undefined),
    put: async (k: string, r: Response) => { store.set(k, new Uint8Array(await r.arrayBuffer())); },
    delete: async (k: string) => store.delete(k),
  }) };
  const fetch = async (url: string, opts: { headers: Record<string, string> }) => {
    const path = decodeURIComponent(new URL(url).pathname).slice('/mwdata/'.length);
    const [a, b] = /bytes=(\d+)-(\d+)/.exec(opts.headers.Range!)!.slice(1).map(Number) as [number, number];
    fetched.push(`${path}@${a}`);
    return new Response(files[path]!.slice(a, b + 1) as ConstructorParameters<typeof Response>[0], { status: 206 });
  };
  let page: { onmessage: ((e: { data: Msg }) => void) | null };
  const toWorker = new Function('postMessage', 'fetch', 'caches', 'navigator', `let onmessage;\n${tpl[1]!}\nreturn onmessage;`)(
    (d: Msg) => { queueMicrotask(() => page.onmessage!({ data: d })); }, fetch, caches, {}) as (e: { data: Msg }) => void;
  class FakeWorker {
    onmessage = null; onerror = null; onmessageerror = null;
    constructor() { page = this; }
    postMessage(m: Msg) { toWorker({ data: m }); }
  }
  const node = () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} });
  const location = { href: 'https://play.example/', origin: 'https://play.example', search: '' };
  const window: Record<string, any> = { location };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: {}, caches,
    Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }),
    SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise,
    performance, setTimeout, clearTimeout, console,
    FS: { createFile: node, ErrnoError: class {} },
  });
  vm.runInContext(src, ctx);
  const SF = window.StreamFS;
  SF.init();
  for (const [p, b] of Object.entries(files)) SF.mount('/mwdata/' + p, 'mwdata/' + p, b.length);
  return { SF, fetched, store };
}
const until = async (what: string, ok: () => boolean, ms = 4000) => {
  for (const by = Date.now() + ms; !ok(); await new Promise((r) => setTimeout(r, 10))) if (Date.now() > by) assert.fail(`timed out: ${what}`);
};
const DDS = 'textures/tx_vine_01.dds';
const NIF = 'meshes/f/flora_emp_parasol_03.nif';

test('finding 660: a model the boot already holds in memory still has its textures prefetched', { skip, timeout: 20_000 }, async () => {
  const g = game({ [NIF]: model(4000, 'Tx_vine_01.tga'), [DDS]: new Uint8Array(500) });
  await g.SF.preload([{ path: '/mwdata/' + NIF }]); // the boot's list: into the store and the page's memory
  assert.equal(g.SF.stats().cached, 1, 'the model is in the page\'s memory');
  g.SF.prefetchPaths([NIF], undefined, false, 'area');
  await until('the texture its model names is fetched', () => g.fetched.includes(`${DDS}@0`));
  assert.equal(g.fetched.filter((f) => f === `${NIF}@0`).length, 1, 'the model itself is not downloaded again');
});

test('finding 660: a model whose chunk an earlier request named still has its textures prefetched', { skip, timeout: 20_000 }, async () => {
  // Two models share a 2 MB piece of the file, as in an archive: the first request names it.
  const g = game({ [NIF]: model(4000, 'Tx_vine_01.tga'), [DDS]: new Uint8Array(500) });
  g.SF.prefetchPaths([NIF], false); // a texture-less pass over the same chunk
  await until('the chunk is stored', () => g.store.size === 1);
  g.SF.prefetchPaths([NIF], undefined, false);
  await until('the texture its model names is fetched', () => g.fetched.includes(`${DDS}@0`));
  assert.equal(g.fetched.filter((f) => f === `${NIF}@0`).length, 1, 'the model itself is not downloaded again');
});

test('finding 660: a chunk that is nowhere on this device is not downloaded for the scan', { skip, timeout: 20_000 }, async () => {
  const g = game({ [NIF]: model(4000, 'Tx_vine_01.tga'), [DDS]: new Uint8Array(500), 'meshes/x/late.nif': model(CHUNK + 10, 'x') });
  await g.SF.preload([{ path: '/mwdata/' + NIF }]);
  g.store.clear(); // storage evicted by the browser, the page still holds the bytes
  g.SF.prefetchPaths([NIF], undefined, false);
  g.SF.prefetchPaths(['meshes/x/late.nif'], undefined, false);
  await until('the next request runs', () => g.fetched.some((f) => f.startsWith('meshes/x/late.nif')));
  assert.equal(g.fetched.filter((f) => f === `${NIF}@0`).length, 1, 'not fetched again');
});
