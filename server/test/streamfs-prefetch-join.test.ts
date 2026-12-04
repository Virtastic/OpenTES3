// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-648: a cell crossing on a slow link read the next cell's chunks TWICE. The cell prefetch
// (Scene::prefetchNearbyFiles -> StreamFS.prefetchPaths -> the worker's prefetchFiles) was still
// pulling a chunk when the player crossed and the engine read the same chunk: the game's read
// fetched it again from byte 0 beside the prefetch, and the prefetch gave its half-downloaded copy
// up 1.5 s later (it yields to a game read). The game's read now joins the fetch under way. Runs
// the real worker source (play/streamfs.js workerSource) against a fake fetch and Cache API.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
const skip = existsSync(SFS) ? false : 'play/ is not in this build context';
const CHUNK = 64;

type Msg = Record<string, unknown>;
interface Pending { url: string; range: string; release: () => void; aborted: boolean }

function boot() {
  const sfs = readFileSync(SFS, 'utf8');
  const m = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(sfs);
  assert.ok(m, 'workerSource() template not found');
  const posted: Msg[] = [];
  const fetches: Pending[] = [];
  const bytesOf = (start: number, end: number) => Uint8Array.from({ length: end - start }, (_, i) => (start + i) & 0xff);
  // Every fetch hangs until the test releases it, and honours its abort signal.
  const fakeFetch = (url: string, opts: { headers: Record<string, string>; signal: AbortSignal }) => new Promise((resolve, reject) => {
    const range = opts.headers.Range!;
    const [a, b] = /bytes=(\d+)-(\d+)/.exec(range)!.slice(1).map(Number) as [number, number];
    const p: Pending = { url, range, aborted: false, release: () => resolve(new Response(bytesOf(a, b + 1), { status: 206 })) };
    opts.signal.addEventListener('abort', () => { p.aborted = true; reject(new DOMException('aborted', 'AbortError')); });
    fetches.push(p);
  });
  const mem = new Map<string, Uint8Array>();
  const fakeCaches = { open: async () => ({
    match: async (k: string) => (mem.has(k) ? new Response(mem.get(k)!) : undefined),
    put: async (k: string, r: Response) => { mem.set(k, new Uint8Array(await r.arrayBuffer())); },
    delete: async (k: string) => mem.delete(k),
  }) };
  const onmessage = new Function('postMessage', 'fetch', 'caches', 'navigator',
    `let onmessage;\n${m[1]!}\nreturn onmessage;`)(
    (x: Msg) => posted.push(x), fakeFetch, fakeCaches, {}) as (e: { data: Msg }) => Promise<void>;
  const ctrl = new Int32Array(new SharedArrayBuffer(32));
  const data = new Uint8Array(new SharedArrayBuffer(CHUNK));
  void onmessage({ data: { init: 1, ctrl: ctrl.buffer, data: data.buffer, t0: Date.now() } });
  return { onmessage, posted, fetches, ctrl, data, bytesOf, mem };
}
const until = async (what: string, ok: () => boolean, ms = 5000) => {
  for (const by = Date.now() + ms; !ok(); await new Promise((r) => setTimeout(r, 10))) if (Date.now() > by) assert.fail(`timed out: ${what}`);
};
const url = 'http://x/data/Morrowind.bsa';
const pkey = url + '#1000';

test('OT3-648: the game reading a chunk the cell prefetch is fetching joins that fetch, past the 1.5 s yield', { skip, timeout: 20_000 }, async () => {
  const w = boot();
  void w.onmessage({ data: { prefetch: 1, id: 7, chunk: CHUNK, meshes: [], files: [{ url, pkey, size: 1000, offs: [128] }] } });
  await until('the prefetch fetches the chunk', () => w.fetches.length === 1);
  // The player crosses: the engine reads the same chunk.
  const read = w.onmessage({ data: { url, pkey, start: 128, end: 192, gen: 1, chunk: CHUNK, next: null } });
  await new Promise((r) => setTimeout(r, 1800)); // past the bg fetch's 1.5 s yield
  assert.equal(w.fetches[0]!.aborted, false, 'the prefetch did not give the chunk up');
  w.fetches[0]!.release();
  await read;
  assert.equal(Atomics.load(w.ctrl, 0), 1, 'the game read completed');
  assert.equal(w.ctrl[1], CHUNK);
  assert.deepEqual(w.data.subarray(0, CHUNK), w.bytesOf(128, 192), 'with the prefetch\'s bytes');
  assert.equal(w.fetches.length, 1, 'one network fetch for the chunk, not two');
  assert.ok(w.posted.some((p) => p.pfJoined === 1), 'the join is reported to the page (StreamFS stats pfJoined)');
  await until('the prefetch finishes', () => w.posted.some((p) => p.prefetched === 7));
});

test('OT3-648: a prefetch of ANOTHER chunk still yields to the game\'s read, and fetches again after', { skip, timeout: 20_000 }, async () => {
  const w = boot();
  void w.onmessage({ data: { prefetch: 1, id: 8, chunk: CHUNK, meshes: [], files: [{ url, pkey, size: 1000, offs: [0] }] } });
  await until('the prefetch fetches chunk 0', () => w.fetches.length === 1);
  const read = w.onmessage({ data: { url, pkey, start: 256, end: 320, gen: 1, chunk: CHUNK, next: null } });
  await until('the game read goes to the network (after the 150 ms hedge)', () => w.fetches.length === 2);
  await until('the prefetch yields after 1.5 s', () => w.fetches[0]!.aborted, 4000);
  w.fetches[1]!.release();
  await read;
  assert.equal(Atomics.load(w.ctrl, 0), 1);
  assert.deepEqual(w.data.subarray(0, CHUNK), w.bytesOf(256, 320));
  await until('the prefetch requeues chunk 0', () => w.fetches.length === 3);
  srcMatch(w.fetches[2]!.range, /^bytes=0-63$/);
  w.fetches[2]!.release();
  await until('the prefetch finishes', () => w.posted.some((p) => p.prefetched === 8));
  assert.ok(!w.posted.some((p) => p.pfJoined), 'nothing joined');
});

// OT3-482: the cell the game is loading NOW is named as its loading screen starts (urgent). The
// engine's own reads block the game one miss at a time; the urgent prefetch must fetch beside
// them (not stand aside), never yield, and join a background prefetch of the same chunk.
test('OT3-482: an urgent prefetch fetches beside a pending game read, four at a time, and never yields', { skip, timeout: 20_000 }, async () => {
  const w = boot();
  // The game is blocked on chunk 512 (the load's first read).
  const read = w.onmessage({ data: { url, pkey, start: 512, end: 576, gen: 1, chunk: CHUNK, next: null } });
  await until('the game read goes to the network', () => w.fetches.length === 1);
  void w.onmessage({ data: { prefetch: 1, urgent: 1, id: 9, chunk: CHUNK, meshes: [], files: [{ url, pkey, size: 1000, offs: [0, 64, 128, 192, 256] }] } });
  await until('four urgent chunks in flight beside the game read', () => w.fetches.length === 5, 2000);
  await new Promise((r) => setTimeout(r, 1800)); // past a background fetch's 1.5 s yield
  assert.ok(w.fetches.slice(1).every((f) => !f.aborted), 'no urgent chunk was given up for the game read');
  for (const f of w.fetches) f.release();
  await read;
  await until('the fifth chunk', () => w.fetches.length === 6);
  w.fetches[5]!.release();
  await until('the urgent prefetch finishes', () => w.posted.some((p) => p.prefetched === 9));
  assert.equal((w.posted.find((p) => p.prefetched === 9) as { fetched: number }).fetched, 5);
});

test('OT3-482: an urgent prefetch joins a background prefetch of the same chunk instead of fetching it twice', { skip, timeout: 20_000 }, async () => {
  const w = boot();
  void w.onmessage({ data: { prefetch: 1, id: 10, chunk: CHUNK, meshes: [], files: [{ url, pkey, size: 1000, offs: [0] }] } });
  await until('the background prefetch fetches chunk 0', () => w.fetches.length === 1);
  void w.onmessage({ data: { prefetch: 1, urgent: 1, id: 11, chunk: CHUNK, meshes: [], files: [{ url, pkey, size: 1000, offs: [0] }] } });
  // A game read of another chunk: the background fetch would yield after 1.5 s, but the urgent
  // job has marked it wanted, so it does not.
  const read = w.onmessage({ data: { url, pkey, start: 256, end: 320, gen: 1, chunk: CHUNK, next: null } });
  await until('the game read goes to the network', () => w.fetches.length === 2);
  await new Promise((r) => setTimeout(r, 1800));
  assert.equal(w.fetches[0]!.aborted, false, 'the joined background fetch was not given up');
  assert.equal(w.fetches.filter((f) => /^bytes=0-63$/.test(f.range)).length, 1, 'chunk 0 fetched once');
  for (const f of w.fetches) f.release();
  await read;
  await until('both prefetches finish', () => w.posted.some((p) => p.prefetched === 10) && w.posted.some((p) => p.prefetched === 11));
});
