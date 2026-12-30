// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2405, finding 1214: THE FIRST STEP OFF THE PRISON SHIP STOOD STILL FOR 5 TO 20 s. A whole first visit on a clock of its own: the
// page's own boot list (index.html), the page and the worker of play/streamfs.js as they are, the retail archives, and one line that
// every request shares. The ship's hatch names Seyda Neen as the engine does; then: which of the files behind it would still be read
// over the line, with the game stopped? Before: at 25 Mbit/s on a low-memory device 406 of 759 after 45 s, and 34 of the sky's 76
// (the moons, which the start had already downloaded once).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { skip } from './streamfsgame';

const ROOT = process.env.TREE ?? join(process.cwd(), '..'), CHUNK = 2 << 20;
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata'), PACK = join(DATA, '..', 'moddata', 'openmw-web-assets.bsa');
const noData = skip || (existsSync(join(DATA, 'Morrowind.esm')) && existsSync(PACK) ? false : 'no retail data or asset pack here');

type Any = any;
let read: Any; // the archives and what each cell shows, once
const world = async () => (read ??= (await import(pathToFileURL(join(process.cwd(), 'tools', 'play-order.mjs')).href)).load(DATA, PACK));

class Clock {
  now = 1e12; private n = 0; private heap: Any[] = [];
  private less(a: Any, b: Any) { return a.t < b.t || (a.t === b.t && a.n < b.n); }
  set = (f: () => void, ms = 0) => {
    const e = { t: this.now + Math.max(0, ms || 0), n: this.n++, f, off: false }, h = this.heap;
    let i = h.push(e) - 1;
    while (i) { const p = (i - 1) >> 1; if (!this.less(h[i], h[p])) break; [h[i], h[p]] = [h[p], h[i]]; i = p; }
    return e;
  };
  clear = (e: Any) => { if (e) e.off = true; };
  every = (f: () => void, ms: number) => { const h = { off: false }, tick = () => { if (!h.off) { f(); this.set(tick, ms); } }; this.set(tick, ms); return h; };
  private pop() {
    const h = this.heap, r = h[0], l = h.pop();
    if (h.length) { h[0] = l; for (let i = 0; ;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && this.less(h[c + 1], h[c])) c++; if (!this.less(h[c], h[i])) break; [h[i], h[c]] = [h[c], h[i]]; i = c; } }
    return r;
  }
  async run(ok: () => boolean) {
    for (;;) {
      for (let i = 0; i < 2; i++) await new Promise((r) => setImmediate(r));
      if (ok()) return;
      while (this.heap[0]?.off) this.pop();
      assert.ok(this.heap.length, 'nothing is left that could bring it about');
      const e = this.pop();
      this.now = Math.max(this.now, e.t);
      if (!e.off) e.f();
    }
  }
  wait(ms: number) { const t = this.now + ms; this.set(() => {}, ms); return this.run(() => this.now >= t); }
}

/** A new character on a line of `mbit`, `lru` pieces of page memory (the tier's), who has just been given the controls on the ship. */
async function visit(mbit: number, lru: number) {
  const w = await world(), clock = new Clock(), disk = new Map<string, { file: string; size: number; fd?: number }>();
  const walk = (dir: string, at: string) => { for (const n of readdirSync(dir)) { const p = join(dir, n), s = statSync(p); if (s.isDirectory()) walk(p, `${at}/${n}`); else if (!n.endsWith('.br')) disk.set(`${at}/${n}`, { file: p, size: s.size }); } };
  walk(DATA, '/mwdata'); disk.set('/mods/openmw-web-assets.bsa', { file: PACK, size: statSync(PACK).size });
  const bytes = (u: string, a: number, b: number) => { const f = disk.get(u)!, x = new Uint8Array(b - a); f.fd ??= openSync(f.file, 'r'); readSync(f.fd, x, 0, b - a, a); return x; };
  // The line: whoever is under way shares it equally. A content file, fetched whole, is not what is asked here: it costs nothing.
  const perMs = mbit * 125, flows = new Set<Any>(), P = 65536;
  let last = clock.now, due: Any, sent = 0;
  const pump = (f: Any) => {
    while (f.left && f.credit >= Math.min(P, f.left) - 1e-6) { const p = Math.min(P, f.left); f.credit -= p; f.ready.push([f.end - f.left, p]); f.left -= p; sent += p; }
    if (!f.left) flows.delete(f);
    if (f.want && f.ready.length) { const k = f.want, [a, n] = f.ready.shift(); f.want = null; k({ value: bytes(f.u, a, a + n), done: false }); }
  };
  const share = () => {
    const each = flows.size ? perMs * (clock.now - last) / flows.size : 0;
    last = clock.now;
    for (const f of [...flows]) { f.credit += each; pump(f); }
    clock.clear(due);
    if (flows.size) due = clock.set(share, Math.max(0.01, Math.min(...[...flows].map((f) => Math.min(P, f.left) - f.credit)) * flows.size / perMs));
  };
  const fetch = (url: string, o: Any = {}) => new Promise((ok, no) => {
    const u = decodeURIComponent(new URL(url).pathname), r = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range ?? ''), size = disk.get(u)!.size;
    const a = r ? +r[1]! : 0, end = r ? +r[2]! + 1 : size, f: Any = { u, end, left: end - a, credit: 0, ready: [], want: null, fail: null, dead: false };
    const err = Object.assign(new Error('aborted'), { name: 'AbortError' });
    o.signal?.addEventListener('abort', () => { share(); flows.delete(f); share(); f.dead = true; no(err); f.fail?.(err); });
    clock.set(() => {
      if (f.dead) return;
      if (r) { share(); flows.add(f); share(); } else for (; f.left; f.left -= f.ready.at(-1)[1]) f.ready.push([f.end - f.left, Math.min(1 << 20, f.left)]);
      const h: Record<string, string> = { etag: '"1"', ...(r ? { 'content-range': `bytes ${a}-${end - 1}/${size}` } : {}) };
      ok({ ok: true, status: r ? 206 : 200, headers: { get: (k: string) => h[k.toLowerCase()] ?? null }, body: { getReader: () => ({ cancel: async () => {}, read: () => new Promise((k, x) => {
        if (f.dead) return x(err);
        if (f.ready.length) { const [p, n] = f.ready.shift(); return k({ value: bytes(u, p, p + n), done: false }); }
        if (!f.left) return k({ done: true });
        f.want = k; f.fail = x;
      }) }) } });
    }, 60);
  });
  const store = new Map<string, [string, number, number]>(); // the browser's: which piece, not its bytes
  const caches = { delete: async () => false, open: async () => ({
    match: async (k: string) => { const e = store.get(k); let over = false; return e && { body: { getReader: () => ({ cancel: async () => {}, read: async () => (over ? { done: true } : (over = true, { value: bytes(...e), done: false })) }) } }; },
    put: async (k: string, r: { b: Uint8Array }) => { const m = /sfs\.chunk\/([^/]+)\/(\d+)$/.exec(k)!; store.set(k, [decodeURIComponent(decodeURIComponent(m[1]!)).replace(/[?@].*$/, ''), +m[2]!, +m[2]! + r.b.length]); },
    delete: async (k: string) => store.delete(k) }) };

  const src = readFileSync(join(ROOT, 'play', 'streamfs.js'), 'utf8'), html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  const tpl = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(src)![1]!;
  let page: Any;
  const date = { now: () => Math.floor(clock.now) }, performance = { now: () => clock.now - 1e12 };
  const worker = new Function('postMessage', 'fetch', 'caches', 'navigator', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance', 'Response', `let onmessage;\n${tpl}\nreturn { on: onmessage, nearAt };`)(
    (d: Any) => clock.set(() => page.onmessage({ data: d }), 0.1), fetch, caches, {}, clock.set, clock.clear, clock.every, clock.clear, date, performance, class { constructor(public b: Uint8Array) {} });
  const location = { href: 'https://h/play', origin: 'https://h', search: '' };
  const window: Record<string, Any> = { location, __omwLruDefault: lru, __omwNewGame: true, __omwSkipMenu: true, __omwFx: { off: [] }, __omwLoading: { set() {}, step() {} } };
  const peep = src.replace('window.StreamFS = {', 'window.__peep = { S, bitsAt, resolveVfs };\n  window.StreamFS = {');
  assert.notEqual(peep, src);
  vm.runInContext(peep, vm.createContext({ window, self: { crossOriginIsolated: true }, location, navigator: {}, caches, performance, console, Date: date, setTimeout: clock.set, clearTimeout: clock.clear,
    Worker: class { constructor() { page = this; } postMessage(m: Any) { clock.set(() => worker.on({ data: m }), 0.1); } }, Blob: class {}, URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }),
    SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Float64Array, DataView, Map, Set, Math, JSON, Object, String, Number, RegExp, Error, Promise,
    FS: { createFile: () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} }), ErrnoError: class {} } }));
  const SF = window.StreamFS, { S, bitsAt, resolveVfs } = window.__peep;
  SF.init();
  for (const [u, f] of disk) SF.mount(u, u.slice(1), f.size);
  await clock.wait(1200);
  // index.html __omwPrefetch, the modes used here.
  const Module = { __omwPrefetch: (text: string, mode: number) => { const l = text.split('\n').filter(Boolean); if (mode >= 6) SF.prefetchIdle(l, mode === 7, mode === 9); else SF.prefetchPaths(l, undefined, false, mode === 2 ? 'area' : undefined); } };
  const from = html.indexOf('var LD = window.__omwLoading, pre = '), to = html.lastIndexOf('} catch (e) { release(); }', html.indexOf('} else { setTimeout(waitCfg, 25); }', from));
  assert.ok(from > 0 && to > from, 'the boot list is where it was');
  const { omwStartBytes } = new Function(`${html.slice(html.indexOf('/*START BYTES*/'), html.indexOf('/*END START BYTES*/'))}\nreturn { omwStartBytes };`)();
  const po = /var omwBootPieces = \{\};\n([\s\S]*?)\n {7}async function mountAssetPack/.exec(html)?.[1] ?? '';
  let ready = false;
  vm.runInNewContext(`${po}\n${html.slice(from, to)}`, { omwBootPieces: {}, window, StreamFS: SF, Module, location, omwStartBytes, omwFxSearch: (x: string) => x, append() {}, release: () => { ready = true; }, FS: {}, String, Date: date, Math, setTimeout: clock.set });
  await clock.run(() => ready);
  const waitedMb = sent / 1e6;
  await clock.wait(12_000); // the engine loads
  SF.started();
  const start = clock.now;
  await clock.wait(2000);

  // The hatch is near from the first step (Scene::prefetchNearbyFiles): the nine cells, then the land as far as it is drawn, a few a tick.
  const far = lru >= 192 ? 4 : lru >= 96 ? 2 : 1, cells: [string, boolean][] = [], named = new Set<string>();
  for (let r = 0; r <= far; r++) for (let x = -2 - r; x <= -2 + r; x++) for (let y = -9 - r; y <= -9 + r; y++) if (!cells.some((c) => c[0] === `${x},${y}`)) cells.push([`${x},${y}`, r > 1]);
  for (const [k, ring] of cells) {
    const files: string[] = (ring ? w.world.far : w.world.files).get(k) ?? [], worn = new Set(files.filter((p) => p.endsWith('.nif')).flatMap((p) => w.world.texturesOf(p)));
    const l = files.filter((p) => !worn.has(p) && !named.has(p)); // a model's textures the worker finds itself
    for (const p of l) named.add(p);
    if (l.length) Module.__omwPrefetch(l.join('\n'), 2);
    await clock.wait(60);
  }
  /** Those of `files` whose bytes are neither in the page's memory, nor in the worker's, nor on the device. */
  const cold = (files: Iterable<string>) => [...new Set(files)].filter((p) => {
    const h = resolveVfs(p);
    if (!h) return false;
    const { src: s, off, size } = h;
    for (let a = off; a < off + size;) {
      const c = Math.floor(a / CHUNK) * CHUNK, bit = bitsAt(s.key, a), run = (worker.nearAt.get(s.pkey) ?? []).find((x: Any) => x.at <= a && a < x.end && x.buf);
      if (bit) a = bit[0] + bit[1].length;
      else if (run) a = run.end;
      else if (S.cache.has(`${s.key}:${c}`) || store.has(`https://sfs.chunk/${encodeURIComponent(s.pkey)}/${c}`)) a = c + CHUNK;
      else return true;
    }
    return false;
  });
  const all = (re: RegExp): string[] => [...w.owner.keys()].filter((p: string) => re.test(p)), withTextures = (l: string[]) => l.flatMap((p) => [p, ...w.world.texturesOf(p)]);
  return {
    SF, cold, waitedMb, at: (s: number) => clock.wait(Math.max(0, start + s * 1000 - clock.now)),
    near: cells.filter((c) => !c[1]).flatMap(([k]): string[] => w.world.files.get(k) ?? []), far: cells.filter((c) => c[1]).flatMap(([k]): string[] => w.world.far.get(k) ?? []),
    // The game lets them go while the ship is played (they are not drawn there) and reads them again outdoors.
    sky: withTextures(all(/^(textures\/(tx_masser_|tx_secunda_|tx_mooncircle_full|tx_sun_|tx_stars|water\/)[^/]*(\/[^/]*)?\.dds|meshes\/(sky_[^/]*|raindrop)\.nif)$/)),
    bodies: withTextures(all(/^meshes\/(x?base_animkna\.(nif|kf)|b\/b_n_[^/]*\.nif)$/)), pictures: all(/^(textures\/(levelup|birthsigns)\/|bookart\/efoulkefirmament_)[^/]*\.dds$/),
  };
}
const few = (l: string[]) => `${l.length}: ${l.slice(0, 5).join(' ')}`;

for (const [mbit, lru, wait] of [[5, 48, 45], [10, 96, 60], [25, 48, 30], [25, 192, 45]] as const) test(`OT3-2405: a first visit, ${mbit} Mbit/s, ${lru} pieces of memory: ${wait} s on the ship, and behind the hatch nothing of Seyda Neen or the sky is waited for`, { skip: noData, timeout: 120_000 }, async () => {
  const v = await visit(mbit, lru);
  assert.ok(v.waitedMb < 23, `the start waits for ${v.waitedMb.toFixed(1)} MB, no more than before`);
  assert.ok(v.near.length > 700 && v.sky.length > 60 && (lru < 96 || v.far.length > 300));
  await v.at(wait);
  assert.equal(few(v.cold(v.sky)), '0: ');
  assert.equal(few(v.cold(v.near)), '0: ');
  if (mbit === 10) assert.equal(few(v.cold(v.pictures)), '0: ', 'finding 2910: a quick player is in the office by now'); // 75 s before
  assert.ok(v.cold(v.far).length <= 3, `of the land further off ${few(v.cold(v.far))}`);
  const s = v.SF.stats();
  assert.ok(s.cached + s.startKept / CHUNK <= lru, 'within the page\'s memory');
  await v.at(mbit < 10 ? 300 : 150);
  assert.equal(few(v.cold(v.bodies)), '0: ', 'the race menu on the dock');
  assert.equal(few(v.cold(v.pictures)), '0: ', 'the class and sign menus, and the book in the office (finding 2910)');
});

test('OT3-2405: once everything of the start is on the device none of it is in memory twice', { skip: noData, timeout: 120_000 }, async () => {
  const v = await visit(50, 96);
  assert.ok(v.SF.stats().startKept > 15e6);
  await v.at(240);
  assert.equal(v.SF.stats().startKept, 0);
});
