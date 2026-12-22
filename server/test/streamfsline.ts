// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The real worker source of play/streamfs.js on a line of a given speed, on a clock of its own: every
// request under way shares the line equally, time passes only when nothing else is left to do, so a
// two-minute load is simulated in under a second and the machine's own load changes nothing.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
export const skip = existsSync(SFS) ? false : 'play/ is not in this build context';
export const CHUNK = 2048 * 1024;
const PIECE = 32 * 1024, RTT = 60;

type Msg = Record<string, any>;
type Timer = { t: number; n: number; f: () => void; off?: boolean };
type Flow = { left: number; credit: number; ready: number[]; want: ((v: { value?: Uint8Array; done: boolean }) => void) | null; fail: ((e: Error) => void) | null; dead: boolean };
export type Req = { start: number; end: number; at: number; got: number; cut: boolean };

/** One hosted file of 800 MB. `stored`: the offsets the browser's file store already holds (undefined: no such store, the Cache API).
 *  `silent`: the store's files whose opening the browser never answers (finding 883). */
export function line(mbit: number, stored?: number[], silent?: RegExp) {
  const tpl = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(readFileSync(SFS, 'utf8'));
  assert.ok(tpl, 'workerSource() template not found');
  const FILE = { url: 'https://h/mwdata/m.bsa', pkey: 'm', key: 'm.bsa', size: 400 * CHUNK };

  let now = 1_000_000, n = 0;
  const timers: Timer[] = [];
  const setT = (f: () => void, ms = 0): Timer => { const e = { t: now + ms, n: n++, f }; timers.push(e); return e; };
  const clearT = (e?: Timer) => { if (e) e.off = true; };
  const setI = (f: () => void, ms: number) => { const h = setT(() => {}, 0); const tick = () => { if (h.off) return; f(); setT(tick, ms); }; setT(tick, ms); return h; };

  const perMs = mbit * 1e6 / 8 / 1000, flows = new Set<Flow>(), requests: Req[] = [];
  let last = now, due: Timer | undefined;
  const pump = (f: Flow, r: Req) => {
    for (let p; f.left && f.credit >= (p = Math.min(PIECE, f.left)) - 1e-6;) { f.credit -= p; f.left -= p; r.got += p; f.ready.push(p); }
    if (!f.left) flows.delete(f);
    if (f.want && f.ready.length) { const w = f.want; f.want = null; w({ value: new Uint8Array(f.ready.shift()!), done: false }); }
  };
  const reqOf = new Map<Flow, Req>();
  const share = () => {
    const each = flows.size ? perMs * (now - last) / flows.size : 0;
    last = now;
    for (const f of [...flows]) { f.credit += each; pump(f, reqOf.get(f)!); }
    clearT(due);
    if (flows.size) due = setT(share, Math.max(0.01, Math.min(...[...flows].map((f) => Math.min(PIECE, f.left) - f.credit)) * flows.size / perMs));
  };
  const fetch = (_url: string, o: { headers: Record<string, string>; signal: AbortSignal }) => new Promise((ok, no) => {
    const [start, to] = /bytes=(\d+)-(\d+)/.exec(o.headers.Range!)!.slice(1).map(Number) as [number, number];
    const r: Req = { start, end: to + 1, at: now, got: 0, cut: false };
    const f: Flow = { left: to + 1 - start, credit: 0, ready: [], want: null, fail: null, dead: false };
    requests.push(r); reqOf.set(f, r);
    const err = Object.assign(new Error('aborted'), { name: 'AbortError' });
    o.signal.addEventListener('abort', () => { share(); flows.delete(f); share(); f.dead = r.cut = true; no(err); f.fail?.(err); });
    setT(() => {
      if (f.dead) return;
      share(); flows.add(f); share();
      ok({ ok: true, status: 206, headers: { get: () => null }, body: { getReader: () => ({
        cancel: async () => {},
        read: () => new Promise((k, x) => {
          if (f.dead) return x(err);
          if (f.ready.length) return k({ value: new Uint8Array(f.ready.shift()!), done: false });
          if (!f.left) return k({ done: true });
          f.want = k; f.fail = x;
        }),
      }) } });
    }, RTT);
  });

  const cached = new Map<string, Uint8Array>();
  const caches = { open: async () => ({
    match: async (k: string) => (cached.has(k) ? { arrayBuffer: async () => cached.get(k)!.slice().buffer } : undefined),
    put: async (k: string, r: { b: Uint8Array }) => { cached.set(k, r.b); },
    delete: async (k: string) => cached.delete(k),
  }) };
  // The file store: <name>.dat (what is written where) and <name>.map (a flag byte a chunk).
  const flags = new Uint8Array(400);
  for (const s of stored ?? []) flags[s / CHUNK] = 1;
  const handle = (map: boolean) => ({
    getSize: () => flags.length, flush: () => {}, close: () => {},
    read: (b: Uint8Array, o: { at: number }) => { if (map) b.set(flags.subarray(o.at, o.at + b.length)); return b.length; },
    write: (b: Uint8Array, o: { at: number }) => { if (map) flags.set(b, o.at); return b.length; },
  });
  const dir = { getDirectoryHandle: async () => dir, getFileHandle: async (name: string) => ({ createSyncAccessHandle: () => (silent?.test(name) ? new Promise<never>(() => {}) : Promise.resolve(handle(name.endsWith('.map')))) }) };
  const navigator = stored ? { storage: { getDirectory: async () => dir } } : {};

  const said: Msg[] = [];
  const post = new Function('postMessage', 'fetch', 'caches', 'navigator', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'Response',
    `let onmessage;\n${tpl[1]!}\nreturn onmessage;`)((d: Msg) => said.push(d), fetch, caches, navigator, setT, clearT, setI, clearT,
    { now: () => now }, class { constructor(public b: Uint8Array) {} }) as (e: { data: Msg }) => void;
  const ctrl = new Int32Array(new SharedArrayBuffer(64)), data = new Uint8Array(new SharedArrayBuffer(CHUNK));
  post({ data: { init: 1, ctrl: ctrl.buffer, data: data.buffer, t0: now } });

  /** Runs the clock until `ok`; false when nothing is left that could make it so. */
  const run = async (ok: () => boolean) => {
    for (;;) {
      for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
      if (ok()) return true;
      timers.sort((a, b) => a.t - b.t || a.n - b.n);
      while (timers[0]?.off) timers.shift();
      const e = timers.shift();
      if (!e) return false;
      now = Math.max(now, e.t);
      e.f();
    }
  };
  let gen = 0;
  return {
    requests, said, flags,
    now: () => now,
    wait: (ms: number) => { const t = now + ms; setT(() => {}, ms); return run(() => now >= t); },
    prefetch: (offs: number[], urgent: boolean) => post({ data: { prefetch: 1, id: 1, urgent: urgent ? 1 : undefined, chunk: CHUNK, files: [{ ...FILE, offs }], meshes: [] } }),
    /** A sound that waits for its bytes (StreamFS.soon). */
    soon: (offs: number[]) => post({ data: { soon: offs.map((start) => ({ url: FILE.url, pkey: FILE.pkey, start, end: start + CHUNK, chunk: CHUNK })), id: 3 } }),
    preload: (offs: number[]) => post({ data: { preload: [{ ...FILE, offs }], chunk: CHUNK, id: 2 } }),
    /** The game's own read: how long the page is blocked in it, and whether it got its bytes. */
    read: async (start: number, next = false) => {
      const t = now, g = ++gen;
      post({ data: { ...FILE, start, end: start + CHUNK, gen: g, chunk: CHUNK, next: next ? { start: start + CHUNK, end: start + 2 * CHUNK } : null } });
      setT(() => {}, 70_000); // fetchChunkSync gives up here
      await run(() => Atomics.load(ctrl, 0) === g || now >= t + 70_000);
      return { ms: now - t, ok: Atomics.load(ctrl, 0) === g && ctrl[1] === CHUNK };
    },
  };
}
