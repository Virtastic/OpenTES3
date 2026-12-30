// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Purple buildings and holes in the terrain on self-hosted servers (2026-10-27): a streamed read
// that failed mid-game left the engine's caches holding the warning image until the player walked
// away and came back. Two halves, pinned here because streamfs.js is browser code with no module
// boundary: an in-game read failure reaches the engine as EIO (its own failure path, nothing
// cached), and a self-host's warm-up holds only a share of the operator's link.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(SFS) && existsSync(PAGE) ? false : 'play/ is not in this build context';

test('the worker source still parses (it lives in a template literal: a backtick ends it)', { skip }, () => {
  const sfs = readFileSync(SFS, 'utf8');
  const m = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(sfs);
  assert.ok(m, 'workerSource() template not found');
  assert.doesNotThrow(() => new Function(m[1]!));
});

test('an in-game read failure becomes EIO; a boot one still throws for the reload overlay', { skip }, () => {
  const sfs = readFileSync(SFS, 'utf8');
  const read = /read\(stream, buffer, offset, length, position\) \{[\s\S]*?\n      \},/.exec(sfs);
  assert.ok(read, 'makeNode read() not found');
  srcMatch(read[0], /__omwRunning === undefined\) throw e;/);
  srcMatch(read[0], /throw new FS\.ErrnoError\(29/);
});

test('the warm-up rests in proportion to its fetches, at a quarter share on every v2 server', { skip }, () => {
  const sfs = readFileSync(SFS, 'utf8');
  const rest = /const rest = \(ms\) => nap\((.*)\);/.exec(sfs);
  assert.ok(rest, 'rest() not found');
  const fn = new Function('share', 'nap', 'ms', `return nap(${rest[1]!});`);
  const id = (x: number) => x;
  assert.equal(fn(0.25, id, 1000), 3000, 'a quarter share rests three times the fetch');
  assert.equal(fn(1, id, 1000), 30, 'full share keeps the old 30 ms');
  assert.equal(fn(undefined, id, 1000), 30);
  const page = readFileSync(PAGE, 'utf8');
  srcMatch(page, /var share = 0.25;/); // CL10: every v2 server is a self-deployment
  srcMatch(page, /StreamFS\.warm\(plan\.re, plan\.first, share\)/);
});

// OT3-683: a streamed read stalled for the page's full 70 s twice in one boot (s590, sweep 6), the
// worker never answering. Three guards: the worker acks every read before its first await, so the
// page can tell a worker that never got to it (it then reads the range itself, synchronously); the
// file store's open has a deadline in the game's read path; a read the page gave up on is never
// written into the shared buffer afterwards.
function workerSrc(): string {
  const sfs = readFileSync(SFS, 'utf8');
  const m = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(sfs);
  assert.ok(m, 'workerSource() template not found');
  return m[1]!;
}

test('OT3-683: the worker acks a read before its first await, and skips a read the page gave up on', { skip }, () => {
  const w = workerSrc();
  const i = w.indexOf('// m: {url|id, start, end, gen}');
  assert.ok(i > 0, 'the read branch');
  const branch = w.slice(i);
  const ack = branch.indexOf('Atomics.store(ctrl, 5, m.gen);');
  assert.ok(ack > 0 && ack < branch.indexOf('await '), 'ack before the first await');
  assert.equal(branch.match(/if \(m\.gen > Atomics\.load\(ctrl, 6\)\) \{/g)?.length, 2, 'both the bytes and the error are guarded');
  srcMatch(w, /const fromFile = [^;]*\bckey \? await opfsGetInTime\(/, 'the file store answers the game within a deadline'); // OT3-648: unless the cell prefetch's fetch answered (fromPf)
});

test('OT3-683: the file store\'s late answer is a miss, and three in a row switch it off', { skip }, async () => {
  const w = workerSrc();
  const m = /const OPFS_MS = \d+;\s*let opfsStrikes = 0;\s*const opfsGetInTime = [\s\S]*?\n      \};\n/.exec(w);
  assert.ok(m, 'opfsGetInTime block');
  const posted: unknown[] = [];
  const env = new Function('opfsGet', 'nap', 'postMessage', `let opfsOff = false;\n${m[0]}\nreturn { get: opfsGetInTime, off: () => opfsOff };`)(
    (_p: string, s: number) => (s === 0 ? new Promise(() => {}) : Promise.resolve(new Uint8Array([s]))), // chunk 0 never answers
    () => Promise.resolve(), (x: unknown) => posted.push(x)) as { get: (p: string, s: number, e: number, c: number) => Promise<Uint8Array | undefined>; off: () => boolean };
  assert.deepEqual(await env.get('f', 4, 5, 1), new Uint8Array([4]), 'an answer in time is the answer');
  assert.equal(await env.get('f', 0, 1, 1), undefined, 'late: a miss, the network serves it');
  assert.equal(env.off(), false, 'one late answer is not a dead store');
  await env.get('f', 0, 1, 1); await env.get('f', 0, 1, 1);
  assert.equal(env.off(), true, 'three in a row: off for the page');
  assert.deepEqual(posted, [{ store: 'cache', opfsSlow: 1 }]);
});

test('OT3-683: a read the worker never picked up is read on the page by a synchronous range request', { skip }, () => {
  const sfs = readFileSync(SFS, 'utf8');
  const loop = /while \(!chunk && Atomics\.load\(S\.ctrl, 0\) !== gen\) \{([\s\S]*?)\n    \}\n/.exec(sfs);
  assert.ok(loop, 'the wait loop');
  srcMatch(loop[1]!, /if \(stopped \|\| \(src\.url && Atomics\.load\(S\.ctrl, 5\) < gen && performance\.now\(\) - asked > ACK_MS\)\) \{\s*Atomics\.store\(S\.ctrl, 6, gen\);/);
  srcMatch(loop[1]!, /own = syncRange\(src\.url, start, end\);\s*break;/);
  srcMatch(loop[1]!, /Atomics\.store\(S\.ctrl, 6, gen\); \/\/ given up/, 'the 70 s timeout gives the read up too');
  srcMatch(sfs, /const ACK_MS = 4000;/);
  srcMatch(sfs, /const ctrlBuf = new SharedArrayBuffer\(128\),/, 'room for ctrl[0] to ctrl[16]');
  // The decoder, against a fake XHR: a 206 range and a 200 whole file give the same bytes.
  const fn = /function syncRange\(url, start, end\) \{[\s\S]*?\n  \}\n/.exec(sfs);
  assert.ok(fn, 'syncRange');
  const file = Uint8Array.from({ length: 300 }, (_, i) => (i * 7) & 0xff);
  const make = (status: number) => class {
    status = 0; responseText = ''; range = '';
    open() {} overrideMimeType() {}
    setRequestHeader(_k: string, v: string) { this.range = v; }
    send() {
      this.status = status;
      const [a, b] = /bytes=(\d+)-(\d+)/.exec(this.range)!.slice(1).map(Number) as [number, number];
      const bytes = status === 206 ? file.subarray(a, b + 1) : file;
      this.responseText = String.fromCharCode(...bytes); // what x-user-defined hands back, per byte
    }
  };
  for (const status of [206, 200]) {
    const read = new Function('XMLHttpRequest', `${fn[0]}; return syncRange;`)(make(status)) as (u: string, s: number, e: number) => Uint8Array;
    assert.deepEqual(read('u', 100, 228), file.subarray(100, 228), `HTTP ${status}`);
  }
  const bad = new Function('XMLHttpRequest', `${fn[0]}; return syncRange;`)(make(404)) as (u: string, s: number, e: number) => Uint8Array;
  assert.throws(() => bad('u', 0, 10), /direct read HTTP 404/);
});

// readLocalChunk with the reader it uses (finding 1340: a whole-body read waits for the page in Firefox).
const localReader = (w: string) => {
  const at = (name: string) => new RegExp(`async function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n      \\}\\n`).exec(w);
  const a = at('bytesOf'), b = at('readLocalChunk');
  return a && b ? [a[0] + b[0]] : null;
};

test('#268: readLocalChunk refreshes a stale FileSystemFileHandle snapshot on error or short read', { skip }, async () => {
  const w = workerSrc();
  const m = localReader(w);
  assert.ok(m, 'readLocalChunk helper');
  const make = (handles: Map<number, unknown>, files: Map<number, unknown>) =>
    new Function('handles', 'files', m[0]! + '; return readLocalChunk;')(handles, files) as (id: number, s: number, e: number) => Promise<Uint8Array>;

  const payload = Uint8Array.from([10, 20, 30, 40]);
  const goodFile = {
    size: payload.length,
    slice: (s: number, e: number) => new Blob([payload.slice(s, e)]),
  };

  // 1. Stale cached File throws NotReadableError -> evict, re-call handle.getFile(), retry succeeds.
  let getFileCalls = 0;
  const staleErrFile = {
    size: payload.length,
    slice: () => ({ stream: () => { throw new Error('NotReadableError: file changed'); } }),
  };
  const h1 = new Map([[1, { getFile: async () => { getFileCalls++; return goodFile; } }]]);
  const f1 = new Map<number, unknown>([[1, staleErrFile]]);
  const got1 = await make(h1, f1)(1, 1, 3);
  assert.deepEqual(got1, Uint8Array.from([20, 30]));
  assert.equal(getFileCalls, 1, 'handle.getFile() called once to refresh');
  assert.equal(f1.get(1), goodFile, 'fresh File cached');

  // 2. Stale cached File returns a short read -> refresh and retry succeeds.
  const shortFile = {
    size: payload.length,
    slice: () => new Blob([new Uint8Array([99])]),
  };
  const f2 = new Map<number, unknown>([[1, shortFile]]);
  const got2 = await make(h1, f2)(1, 0, 4);
  assert.deepEqual(got2, payload);
  assert.equal(getFileCalls, 2);

  // 3. Failing retry evicts the broken snapshot so later reads can still recover.
  const brokenH = new Map([[2, { getFile: async () => staleErrFile }]]);
  const f3 = new Map<number, unknown>([[2, staleErrFile]]);
  await assert.rejects(() => make(brokenH, f3)(2, 0, 4), /NotReadableError/);
  assert.equal(f3.has(2), false, 'broken snapshot evicted from files cache');

  // 4. mountBlob (no handle in handles) still reads normally and surfaces errors directly.
  const f4 = new Map<number, unknown>([[3, goodFile], [4, staleErrFile]]);
  assert.deepEqual(await make(new Map(), f4)(3, 0, 2), Uint8Array.from([10, 20]));
  await assert.rejects(() => make(new Map(), f4)(4, 0, 2), /NotReadableError/);
});

test('OT3-1813: a refreshed local file that is not the file the game mounted is a read error, never short or foreign bytes', { skip }, async () => {
  const m = localReader(workerSrc());
  assert.ok(m, 'readLocalChunk helper');
  const file = (bytes: number[]) => ({
    size: bytes.length,
    slice: (s: number, e: number) => new Blob([Uint8Array.from(bytes).slice(s, e)]),
  });
  const stale = { size: 4, slice: () => ({ stream: () => { throw new Error('NotReadableError'); } }) };
  const run = async (fresh: unknown, start: number, end: number) => {
    const files = new Map<number, unknown>([[1, stale]]);
    const read = new Function('handles', 'files', m[0]! + '; return readLocalChunk;')(
      new Map([[1, { getFile: async () => fresh }]]), files) as (id: number, s: number, e: number, size: number) => Promise<Uint8Array>;
    // Twice: the second read opens the file with nothing cached, and must judge it the same way.
    const out: string[] = [];
    for (let i = 0; i < 2; i++) out.push(await read(1, start, end, 4).then((b) => [...b].join(), (e: Error) => 'error: ' + e.message));
    return out;
  };
  // Being rewritten (a store's "verify files", a mod update): empty or half there for a while. The
  // page keeps what a read returns, so a short answer would stay for the session.
  for (const half of [[], [1, 2]]) {
    for (const r of await run(file(half), 0, 4)) assert.match(r, /^error: .*changed on disk/, `${half.length} of 4 bytes there`);
  }
  // Another version of the archive: the directory the engine read at boot points elsewhere in it.
  for (const r of await run(file([9, 9, 9, 9, 9, 9]), 0, 4)) assert.match(r, /^error: .*changed on disk/, 'a longer file');
  // The same size with a new time (a backup or a scanner touched it) is the case #268 needs.
  assert.deepEqual(await run(file([1, 2, 3, 4]), 1, 3), ['2,3', '2,3']);
});

test('OT3-1813: a local mount tells the worker the size it was mounted with', { skip }, () => {
  const sfs = readFileSync(SFS, 'utf8');
  const local = /mountLocal\(path, handle, size, stamp\) \{[\s\S]*?\n    \},/.exec(sfs);
  assert.ok(local, 'mountLocal');
  srcMatch(local[0], /const src = \{ id, size \};/);
  srcMatch(workerSrc(), /readLocalChunk\(m\.id, m\.start, m\.end, m\.size\)/);
});
