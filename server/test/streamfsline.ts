// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The real worker source of play/streamfs.js on a line of a given speed, on a clock of its own: every
// request under way shares the line equally, time passes only when nothing else is left to do, so a
// two-minute load is simulated in under a second and the machine's own load changes nothing.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SFS = process.env.SFSRC ?? join(process.cwd(), '..', 'play', 'streamfs.js');
export const skip = existsSync(SFS) ? false : 'play/ is not in this build context';
export const CHUNK = 2048 * 1024;
const PIECE = 32 * 1024, RTT = 60;

type Msg = Record<string, any>;
type Timer = { t: number; n: number; f: () => void; off?: boolean };
type Flow = { left: number; credit: number; ready: [number, number][]; want: ((v: { value?: Uint8Array; done: boolean }) => void) | null; fail: ((e: Error) => void) | null; dead: boolean };
export type Req = { start: number; end: number; at: number; got: number; cut: boolean };

/** What the file holds: every 4 KB block its own number. */
export const byteAt = (o: number) => (o >> 12) % 251;
const bytes = (at: number, n: number) => { const b = new Uint8Array(n); for (let o = at; o < at + n; o = (o | 4095) + 1) b.fill(byteAt(o), o - at, Math.min(n, (o | 4095) + 1 - at)); return b; };

/** One hosted file of 800 MB. `stored`: the offsets the browser's file store already holds (undefined: no such store, the Cache API).
 *  `silent`: the store's files whose opening the browser never answers (finding 883).
 *  `texts`: words that lie in the file, and where (a model's texture names).
 *  `disk`: what a flush costs the worker, and what the store was told, in order; `each`: the loading screen is still up (finding 1664);
 *  `calm`: ?storewait=1, `closeMs`: what closing a file costs, `stuck`: the browser never answers when the older store is to go (finding 1342). `init`: more of the page's first message, a switch. */
export function line(mbit: number, stored?: number[], silent?: RegExp, disk?: { flushMs: number; log: string[]; each?: boolean; calm?: boolean; closeMs?: number; stuck?: boolean }, texts: [number, string][] = [], init: Msg = {}) {
  const tpl = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(readFileSync(SFS, 'utf8'));
  assert.ok(tpl, 'workerSource() template not found');
  const FILE = { url: 'https://h/mwdata/m.bsa', pkey: 'm', key: 'm.bsa', size: 400 * CHUNK };

  const piece = (at: number, n: number) => { const b = bytes(at, n); for (const [t, s] of texts) for (let i = 0; i < s.length; i++) if (t + i >= at && t + i < at + n) b[t + i - at] = s.charCodeAt(i); return b; };
  let now = 1_000_000, n = 0;
  const timers: Timer[] = [];
  const setT = (f: () => void, ms = 0): Timer => { const e = { t: now + ms, n: n++, f }; timers.push(e); return e; };
  const clearT = (e?: Timer) => { if (e) e.off = true; };
  const setI = (f: () => void, ms: number) => { const h = setT(() => {}, 0); const tick = () => { if (h.off) return; f(); setT(tick, ms); }; setT(tick, ms); return h; };

  let perMs = mbit * 1e6 / 8 / 1000;
  const flows = new Set<Flow>(), requests: Req[] = [], faults: number[] = [], broken = new Map<number, number>(), version = { n: 1, whole: false };
  let last = now, due: Timer | undefined;
  const pump = (f: Flow, r: Req) => {
    for (let p; f.left && f.credit >= (p = Math.min(PIECE, f.left)) - 1e-6;) { f.credit -= p; f.ready.push([r.end - f.left, p]); f.left -= p; r.got += p; }
    if (!f.left) flows.delete(f);
    if (f.want && f.ready.length) { const w = f.want; f.want = null; w({ value: piece(...f.ready.shift()!), done: false }); }
  };
  const reqOf = new Map<Flow, Req>();
  const share = () => {
    const each = flows.size ? perMs * (now - last) / flows.size : 0;
    last = now;
    for (const f of [...flows]) { f.credit += each; pump(f, reqOf.get(f)!); }
    clearT(due);
    if (flows.size && perMs) due = setT(share, Math.max(0.01, Math.min(...[...flows].map((f) => Math.min(PIECE, f.left) - f.credit)) * flows.size / perMs));
  };
  const fetch = (_url: string, o: { headers: Record<string, string>; signal: AbortSignal }) => new Promise((ok, no) => {
    let [start, to] = /bytes=(\d+)-(\d+)/.exec(o.headers.Range!)!.slice(1).map(Number) as [number, number];
    const whole = version.whole; // the answer is 200 and the file from its first byte
    if (whole) { start = 0; to = 400 * CHUNK - 1; }
    const r: Req = { start, end: to + 1, at: now, got: 0, cut: false };
    const f: Flow = { left: to + 1 - start, credit: 0, ready: [], want: null, fail: null, dead: false };
    requests.push(r); reqOf.set(f, r);
    const err = Object.assign(new Error('aborted'), { name: 'AbortError' });
    o.signal.addEventListener('abort', () => { share(); flows.delete(f); share(); f.dead = r.cut = true; no(err); f.fail?.(err); });
    setT(() => {
      if (f.dead) return;
      const say = broken.get(Math.floor(start / CHUNK) * CHUNK) ?? (start % CHUNK ? faults.shift() : 0);
      if (say) return ok({ ok: false, status: say, headers: { get: () => null } });
      share(); flows.add(f); share();
      const h: Record<string, string> = { etag: `"${version.n}"`, 'content-range': `bytes ${start}-${to}/${400 * CHUNK}` };
      if (whole) delete h['content-range'];
      ok({ ok: true, status: whole ? 200 : 206, headers: { get: (k: string) => h[k] ?? null }, body: { getReader: () => ({
        cancel: async () => {},
        read: () => new Promise((k, x) => {
          if (f.dead) return x(err);
          if (f.ready.length) return k({ value: piece(...f.ready.shift()!), done: false });
          if (!f.left) return k({ done: true });
          f.want = k; f.fail = x;
        }),
      }) } });
    }, RTT);
  });

  const cached = new Map<string, Uint8Array>();
  const caches = { open: async () => ({
    match: async (k: string) => (cached.has(k) ? { body: new Blob([cached.get(k)!]).stream() } : undefined),
    put: async (k: string, r: { b: Uint8Array }) => { cached.set(k, r.b); },
    delete: async (k: string) => cached.delete(k),
  }), delete: () => (disk?.stuck ? new Promise<never>(() => {}) : Promise.resolve(false)) };
  // The file store: <name>.dat (what is written where) and <name>.map (a flag byte a chunk).
  const flags = new Uint8Array(400), reads: number[] = [];
  for (const s of stored ?? []) flags[s / CHUNK] = 1;
  const handle = (map: boolean) => ({
    getSize: () => flags.length, close: () => { disk?.log.push(map ? 'close map' : 'close'); if (!map) now += disk?.closeMs ?? 0; },
    flush: () => { if (disk) { disk.log.push(map ? 'flush map' : 'flush'); now += disk.flushMs; } },
    read: (b: Uint8Array, o: { at: number }) => { if (!map) reads.push(o.at / CHUNK); if (map) b.set(flags.subarray(o.at, o.at + b.length)); return b.length; },
    write: (b: Uint8Array, o: { at: number }) => { disk?.log.push(map ? `flag ${o.at}` : `data ${o.at / CHUNK}`); if (map) flags.set(b, o.at); return b.length; },
  });
  const dir = { getDirectoryHandle: async () => dir, getFileHandle: async (name: string) => ({ createSyncAccessHandle: () => (silent?.test(name) ? new Promise<never>(() => {}) : Promise.resolve(handle(name.endsWith('.map')))) }) };
  const navigator = stored ? { storage: { getDirectory: async () => dir } } : {};

  const said: Msg[] = [];
  const post = new Function('postMessage', 'fetch', 'caches', 'navigator', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'Response',
    `let onmessage;\n${tpl[1]!}\nreturn onmessage;`)((d: Msg) => said.push(d), fetch, caches, navigator, setT, clearT, setI, clearT,
    { now: () => now }, class { constructor(public b: Uint8Array) {} }) as (e: { data: Msg }) => void;
  const ctrl = new Int32Array(new SharedArrayBuffer(64)), data = new Uint8Array(new SharedArrayBuffer(CHUNK));
  post({ data: { init: 1, ctrl: ctrl.buffer, data: data.buffer, t0: now, calm: disk?.calm, ...init } });
  if (disk && !disk.each) post({ data: { inPlay: 1 } }); // StreamFS.started()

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
    /** What was read back from the store, in pieces. */
    reads,
    /** What the next requests that do not begin with a chunk (bites) are answered with instead of their bytes: an HTTP status, one each. */
    faults,
    /** Pieces that are answered with an HTTP status, for as long as they stand here. */
    broken,
    /** Which version of the file the server has: its etag, from the next answer on. `whole`: it knows no ranges, and answers 200. */
    version,
    now: () => now,
    file: FILE, run,
    /** From now on nothing comes over the line any more; what is asked for is still answered with a header. */
    die: () => { share(); perMs = 0; share(); },
    /** Any message of the page's. */
    post: (data: Msg) => post({ data }),
    wait: (ms: number) => { const t = now + ms; setT(() => {}, ms); return run(() => now >= t); },
    prefetch: (offs: number[], urgent: boolean) => post({ data: { prefetch: 1, id: 1, urgent: urgent ? 1 : undefined, chunk: CHUNK, files: [{ ...FILE, offs }], meshes: [] } }),
    /** The background fill of the file's first `pieces` (StreamFS.warm). */
    warm: (pieces: number) => post({ data: { warm: [{ ...FILE, size: pieces * CHUNK }], chunk: CHUNK } }),
    /** Pieces stored and not confirmed yet, as the page sees it. */
    due: () => Atomics.load(ctrl, 13),
    /** The page is going away (StreamFS.release). */
    leave: () => post({ data: { left: true } }),
    /** A sound that waits for its bytes (StreamFS.soon). */
    soon: (offs: number[]) => post({ data: { soon: offs.map((start) => ({ url: FILE.url, pkey: FILE.pkey, start, end: start + CHUNK, chunk: CHUNK })), id: 3 } }),
    /** Finding 2074: the page's question for the exact bytes at `at`, and how long it stood still for them; `n`: how many it got from there on (0: read the piece). */
    ask: async (at: number) => {
      const t = now, g = ++gen;
      post({ data: { ask: 1, pkey: FILE.pkey, pos: at, gen: g } });
      setT(() => {}, 200_000); // no answer is an answer here (n: -2); the page would stand still for good
      await run(() => Atomics.load(ctrl, 0) === g || now >= t + 200_000);
      if (Atomics.load(ctrl, 0) !== g) return { ms: now - t, n: -2 };
      const n = ctrl[1]!, rel = ctrl[15]!;
      for (let i = rel; i < n; i += 1021) if (data[i] !== piece(at - rel + i, 1)[0]) return { ms: now - t, n: -1 };
      return { ms: now - t, n: n && n - rel };
    },
    preload: (offs: number[]) => post({ data: { preload: [{ ...FILE, offs }], chunk: CHUNK, id: 2 } }),
    /** The game's own read: how long the page is blocked in it, and whether it got its bytes. `pkey`: of another file, with the same bytes. */
    read: async (start: number, next = false, pkey = FILE.pkey) => {
      const t = now, g = ++gen;
      post({ data: { ...FILE, pkey, start, end: start + CHUNK, gen: g, chunk: CHUNK, next: next ? { start: start + CHUNK, end: start + 2 * CHUNK } : null } });
      setT(() => {}, 70_000); // fetchChunkSync gives up here
      await run(() => Atomics.load(ctrl, 0) === g || now >= t + 70_000);
      return { ms: now - t, ok: Atomics.load(ctrl, 0) === g && ctrl[1] === CHUNK };
    },
    /** The game's read of `len` bytes at `at` as fetchChunkSync does it since OT3-2209: how long it is blocked, and
     *  `rest`: until the whole chunk is there, and whether every byte of it is right. */
    readAt: async (at: number, len = 11 * 1024) => {
      const t = now, g = ++gen, start = Math.floor(at / CHUNK) * CHUNK, own = new SharedArrayBuffer(32 + CHUNK);
      const hd = new Int32Array(own, 0, 8), buf = new Uint8Array(own, 32), lo = at - start, hi = Math.min(lo + len, CHUNK);
      const has = (lo: number, hi: number) => hd[0]! > 0 || hi <= hd[3]! || (hd[1]! > 0 && lo >= hd[1]! && hi <= hd[2]!);
      post({ data: { ...FILE, start, end: start + CHUNK, gen: g, chunk: CHUNK, next: null, own, need: at } });
      await run(() => has(lo, hi));
      const right = (lo: number, hi: number) => { for (let o = lo; o < hi; o += 1021) if (buf[o] !== byteAt(start + o)) return false; return buf[hi - 1] === byteAt(start + hi - 1); };
      const got = { ms: now - t, ok: hd[0] !== 2 && right(lo, hi) };
      if (!hd[0]) post({ data: { bite: g } });
      return { ...got,
        state: () => hd[0]!,
        /** The game reads elsewhere in the same chunk. */
        more: async (at: number, len = 11 * 1024) => {
          const t = now, lo = at - start, hi = Math.min(lo + len, CHUNK);
          if (!has(lo, hi)) { post({ data: { bite: g, again: 1 } }); await run(() => has(lo, hi)); if (!hd[0]) post({ data: { bite: g } }); }
          return { ms: now - t, ok: hd[0] !== 2 && right(lo, hi) };
        },
        drop: () => post({ data: { bite: g, drop: 1 } }),
        rest: async () => { await run(() => hd[0]! > 0); return { ms: now - t, ok: hd[0] === 1 && right(0, CHUNK) }; } };
    },
  };
}
