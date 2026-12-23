// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2209: play/streamfs.js as a whole: its page half on this thread, blocked in its reads as the engine is, its real
// worker on a second one, and a web server on a third that goes wrong when told to. Every byte is compared with the file.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker as Thread } from 'node:worker_threads';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
export const skip = existsSync(SFS) ? false : 'play/ is not in this build context';
export const CHUNK = 2 * 1024 * 1024;
export const SIZE = 8 * CHUNK + 777_777; // the last piece is a short one

/** What the server does with the next `n` requests (-1: all). cut: the connection drops after `arg` bytes; short: the body
 *  ends there as if it were whole; status: answers with `arg`; whole: 200 and all of the file; elsewhere: a 206 for another place. */
export type Fault = 'cut' | 'short' | 'status' | 'whole' | 'elsewhere';
const FAULTS: Fault[] = ['cut', 'short', 'status', 'whole', 'elsewhere'];

const SERVER = `
const { workerData: { files, st, size }, parentPort } = require('node:worker_threads');
const F = files.map((f) => Buffer.from(f)); // st: [0] fault, [1] requests it is for, [2] arg, [3] version, [4] bytes a ms, [5] requests, [6] bytes sent, [7] no version
require('node:http').createServer(async (q, r) => {
  Atomics.add(st, 5, 1);
  const file = F[st[3]], tag = '"v' + st[3] + '"';
  const [a, b] = /bytes=(\\d+)-(\\d+)/.exec(q.headers.range || 'bytes=0-' + (size - 1)).slice(1).map(Number);
  let fault = st[1] ? st[0] : 0;
  if (fault && st[1] > 0) Atomics.sub(st, 1, 1);
  if (fault === 3) { r.writeHead(st[2]); return r.end('Bad Gateway'); }
  const from = fault === 4 ? 0 : fault === 5 ? a + 4096 : a, to = fault === 4 ? size : fault === 5 ? Math.min(b + 4097, size) : b + 1;
  const h = { 'accept-ranges': 'bytes' };
  if (!st[7]) h.etag = tag;
  if (fault !== 4) h['content-range'] = 'bytes ' + from + '-' + (to - 1) + '/' + size;
  if (fault !== 2) h['content-length'] = to - from;
  r.writeHead(fault === 4 ? 200 : 206, h);
  const end = fault === 1 || fault === 2 ? Math.min(to, from + st[2]) : to;
  for (let o = from; o < end && !r.destroyed;) {
    const n = Math.min(65536, end - o);
    if (!r.write(file.subarray(o, o + n))) await new Promise((k) => { const go = () => { r.off('drain', go); r.off('close', go); k(); }; r.on('drain', go); r.on('close', go); });
    Atomics.add(st, 6, n); o += n;
    if (st[4]) await new Promise((k) => setTimeout(k, n / st[4]));
  }
  if (fault === 1) return r.destroy();
  r.end();
}).listen(0, '127.0.0.1', function () { parentPort.postMessage(this.address().port); });
`;
const WORKER = `
const { parentPort } = require('node:worker_threads');
globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
parentPort.on('message', (data) => globalThis.onmessage({ data }));
const kept = new Map(); // the Cache API; there is no file store here
globalThis.caches = { open: async () => ({ match: async (k) => kept.get(k)?.clone(), put: async (k, r) => { kept.set(k, r); }, delete: async (k) => kept.delete(k) }) };
`;

const file = (version: number) => {
  const b = new SharedArrayBuffer(Math.ceil(SIZE / 4) * 4), w = new Uint32Array(b);
  for (let i = 0; i < w.length; i++) w[i] = Math.imul(i + 1, 2654435761) ^ (version * 0x5bd1e995);
  return b;
};
const FILES = [file(0), file(1)];

export async function game(search = '', source = readFileSync(process.env.SFSRC ?? SFS, 'utf8'), archive?: Uint8Array) { // SFSRC: another version of the reader, to compare
  const st = new Int32Array(new SharedArrayBuffer(64)), held = archive ? [new SharedArrayBuffer(FILES[0]!.byteLength)] : FILES; // `archive`: what the file begins with
  if (archive) new Uint8Array(held[0]!).set(archive);
  const server = new Thread(SERVER, { eval: true, workerData: { files: held, st, size: SIZE } });
  const port = await new Promise<number>((k, x) => { server.once('message', k); server.once('error', x); });
  const origin = `http://127.0.0.1:${port}`, location = { href: origin + '/', origin, search };
  const window: Record<string, any> = { location, __omwLruDefault: 48 };
  const threads: Thread[] = [], shared: number[] = [];
  let node: any;
  class PageWorker {
    onmessage: any = null; t: Thread;
    constructor(src: string) { this.t = new Thread(WORKER + src, { eval: true }); threads.push(this.t); this.t.on('message', (data) => this.onmessage?.({ data })); this.t.on('error', (e) => { throw e; }); }
    postMessage(m: any) { this.t.postMessage(m); }
  }
  class Shared extends SharedArrayBuffer { constructor(n: number) { super(n); shared.push(n); } }
  new Function('window', 'self', 'location', 'navigator', 'Worker', 'Blob', 'URL', 'FS', 'SharedArrayBuffer', 'caches', source)(
    window, { crossOriginIsolated: true }, location, {}, PageWorker, class { s: string; constructor(p: string[]) { this.s = p[0]!; } },
    Object.assign(class extends URL {}, { createObjectURL: (b: any) => b.s }), { createFile: () => (node = { node_ops: {}, stream_ops: {} }), ErrnoError: class {} }, Shared, {});
  const SF = window.StreamFS;
  SF.init();
  SF.mount('/mwdata/m.bsa', origin + '/mwdata/m.bsa', SIZE);
  const truth = held.map((f) => new Uint8Array(f));
  return {
    SF, st, threads, shared,
    fault(f: Fault, n: number, arg = 0) { st[2] = arg; st[0] = FAULTS.indexOf(f) + 1; Atomics.store(st, 1, n); },
    version(v: number) { Atomics.store(st, 3, v); },
    noVersion() { Atomics.store(st, 7, 1); },
    speed(mbit: number) { Atomics.store(st, 4, mbit * 125); },
    /** The engine's read(): the bytes, and how long it stood still. Throws what the engine would get. */
    read(at: number, len: number) {
      const b = new Uint8Array(len), t = performance.now(), n = node.stream_ops.read({ node, position: 0 }, b, 0, len, at);
      return { b: b.subarray(0, n), ms: performance.now() - t };
    },
    /** Which version of the file these bytes are, all of them and none missing; -1: none. */
    is(b: Uint8Array, at: number, len: number) {
      if (b.length !== Math.min(len, SIZE - at)) return -1;
      return truth.findIndex((f) => Buffer.compare(b, f.subarray(at, at + b.length)) === 0);
    },
    rest: (ms: number) => new Promise((r) => setTimeout(r, ms)),
    close: async () => { await Promise.all([...threads, server].map((t) => t.terminate())); },
  };
}
