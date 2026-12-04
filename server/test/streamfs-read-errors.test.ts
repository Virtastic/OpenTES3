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
  srcMatch(branch, /const fromFile = [^;]*\bckey \? await opfsGetInTime\(/, 'the file store answers the game within a deadline'); // OT3-648: unless the cell prefetch's fetch answered (fromPf)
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
  const loop = /while \(Atomics\.load\(S\.ctrl, 0\) !== gen\) \{([\s\S]*?)\n    \}\n/.exec(sfs);
  assert.ok(loop, 'the wait loop');
  srcMatch(loop[1]!, /if \(src\.url && Atomics\.load\(S\.ctrl, 5\) < gen && performance\.now\(\) - t0 > ACK_MS\) \{\s*Atomics\.store\(S\.ctrl, 6, gen\);/);
  srcMatch(loop[1]!, /own = syncRange\(src\.url, start, end\);\s*break;/);
  srcMatch(loop[1]!, /Atomics\.store\(S\.ctrl, 6, gen\); \/\/ given up/, 'the 70 s timeout gives the read up too');
  srcMatch(sfs, /const ACK_MS = 4000;/);
  srcMatch(sfs, /const ctrlBuf = new SharedArrayBuffer\(32\);/, 'room for ctrl[5] and ctrl[6]');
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
