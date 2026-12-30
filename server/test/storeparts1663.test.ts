// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1663: on a low-memory device a cell border read up to 28 pieces of 2 MB back from the device's own store with
// the game stopped, for files of 20 KB. The whole reader (streamfsreal.ts), with a file store; every byte is compared.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { CHUNK, SIZE, game, skip } from './streamfsreal';

const PART = 512 * 1024, LEN = 11_000;
/** The browser's file store, in the worker's memory; it says how many bytes were read of it (st), and can fall silent. */
const STORE = `
const disk = new Map();
const handle = (name) => ({ createSyncAccessHandle: async () => ({
  getSize: () => (disk.get(name) || []).length,
  read(b, o) { const d = (disk.get(name) || new Uint8Array(0)).subarray(o.at, o.at + b.length); b.set(d); return d.length; },
  write(b, o) { let d = disk.get(name) || new Uint8Array(0); if (d.length < o.at + b.length) { const g = new Uint8Array(o.at + b.length); g.set(d); d = g; } d.set(b, o.at); disk.set(name, d); return b.length; },
  truncate() {}, flush() {}, close() {},
}) });
const dir = { getFileHandle: async (n) => handle(n), getDirectoryHandle: async () => dir, removeEntry: async () => {}, keys: async function* () {}, entries: async function* () {}, values: async function* () {} };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: { getDirectory: async () => dir, estimate: async () => ({ quota: 1e12, usage: 0 }) } } });
`;
async function play(search = '') {
  const src = readFileSync(process.env.SFSRC ?? join(process.cwd(), '..', 'play', 'streamfs.js'), 'utf8');
  const g = await game(search, src.replace(/(function workerSource\(\) \{\s*return `)/, (_, a) => a + STORE));
  const right = (at: number, len = LEN) => assert.equal(g.is(g.read(at, len).b, at, len), 0, `${len} bytes at ${at}`);
  return { ...g, right };
}
type Game = Awaited<ReturnType<typeof play>>;
const run = (name: string, f: (g: Game) => Promise<void>, search = '?lru=1') => test(`1663: ${name}`, { skip, timeout: 120_000 }, async () => {
  const g = await play(search);
  try { await f(g); } finally { await g.close(); }
});
/** Every piece of the file on the device; with ?lru=1 the memory holds the last of them only. */
async function stored(g: Game) {
  for (let s = 0; s < SIZE; s += CHUNK) g.right(s, Math.min(CHUNK, SIZE - s));
  await g.rest(300); // the store is written behind the read
  g.SF.started();
}
const since = (g: Game, was: any) => { const n = g.SF.stats(); return { bytes: n.bytes - was.bytes, misses: n.misses - was.misses, parts: (n.parts || 0) - (was.parts || 0), requests: Atomics.load(g.st, 5) - was.requests }; };
const mark = (g: Game) => ({ ...g.SF.stats(), requests: Atomics.load(g.st, 5) });

run('a piece in the store is read by the part, once, and every byte is right', async (g) => {
  await stored(g);
  const was = mark(g);
  g.right(5 * CHUNK + 1_500_000);
  assert.deepEqual(since(g, was), { bytes: PART, misses: 1, parts: 1, requests: 0 });
  g.right(5 * CHUNK + 1_500_000 + LEN);
  assert.equal(since(g, was).misses, 1, 'the second read is from memory');
  g.right(5 * CHUNK + PART - 5000); // over the edge of two parts
  g.right(6 * CHUNK - 5000); // of two pieces
  g.right(SIZE - 100); // over the end of the file
  g.right(2 * CHUNK + 100, CHUNK + 200); // more than a piece at once
  assert.equal(since(g, was).requests, 0, 'nothing is downloaded');
});

run('what the store does not hold is fetched as a whole piece, as before', async (g) => {
  g.SF.started();
  g.right(5 * CHUNK + 1_500_000);
  assert.equal(g.SF.stats().parts, undefined);
  g.right(5 * CHUNK, CHUNK);
  assert.equal(g.SF.stats().bytes, CHUNK);
});

run('the memory limit holds, counted in bytes', async (g) => {
  await stored(g);
  for (let k = 0; k < 3; k++) for (let at = 0; at < SIZE; at += PART) { g.right(at); assert.ok(g.SF.stats().cached <= 1); }
  const was = mark(g);
  g.right(SIZE - 700_000); g.right(8 * CHUNK); g.right(8 * CHUNK + PART); // the last three, still here
  assert.equal(since(g, was).misses, 0, 'four parts in the room of one piece');
});

run('with ?part=0, whole pieces', async (g) => {
  await stored(g);
  const was = mark(g);
  g.right(5 * CHUNK + 1_500_000);
  assert.deepEqual(since(g, was), { bytes: CHUNK, misses: 1, parts: 0, requests: 0 });
}, '?lru=1&part=0');

test('1663: only with little memory, only once the game runs, and a part gives way to a piece that is being fetched', { skip }, () => {
  const src = readFileSync(join(process.cwd(), '..', 'play', 'streamfs.js'), 'utf8');
  srcMatch(src, /started\(\) \{\s*startMax = 0; S\.partsOn = PART > 0 && \(LRU_MAX <= 48 \|\| !!PART_SET\);[\s\S]{0,400}evict\(\);/);
  srcMatch(src, /async function readPart\(m\) \{[\s\S]{0,200}if \(!pfFlight\.has\([^\n]+\n\s*wants\(1\);/);
});

run('a worker that has stopped costs one wait, and the bytes come from the network', async (g) => {
  await stored(g);
  await g.threads[0]!.terminate();
  const file = Buffer.alloc(CHUNK * 6); // as streamfsreal.ts makes it
  for (let i = 0; i < file.length / 4; i++) file.writeUInt32LE(Math.imul(i + 1, 2654435761) >>> 0, i * 4);
  (globalThis as any).XMLHttpRequest = class { // the page's own request: Node has none that blocks
    status = 206; responseText = ''; open() {} overrideMimeType() {}
    setRequestHeader(_: string, v: string) { const [a, b] = v.slice(6).split('-').map(Number); this.responseText = file.toString('latin1', a, b! + 1); } send() {}
  };
  const t = performance.now();
  g.right(5 * CHUNK + 1_500_000);
  g.right(3 * CHUNK + 1_500_000);
  g.right(1 * CHUNK);
  assert.ok(performance.now() - t < 7000, `${Math.round(performance.now() - t)} ms`);
});
