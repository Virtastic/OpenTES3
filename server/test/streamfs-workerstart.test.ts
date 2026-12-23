// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1343: the worker that reads the game's files was made once. One that never came up cost the player 4 s for
// every file that was not in memory yet, for the whole session, and the boot's download its full three minutes.
// The page's half of play/streamfs.js with workers that come up or do not; the clock is simulated.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
const skip = existsSync(SFS) ? false : 'play/ is not in this build context';
const CHUNK = 2 * 1024 * 1024;

/** ups[n]: does the n-th worker come up (the last one stands for all after it). 'late': only when g.wake() is called. */
let failNext = 0; // so many of the page's own requests fail
let takes = 40; // ms, each of them
function page(...ups: (boolean | 'late' | 'error')[]) {
  let now = 0;
  const timers: { at: number; f: () => void }[] = [], made: any[] = [];
  const run = (ms: number) => { // the page is free for ms: its timers and the workers' answers
    for (const to = now + ms; ;) {
      timers.sort((a, b) => a.at - b.at);
      if (!timers.length || timers[0]!.at > to) { now = to; return; }
      const t = timers.shift()!;
      now = Math.max(now, t.at); t.f();
    }
  };
  const later = (f: () => void, ms = 0) => { const t = { at: now + ms, f }; timers.push(t); return t; };
  class Worker {
    onmessage: any; onerror: any; got: any[] = []; up: any; ended = false; ctrl: any; data: any;
    constructor() { this.up = ups[Math.min(made.length, ups.length - 1)]; made.push(this); if (this.up === 'error') { this.up = false; later(() => this.onerror?.({ message: 'no script' }), 10); } }
    postMessage(m: any) { this.got.push(m); if (this.up === true) this.take(m); }
    wake() { this.up = true; for (const m of this.got) this.take(m); }
    terminate() { this.ended = true; this.up = false; }
    take(m: any) {
      if (m.init) { this.ctrl = new Int32Array(m.ctrl); this.data = new Uint8Array(m.data); Atomics.add(this.ctrl, 7, 1); return; }
      if (m.own) { const hd = new Int32Array(m.own, 0, 8); new Uint8Array(m.own, 32).fill(1, 0, m.end - m.start); Atomics.store(hd, 5, 1); Atomics.store(hd, 0, 1); }
      if (m.gen !== undefined && !m.own && m.gen > Atomics.load(this.ctrl, 6)) { this.data.fill(1, 0, m.end - m.start); this.ctrl[1] = m.end - m.start; Atomics.store(this.ctrl, 5, m.gen); Atomics.store(this.ctrl, 0, m.gen); }
      if (m.preload) later(() => this.onmessage({ data: { preload: m.id, end: true, done: 1, total: 1, bytes: 5, have: 5 } }), 5);
    }
  }
  const asked: number[] = [];
  class XMLHttpRequest { status = 206; responseText = ''; a = 0; b = 0; open() {} overrideMimeType() {} setRequestHeader(_: string, v: string) { [this.a, this.b] = /(\d+)-(\d+)/.exec(v)!.slice(1).map(Number) as [number, number]; }
    send() { asked.push(now); now += takes; if (failNext > 0) { failNext--; throw new Error('NetworkError'); } this.responseText = '\x02'.repeat(this.b - this.a + 1); } }
  const window: Record<string, any> = { __omwLruDefault: 48 }, location = { href: 'https://h/', origin: 'https://h', search: '' };
  let node: any;
  new Function('window', 'self', 'location', 'navigator', 'Worker', 'Blob', 'URL', 'FS', 'caches', 'XMLHttpRequest', 'performance', 'setTimeout', 'clearTimeout', readFileSync(SFS, 'utf8'))(
    window, { crossOriginIsolated: true }, location, {}, Worker, class {}, Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }),
    { createFile: () => (node = { node_ops: {}, stream_ops: {} }), ErrnoError: class {} }, {}, XMLHttpRequest, { now: () => (now += 0.5) }, later, (t: any) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); });
  const SF = window.StreamFS;
  SF.init();
  SF.mount('/mwdata/m.bsa', '/mwdata/m.bsa', 60 * CHUNK);
  /** The engine's read of piece i: who brought it (1 the worker, 2 the page) and how long the game stood still. */
  const read = (i: number) => { const b = new Uint8Array(16), t = now; node.stream_ops.read({ node, position: 0 }, b, 0, 16, i * CHUNK); return { by: b[0], ms: now - t }; };
  /** Does the page ask its worker for a piece the short way (finding 1215)? */
  const bites = () => made.at(-1).got.filter((m: any) => m.own).length;
  return { SF, made, asked, run, read, bites };
}

test('1343: a worker that comes up is made once', { skip }, () => {
  const g = page(true);
  g.run(20_000);
  assert.equal(g.read(1).by, 1);
  assert.equal(g.made.length, 1);
});

for (const first of [false, 'error'] as const) {
  test(`1343: a worker that ${first ? 'fails to start' : 'never says that it is up'} is made once more, and gets what the first was told`, { skip }, async () => {
    const g = page(first, true);
    const boot = g.SF.preload([{ path: '/mwdata/m.bsa' }], null, 180_000);
    g.run(first ? 1000 : 6000);
    assert.equal(g.made.length, 2);
    assert.ok(g.made[0].ended, 'the first cannot wake up beside it');
    g.run(100);
    assert.equal((await boot).bytes, 5, 'the boot\'s download goes on in the second');
    const r = g.read(3);
    assert.ok(r.by === 1 && r.ms < 50, `${r.ms} ms`);
  });
}

test('1343: no worker at all: one wait of 4 s, then the page reads at once, and the boot does not wait for its download', { skip }, async () => {
  const g = page(false);
  const boot = g.SF.preload([{ path: '/mwdata/m.bsa' }], null, 180_000);
  const r = [1, 2, 3, 4].map((i) => g.read(i));
  assert.deepEqual(r.map((x) => x.by), [2, 2, 2, 2]);
  assert.ok(r[0]!.ms > 3900 && r[0]!.ms < 4200, `${r[0]!.ms} ms`);
  for (const x of r.slice(1)) assert.ok(x.ms < 100, `${x.ms} ms`);
  g.run(15_000);
  assert.equal(g.made.length, 2, 'two starts, no more');
  assert.equal(await boot, null, 'given up after seconds, not after three minutes');
});

test('1343: a second worker that is only slow is used from the moment it is up', { skip }, () => {
  const g = page(false, 'late');
  g.read(1);
  g.run(15_000);
  assert.equal(g.read(2).by, 2);
  assert.ok(!g.made[1].ended);
  g.made[1].wake();
  g.run(10);
  assert.equal(g.read(3).by, 1);
});

test('1343: reading by itself the page tries again after a fault of the line', { skip }, () => {
  const g = page(false);
  g.read(1);
  failNext = 2;
  try { assert.equal(g.read(2).by, 2); } finally { failNext = 0; }
});

test('1343: the second worker is asked the short way too, although the first took both of its places with it', { skip }, () => {
  const g = page(false, true);
  g.read(1);
  g.run(6000);
  assert.equal(g.made.length, 2);
  const was = g.bites();
  g.read(9);
  assert.equal(g.bites(), was + 1);
});

test('1514: a worker that stops in the middle of the game costs 4 s once, not for every piece, and is used again when it counts', { skip }, () => {
  const g = page(true);
  g.run(20_000);
  assert.equal(g.read(1).by, 1);
  const w = g.made[0];
  w.up = false; // hears, and does nothing
  const r = [2, 3, 4, 5].map((i) => g.read(i));
  assert.deepEqual(r.map((x) => x.by), [2, 2, 2, 2]);
  assert.ok(r[0]!.ms > 3900 && r[0]!.ms < 4200, `${r[0]!.ms} ms`);
  for (const x of r.slice(1)) assert.ok(x.ms < 100, `${x.ms} ms`);
  w.up = true;
  Atomics.add(w.ctrl, 7, 1); // it picks up what was asked of it: play/streamfs.js wants()
  const back = g.read(6);
  assert.ok(back.by === 1 && back.ms < 100, `${back.by}, ${back.ms} ms`);
});

test('1547: a worker that stopped: a voice is read by the page, and nobody is waited for, until it counts again', { skip }, () => {
  const g = page(true);
  g.SF.mount('/mwdata/sound/a.mp3', '/mwdata/sound/a.mp3', 9000);
  g.SF.mount('/mwdata/sound/b.mp3', '/mwdata/sound/b.mp3', 9000);
  g.SF.mount('/mwdata/m.bsa', '/mwdata/m.bsa', 60 * CHUNK); // the one g.read() reads
  g.run(20_000);
  assert.equal(g.SF.soon('sound/a.mp3'), 0, 'on its way');
  g.SF.prefetchPaths(['sound/b.mp3'], undefined, true, 'body:x');
  assert.equal(g.SF.arrived('body:x'), 0);
  const w = g.made[0];
  w.up = false;
  assert.equal(g.read(3).by, 2, 'the page finds it stopped');
  assert.equal(g.SF.soon('sound/a.mp3'), 1, 'not "on its way" for the rest of the session');
  assert.equal(g.SF.arrived('body:x'), 1);
  w.up = true; Atomics.add(w.ctrl, 7, 1);
  assert.equal(g.SF.soon('sound/a.mp3'), 0, 'it lives: not read with the game standing still');
});

test('1514: the page asks no more after 70 s, as the worker', { skip }, () => {
  const g = page(false);
  g.read(1);
  failNext = 4; takes = 40_000;
  try {
    const n = g.asked.length;
    assert.throws(() => g.read(2), /NetworkError/);
    assert.equal(g.asked.length - n, 2, 'two of 40 s, not four');
  } finally { failNext = 0; takes = 40; }
});
