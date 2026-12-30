// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1088: the pieces of the game's files kept for the next visit and the player's saves share the
// browser's storage, and the pieces took all of it: no save and no setting could be stored any more. The
// store leaves room now, and gives back what a save needs. Runs the real worker source of play/streamfs.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
const skip = existsSync(SFS) ? false : 'play/ is not in this build context';
const MB = 1048576, CHUNK = 2 * MB;

/* eslint-disable @typescript-eslint/no-explicit-any */
function store(quotaMb: number, files: Record<string, number>, locked: string[] = [], otherMb = 0) {
  const src = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(readFileSync(SFS, 'utf8'))![1]!;
  // name -> bytes; a .map file really holds its flags.
  const disk = new Map<string, { size: number; flags?: Uint8Array }>();
  const add = (name: string, chunks: number) => { disk.set(name + '.dat', { size: chunks * CHUNK }); disk.set(name + '.map', { size: Math.max(64, chunks), flags: new Uint8Array(Math.max(64, chunks)).fill(1, 0, chunks) }); };
  for (const [k, n] of Object.entries(files)) add(k, n);
  let cacheMb = 0;
  const used = () => [...disk.values()].reduce((n, f) => n + f.size, 0) + (cacheMb + otherMb) * MB;
  const open = new Set<symbol>(); // the files held at this moment
  const handle = (name: string) => {
    const f = disk.get(name)!, id = Symbol(name); open.add(id);
    return {
      getSize: () => f.size, flush: () => {}, close: () => { open.delete(id); },
      truncate: (n: number) => { f.size = n; if (f.flags) f.flags = f.flags.slice(0, n); },
      read: (b: Uint8Array, o: { at: number }) => { if (f.flags) b.set(f.flags.subarray(o.at, o.at + b.length)); return Math.min(b.length, Math.max(0, f.size - o.at)); },
      write: (b: Uint8Array, o: { at: number }) => {
        const end = Math.max(f.size, o.at + b.length);
        if (used() - f.size + end > quotaMb * MB) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
        if (f.flags) { const g = new Uint8Array(end); g.set(f.flags); g.set(b, o.at); f.flags = g; }
        f.size = end;
        return b.length;
      },
    };
  };
  const fileHandle = (name: string) => ({ kind: 'file', getFile: async () => ({ size: disk.get(name)!.size }),
    createSyncAccessHandle: async () => { if (locked.includes(name)) throw Object.assign(new Error('held'), { name: 'NoModificationAllowedError' }); return handle(name); } });
  const dir = { getDirectoryHandle: async () => dir,
    getFileHandle: async (name: string, o?: { create?: boolean }) => { if (!disk.has(name)) { assert.ok(o?.create); disk.set(name, { size: 0, ...(name.endsWith('.map') ? { flags: new Uint8Array(0) } : {}) }); } return fileHandle(name); },
    async *entries() { for (const name of [...disk.keys()]) yield [name, fileHandle(name)]; } };
  const navigator = { storage: { getDirectory: async () => dir, estimate: () => { throw new Error('finding 1340: in Firefox this stops the whole worker until the page is free'); } } };
  const caches = { open: async () => ({ match: async () => undefined, put: async (_k: string, r: any) => { cacheMb += r.n / MB; }, delete: async () => true }), delete: async () => { cacheMb = 0; return true; } };
  const said: any[] = [];
  let asked = 0, answers = true, old: number | null = null; // the page asks the browser for the worker (finding 1340)
  const fetch = async (_u: string, o: any) => { const [a, b] = /bytes=(\d+)-(\d+)/.exec(o.headers.Range)!.slice(1).map(Number) as [number, number]; let left = b + 1 - a;
    return { ok: true, status: 206, headers: { get: () => null }, body: { getReader: () => ({ cancel: async () => {}, read: async () => { if (!left) return { done: true }; const n = left; left = 0; return { value: new Uint8Array(n), done: false }; } }) } }; };
  const post = new Function('postMessage', 'fetch', 'caches', 'navigator', 'Response', `let onmessage;\n${src}\nreturn onmessage;`)(
    (d: any) => { said.push(d); if (d.askRoom) { asked++; if (answers) setTimeout(() => post({ data: { room: { quota: quotaMb * MB, usage: old ?? used() } } }), 1); } }, fetch, caches, navigator, class { n: number; constructor(b: Uint8Array) { this.n = b.length; } }) as (e: { data: any }) => void;
  const until = async (ok: () => any) => { for (const by = Date.now() + 8000; Date.now() < by;) { const v = ok(); if (v) return v; await new Promise((r) => setTimeout(r, 5)); } throw new Error('no answer'); };
  post({ data: { init: 1, ctrl: new SharedArrayBuffer(64), data: new SharedArrayBuffer(CHUNK), t0: 0 } }); // as StreamFS.init does, long before the first piece
  return { disk, used, open, tell: async (m: any) => { post({ data: m }); await new Promise((r) => setTimeout(r, 20)); }, asked: () => asked, mute: () => { answers = false; }, late: () => { old = used(); }, setCache: (n: number) => { cacheMb = n; }, cache: () => cacheMb, said,
    preload: async (pkey: string, chunks: number) => { await new Promise((r) => setTimeout(r, 20)); said.length = 0; post({ data: { preload: [{ url: 'https://h/' + pkey, pkey, size: chunks * CHUNK, offs: null }], chunk: CHUNK, id: 9 } }); await until(() => said.find((m) => m.preload === 9 && m.end)); },
    give: async (bytes: number) => { post({ data: { giveRoom: 7, bytes, chunk: CHUNK } }); return (await until(() => said.find((m) => m.gave === 7))).bytes as number; } };
}

test('1088: the store stops before the storage is full', { skip }, async () => {
  const s = store(100, {});
  await s.preload('m.bsa', 60); // 120 MB of pieces for a storage of 100
  const free = 100 - s.used() / MB;
  assert.ok(free >= 6 && free <= 14, `${free} MB are left for the saves`);
  assert.equal(s.said.filter((m) => m.full).length, 1, 'and the page is told, once: what comes now is not kept');
});

test('1342: ?storewait=1: a save that needs room gets it at once, and what it took is not marked as kept afterwards', { skip }, async () => {
  const s = store(400, {}), marks = () => [...s.disk.get([...s.disk.keys()].find((n) => n.endsWith('.map'))!)!.flags!].filter(Boolean).length;
  await s.tell({ init: 1, calm: true, ctrl: new SharedArrayBuffer(64), data: new SharedArrayBuffer(CHUNK), t0: 0 });
  for (let i = 0; i < 6; i++) await s.tell({ url: 'https://h/m.bsa', pkey: 'm.bsa', start: i * CHUNK, end: (i + 1) * CHUNK, gen: i + 1, chunk: CHUNK });
  assert.equal(marks(), 0, 'the game reads: nothing is confirmed yet');
  assert.equal(await s.give(12 * MB), 12 * MB);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(marks(), 0);
});

test('1088: a store of an earlier visit gives back what a save needs, the biggest file first', { skip }, async () => {
  const s = store(400, { 'big.bsa': 150, 'small.esm': 40 });
  const got = await s.give(64 * MB);
  assert.ok(got >= 64 * MB && got < 70 * MB, `${got} bytes`);
  assert.equal(s.disk.get('small.esm.dat')!.size, 40 * CHUNK, 'the small one is left alone');
  const left = s.disk.get('big.bsa.dat')!.size / CHUNK, flags = s.disk.get('big.bsa.map')!.flags!;
  assert.equal(left, 118);
  assert.equal(flags.subarray(0, left).every((f) => f === 1), true, 'what is left can still be read');
  assert.equal(flags.subarray(left).some((f) => f !== 0), false, 'and nothing says the rest is there');
  const used = s.used();
  await s.preload('new.bsa', 4);
  assert.equal(s.used(), used, 'and the room is not taken again');
});

test('1088: files another tab holds are passed over, and the older kind of store goes last', { skip }, async () => {
  const s = store(400, { 'big.bsa': 100, 'mid.bsa': 20 }, ['big.bsa.dat']);
  s.setCache(50);
  assert.ok(await s.give(80 * MB) >= 80 * MB);
  assert.deepEqual([s.disk.get('big.bsa.dat')!.size, s.disk.get('mid.bsa.dat')!.size, s.cache()], [100 * CHUNK, 0, 0]);
});

test('1342: a page that does not tell how much is used holds no save up: what is left of the older kind goes, and the save is tried again', { skip }, async () => {
  const s = store(400, {});
  s.mute(); s.setCache(50);
  const t = Date.now(), got = await s.give(80 * MB);
  assert.ok(got > 0, 'something was freed; how much is not known');
  assert.equal(s.cache(), 0);
  assert.ok(Date.now() - t < 6000, 'the page waits 10 s for the answer');
});

test('1342: an answer from before the older kind went is no reason to say that nothing was freed', { skip }, async () => {
  const s = store(400, {});
  s.setCache(50); s.late();
  assert.ok(await s.give(80 * MB) > 0);
  assert.equal(s.cache(), 0);
});

// Finding 1340: in Firefox navigator.storage.estimate() in a worker stops the whole worker until the page's main
// thread answers, and that thread is standing still for a read of this very worker: 4 to 70 s of still picture.
test('1340: the page is asked how much room there is, and a page that does not answer holds nothing up', { skip }, async () => {
  const s = store(400, {});
  s.mute(); // the page stands still in a read
  await s.preload('m.bsa', 3);
  assert.ok(s.asked() >= 1, 'the page was asked');
  assert.ok(s.used() >= 3 * CHUNK, 'and the pieces are stored meanwhile');
});

test('1340: a store that was full asks again, and keeps pieces once there is room', { skip }, async () => {
  const s = store(100, {});
  await s.preload('m.bsa', 60);
  const before = s.asked();
  s.disk.clear(); // the player freed the storage
  await s.preload('n.bsa', 1); // refused, and asks
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(s.asked() > before);
  const used = s.used();
  await s.preload('o.bsa', 2);
  assert.ok(s.used() >= used + 2 * CHUNK, 'stored again');
});

test('1340: the worker calls nothing that waits for the page in Firefox', { skip }, () => {
  const src = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(readFileSync(SFS, 'utf8'))![1]!;
  const code = src.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, ''));
  // measured in Firefox 162 with the page held: these never answer; fetch with a stream reader, timers and the file store do
  for (const call of [/\.arrayBuffer\(\)/, /\.blob\(\)/, /\.text\(\)/, /\.json\(\)/, /storage\.(estimate|persist)/]) assert.deepEqual(code.filter((l) => call.test(l)), [], String(call));
});

// Finding 1345: a page left by a link or by Back stays in the browser's memory, and its worker with it: the files it had
// open were locked for the next start, which downloaded them again (Firefox) or waited 2 s for each (Chromium).
test('1345: a page that is left holds no file, and one that is brought back uses the store again', { skip }, async () => {
  const s = store(400, {});
  await s.preload('m.bsa', 2);
  assert.equal(s.open.size, 2, 'the pieces and their marks');
  await s.tell({ left: true });
  assert.equal(s.open.size, 0);
  await s.preload('n.bsa', 1); // the warm-up that was still running
  assert.equal(s.open.size, 0, 'nor does it open another');
  await s.tell({ left: false });
  const used = s.used();
  await s.preload('o.bsa', 1);
  assert.equal(s.open.size, 2);
  assert.ok(s.used() >= used + CHUNK, 'the piece is stored');
});
