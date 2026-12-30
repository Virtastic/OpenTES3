// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The real page and worker source of play/streamfs.js run against each other over files held in memory
// (a fake network and a fake browser store), for the prefetch tests.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

export const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
export const skip = existsSync(SFS) ? false : 'play/ is not in this build context';

export type Msg = Record<string, any>;

/** `fetched`: every range the worker asked the network for, `<path>@<offset>`; `store`: the browser's; `told`: what the page said to the worker.
 *  `lru`: the pieces the page may keep, as the quality tier sets them (index.html TIERS). */
export function game(files: Record<string, Uint8Array>, lru?: number, search = '') {
  const src = readFileSync(SFS, 'utf8');
  const tpl = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(src);
  assert.ok(tpl, 'workerSource() template not found');
  const fetched: string[] = [], told: Msg[] = [];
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
  // A page blocked in a cell load hears nothing from its worker until the load ends.
  const blocked = { on: false, held: [] as Msg[] };
  const unblock = () => { blocked.on = false; for (const d of blocked.held.splice(0)) page.onmessage!({ data: d }); };
  const toWorker = new Function('postMessage', 'fetch', 'caches', 'navigator', `let onmessage;\n${tpl[1]!}\nreturn onmessage;`)(
    (d: Msg) => { queueMicrotask(() => (blocked.on ? void blocked.held.push(d) : page.onmessage!({ data: d }))); }, fetch, caches, {}) as (e: { data: Msg }) => void;
  class FakeWorker {
    onmessage = null; onerror = null; onmessageerror = null;
    constructor() { page = this; }
    postMessage(m: Msg) { told.push(m); toWorker({ data: m }); }
  }
  const node = () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} });
  const location = { href: 'https://play.example/', origin: 'https://play.example', search };
  const window: Record<string, any> = { location, __omwLruDefault: lru };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: {}, caches,
    Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }),
    SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Float64Array, DataView, Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise,
    performance, setTimeout, clearTimeout, console,
    FS: { createFile: node, ErrnoError: class {} },
  });
  vm.runInContext(src, ctx);
  const SF = window.StreamFS;
  SF.init();
  for (const [p, b] of Object.entries(files)) SF.mount('/mwdata/' + p, 'mwdata/' + p, b.length);
  return { SF, window, fetched, store, blocked, unblock, told };
}
export const until = async (what: string, ok: () => boolean, ms = 4000) => {
  for (const by = Date.now() + ms; !ok(); await new Promise((r) => setTimeout(r, 10))) if (Date.now() > by) assert.fail(`timed out: ${what}`);
};

/** A TES3 archive: header, sizes and offsets, name offsets, names, hashes, data. */
export function bsa(files: Record<string, Uint8Array>): Uint8Array {
  const names = Object.keys(files), n = names.length, enc = new TextEncoder();
  const nameBytes = names.map((f) => enc.encode(f.replace(/\//g, '\\') + '\0'));
  const hashOff = n * 12 + nameBytes.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(12 + hashOff + n * 8 + names.reduce((s, f) => s + files[f]!.length, 0));
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x100, true); v.setUint32(4, hashOff, true); v.setUint32(8, n, true);
  let at = 0, na = 0;
  names.forEach((f, i) => {
    v.setUint32(12 + i * 8, files[f]!.length, true); v.setUint32(12 + i * 8 + 4, at, true);
    v.setUint32(12 + n * 8 + i * 4, na, true);
    out.set(nameBytes[i]!, 12 + n * 12 + na); na += nameBytes[i]!.length;
    out.set(files[f]!, 12 + hashOff + n * 8 + at); at += files[f]!.length;
  });
  return out;
}
