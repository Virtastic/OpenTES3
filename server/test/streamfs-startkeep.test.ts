// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 925 (OT3-2257): A LOW-MEMORY DEVICE READ THE GAME'S CONTENT FILES TWICE FROM ITS OWN DISK, A PIECE AT A
// TIME, BEFORE THE FIRST FRAME (live 2026-12: 30 reads, 35.6 s, first frame after 45 s). The page keeps 48 pieces
// of 2 MB there; Morrowind.esm, Tribunal.esm and Bloodmoon.esm are 50. The engine goes over them twice while it
// starts (ESMStore::load, then countAllCellRefsAndMarkKeys): whatever the first pass read last pushed out what the
// second reads first, and from there on every piece was gone when its turn came.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';

const SFS = process.env.SFSRC ?? join(process.cwd(), '..', 'play', 'streamfs.js');
const skip = existsSync(SFS) ? false : 'play/ is not in this build context';
const CHUNK = 2 * 1024 * 1024;
const RETAIL = { 'Morrowind.esm': 40, 'Tribunal.esm': 3, 'Bloodmoon.esm': 7 };

/** The page with `keep` pieces of memory, whose worker answers every read at once. */
function page(keep: number) {
  let worker: any = null, ctrl: Int32Array, ask: any = null;
  class FakeWorker {
    onmessage: any = null; onerror: any = null; onmessageerror: any = null;
    constructor() { worker = this; }
    postMessage(m: any) {
      if (m.init) Atomics.add(new Int32Array(m.ctrl), 7, 1); // up (finding 1343)
      if (m.init) ctrl = new Int32Array(m.ctrl);
      else if (m.preload) ask = m;
      else if (m.gen) {
        Atomics.store(ctrl, 5, m.gen);
        if (m.own) Atomics.store(new Int32Array(m.own, 0, 8), 0, 1); // into the read's own buffer (OT3-2209): whole
        else { ctrl[1] = m.end - m.start; Atomics.store(ctrl, 0, m.gen); }
      }
    }
  }
  const nodes = new Map<string, any>();
  const location = { href: 'https://play.example/', origin: 'https://play.example', search: '' };
  const window: Record<string, any> = { location, __omwLruDefault: keep };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: {}, caches: {}, Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }), SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Float64Array,
    Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise, performance, setTimeout, clearTimeout, console,
    FS: { createFile: (_: string, name: string) => { const n = { node_ops: {}, stream_ops: {} }; nodes.set(name, n); return n; }, ErrnoError: class {} },
  });
  vm.runInContext(readFileSync(SFS, 'utf8'), ctx);
  const SF = window.StreamFS;
  SF.init();
  const start = async (content: Record<string, number>, loose: number) => {
    const items = [];
    for (const [n, c] of Object.entries(content)) { SF.mount('/mwdata/' + n, 'mwdata/' + n, c * CHUNK); items.push({ path: '/mwdata/' + n }); }
    for (let i = 0; i < loose; i++) { SF.mount(`/mwdata/step${i}.wav`, `mwdata/step${i}.wav`, 9000); items.push({ path: `/mwdata/step${i}.wav` }); }
    const done = SF.preload(items);
    ask.preload.forEach((f: any, fi: number) => { for (let s = 0; s < f.size; s += CHUNK) worker.onmessage({ data: { preload: ask.id, fi, s, buf: new Uint8Array(Math.min(CHUNK, f.size - s)) } }); });
    worker.onmessage({ data: { preload: ask.id, end: true } });
    await done;
  };
  /** The engine goes over the content files once. */
  const pass = (content: Record<string, number>) => {
    for (const [n, c] of Object.entries(content)) {
      const node = nodes.get(n), stream = { node, position: 0 };
      for (let i = 0; i < c; i++) node.stream_ops.read(stream, new Uint8Array(16), 0, 16, i * CHUNK);
    }
  };
  /** The engine reads the first piece of `n` files the start's download did not bring. */
  const others = (n: number) => { for (let i = 0; i < n; i++) { SF.mount(`/mwdata/other${i}.bsa`, `mwdata/other${i}.bsa`, CHUNK); const node = nodes.get(`other${i}.bsa`); node.stream_ops.read({ node, position: 0 }, new Uint8Array(16), 0, 16, 0); } };
  /** A second download before the engine starts: the page waits for the intro by itself on a slow line (finding 1930). */
  const film = async (n: number) => {
    SF.mount('/mwdata/film.bik', 'mwdata/film.bik', n * CHUNK);
    const done = SF.preload([{ path: '/mwdata/film.bik' }]);
    for (let s = 0; s < n * CHUNK; s += CHUNK) worker.onmessage({ data: { preload: ask.id, fi: 0, s, buf: new Uint8Array(CHUNK) } });
    worker.onmessage({ data: { preload: ask.id, end: true } });
    await done;
  };
  return { SF, start, pass, others, film };
}

test('finding 925: a low-memory start goes over the content files twice and reads none of them back', { skip }, async () => {
  const p = page(48);
  await p.start(RETAIL, 60);
  p.pass(RETAIL); p.pass(RETAIL);
  assert.equal(p.SF.stats().misses, 0, 'pieces read back with the page frozen');
  p.SF.started(); // the loading screen goes
  assert.ok(p.SF.stats().cached <= 48, `${p.SF.stats().cached} pieces kept after the start: the room is given back`);
  p.pass(RETAIL);
  assert.ok(p.SF.stats().cached <= 48, 'and stays given back');
});

test('finding 1349: what the start reads before the content files does not push them out, one after the other', { skip }, async () => {
  for (const n of [9, 20]) { // 9: counted in Firefox, the archives' directories and the first film
    const p = page(48);
    await p.start(RETAIL, 60);
    p.others(n);
    p.pass(RETAIL); p.pass(RETAIL);
    assert.equal(p.SF.stats().misses, n, 'only those themselves: no piece of the content files is read back');
  }
});

test('finding 1930: the intro waited for in a second download leaves the content files their room, and still goes before them', { skip }, async () => {
  for (const n of [9, 20]) {
    const p = page(48);
    await p.start(RETAIL, 60);
    await p.film(13);
    p.others(n);
    p.pass(RETAIL); p.pass(RETAIL);
    assert.equal(p.SF.stats().misses - n, 0, `pieces of the content files read back with the page frozen, ${n} other reads`);
    p.SF.started();
    assert.ok(p.SF.stats().cached <= 48, 'and the room is given back');
  }
});

test('finding 925: the page ends it when the loading screen goes', { skip }, () => {
  srcMatch(readFileSync(join(process.cwd(), '..', 'play', 'index.html'), 'utf8'), /StreamFS\.record\(false\); window\.StreamFS\.started\(\);/);
});

test('finding 925: a device with room keeps what it kept, and content files too big to hold cost no memory', { skip }, async () => {
  const roomy = page(192);
  await roomy.start(RETAIL, 60);
  roomy.pass(RETAIL); roomy.pass(RETAIL);
  assert.equal(roomy.SF.stats().misses, 0);
  roomy.SF.started();
  assert.equal(roomy.SF.stats().cached, 51, 'nothing is thrown away: 50 pieces and 0.5 MB of steps (finding 1668: by their bytes)');
  const big = page(48);
  await big.start({ ...RETAIL, 'Rebuilt.esm': 120 }, 0);
  assert.ok(big.SF.stats().cached <= 48, `${big.SF.stats().cached} pieces: half of them kept would help neither pass`);
});
