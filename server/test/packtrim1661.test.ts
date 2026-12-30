// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1661 (OT3-2794): the page kept the engine's whole file package (84 to 89 MB) for the whole session. The page's own
// code runs here over a file system that keeps its files as emscripten 6.0.1's MEMFS does: views of one buffer. Whether
// that buffer is really let go of is asked of the garbage collector.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { srcMatch } from './srcassert';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const opts = { skip: existsSync(PAGE) ? false : 'play/ is not in this build context' };
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc') as () => void;
const page = () => readFileSync(PAGE, 'utf8');
const block = () => { const s = page(), a = s.indexOf('/*PACKTRIM*/'), b = s.indexOf('/*END PACKTRIM*/', a); assert.ok(a > 0 && b > a); return s.slice(a, b); };

/** MEMFS's own way with a node, a read and a map (openmw.js), and FS's checks on top. */
function memfs() {
  const heap = new Uint8Array(new SharedArrayBuffer(32_000_000)); let top = 1000;
  const ops = {
    read(stream: any, buffer: Uint8Array, offset: number, length: number, position: number) {
      const c = stream.node.contents; if (position >= stream.node.usedBytes) return 0;
      const size = Math.min(stream.node.usedBytes - position, length);
      buffer.set(c.subarray(position, position + size), offset); return size;
    },
    write() { throw new Error('write'); },
    mmap(stream: any, length: number, position: number) {
      let c = stream.node.contents;
      if (position > 0 || position + length < c.length) c = c.subarray(position, position + length);
      const ptr = top; top += length; heap.set(c, ptr); return { ptr, allocated: true };
    },
  };
  const dir = (parent: any, name: string): any => ({ parent, name, mode: 0o40777, contents: {} });
  const root = dir(null, '/');
  const lookup = (path: string) => path.split('/').filter(Boolean).reduce((d, n) => { const x = d.contents[n]; if (!x) throw new Error('ENOENT ' + path); return x; }, root);
  const FS = {
    heap, streams: [] as any[],
    isDir: (mode: number) => (mode & 0o170000) === 0o40000,
    lookupPath: (path: string) => ({ node: lookup(path) }),
    unlink(path: string) { const n = lookup(path); delete n.parent.contents[n.name]; },
    add(path: string, view: Uint8Array) {
      const names = path.split('/').filter(Boolean), name = names.pop()!;
      const d = names.reduce((p, n) => (p.contents[n] ??= dir(p, n)), root);
      d.contents[name] = { parent: d, name, mode: 0o100777, contents: view, usedBytes: view.length, stream_ops: ops };
    },
    open(path: string) { const node = lookup(path), s: any = { node, stream_ops: node.stream_ops }; s.stream_ops.open?.(s); return s; },
    // the way a std::ifstream reads: pieces of 4 KB
    readFile(path: string) {
      const s = FS.open(path), out: Buffer[] = []; const b = new Uint8Array(4096);
      for (let at = 0, n; (n = s.stream_ops.read(s, b, 0, b.length, at)) > 0; at += n) out.push(Buffer.from(b.subarray(0, n)));
      return Buffer.concat(out);
    },
    mmap(path: string) { const s = FS.open(path); const { ptr } = s.stream_ops.mmap(s, s.node.usedBytes, 0, 1, 1); return heap.slice(ptr, ptr + s.node.usedBytes); },
  };
  return FS;
}

const lines = (n: number, seed: number) => Array.from({ length: n }, (_, i) => `  let v${i} = f(${seed}, ${i % 7});`).join('\n');
/** Files as in the real package; a shader is a few of forty functions, and one of its own. */
function files() {
  const f: Record<string, Buffer> = { '/defaults.bin': Buffer.from('W1NvdW5kXQ==') };
  f['/icu/icudt68l.dat'] = Buffer.alloc(6_000_000, 'icu');
  for (let i = 0; i < 400; i++) {
    const body = Array.from({ length: 12 }, (_, k) => `fn part${(i * 7 + k) % 40}() {\n${lines(30, (i * 7 + k) % 40)}\n}`).join('\n\n');
    f[`/resources/shaders/wgsl/${i.toString(16).padStart(16, '0')}.frag.wgsl`] = Buffer.from(`// é own ${i}\n\n${body}\n`, 'utf8');
  }
  f['/resources/shaders/wgsl/noend.vert.wgsl'] = Buffer.from('fn a() {\n}\n}\n\n\nno newline at the end');
  f['/resources/shaders/wgsl/bytes.vert.wgsl.reflect'] = Buffer.from(Array.from({ length: 1024 }, (_, i) => i & 255));
  f['/resources/shaders/wgsl/empty.vert.wgsl'] = Buffer.alloc(0);
  f['/resources/shaders/wgsl/fallback.idx'] = Buffer.from('0\tabc\tkey\n');
  f['/resources/shaders/wgsl/modules.pack'] = Buffer.alloc(300_000, 'pack'); // OT3-1865: what the engine's build ships
  f['/resources/vfs/scripts/mp/player.lua'] = Buffer.from('return 1');
  return f;
}
const SHADER = /\.(wgsl|reflect|pack)$/, PACK = '/resources/shaders/wgsl/modules.pack';

function boot(renderer: string, search = '') {
  const FS = memfs(), src = files(), said: string[] = [], timers: (() => void)[] = [];
  const total = Object.values(src).reduce((a, b) => a + b.length, 0);
  const Module = { wasmMemory: { buffer: FS.heap.buffer } };
  const window: Record<string, any> = { __omwRenderer: { chosen: renderer }, __omwBoot: {} };
  const weak = (() => {
    const pack = new ArrayBuffer(total), all = new Uint8Array(pack); let at = 0;
    for (const [path, b] of Object.entries(src)) { all.set(b, at); FS.add(path, all.subarray(at, at + b.length)); at += b.length; }
    return new WeakRef(pack);
  })();
  const start = new Function('window', 'location', 'setTimeout', 'append', 'Module', `${block()}; return omwPackTrimStart;`)(
    window, { search }, (f: () => void) => { timers.push(f); }, (l: string) => said.push(l), Module) as (fs: unknown) => void;
  start(FS);
  return { FS, src, window, said, total, tick: (n = 1) => { for (let i = 0; i < n; i++) timers.splice(0).forEach((f) => f()); },
    pack: async () => { for (let i = 0; i < 3; i++) { await new Promise((r) => setImmediate(r)); gc(); } return weak.deref() !== undefined; } };
}
const kept = (FS: any) => { // every byte the files still hold, each buffer once
  const seen = new Set<ArrayBufferLike>();
  (function walk(d: any) { for (const n of Object.values<any>(d.contents)) { if (FS.isDir(n.mode)) walk(n); else { if (n.contents.buffer !== FS.heap.buffer) seen.add(n.contents.buffer); if (n.omwParts) seen.add(n.omwParts.buffer); } } })(FS.lookupPath('/').node);
  return [...seen].reduce((a, b) => a + b.byteLength, 0);
};

test('1661: on WebGL2 the package goes when the loading screen does, and ICU file stays readable in the engine\'s heap', opts, async () => {
  const t = boot('webgl2');
  assert.throws(() => t.FS.open('/resources/shaders/wgsl/noend.vert.wgsl'));
  assert.throws(() => t.FS.open(PACK), 'nor the pack, which nothing reads there');
  assert.ok(Buffer.from(t.FS.mmap('/icu/icudt68l.dat')).equals(t.src['/icu/icudt68l.dat']!), 'ICU gets every byte');
  t.tick(5);
  assert.equal(t.said.length, 0, 'the loading screen is still up');
  t.window['__omwBoot'].released = 1; t.tick(3);
  assert.equal(await t.pack(), false, `${t.total} bytes of package are still held`);
  assert.ok(kept(t.FS) < 1000, `${kept(t.FS)} bytes kept`);
  for (const [path, b] of Object.entries(t.src)) if (!SHADER.test(path)) assert.ok(t.FS.readFile(path).equals(b), path);
  assert.ok(Buffer.from(t.FS.mmap('/icu/icudt68l.dat')).equals(t.src['/icu/icudt68l.dat']!), 'and could map it again');
  assert.equal(t.said.length, 1);
  srcMatch(t.said[0]!, /^\[mem\] engine package: \d+ MB let go, 0 MB kept .*ICU heap\)$/);
});

test('1661: on WebGPU every shader text stays readable, before, during and after the packing, and the package goes', opts, async () => {
  const t = boot('webgpu');
  const same = (when: string) => { for (const [path, b] of Object.entries(t.src)) if (!path.startsWith('/icu/')) assert.ok(t.FS.readFile(path).equals(b), `${when}: ${path}`); };
  t.FS.mmap('/icu/icudt68l.dat');
  t.tick(5);
  assert.equal(t.window['__omwPack'].shaders, 0, 'nothing is packed while the loading screen is up');
  same('before');
  t.window['__omwBoot'].released = 1;
  t.window['__omwPack'].pack(0); t.window['__omwPack'].pack(0);
  assert.equal(t.window['__omwPack'].shaders, 2);
  // a thread that is in the middle of a file finds the rest of it, however long it takes
  const path = '/resources/shaders/wgsl/0000000000000000.frag.wgsl', open = t.FS.open(path), half = new Uint8Array(100);
  t.FS.streams[3] = open;
  open.stream_ops.read(open, half, 0, 100, 0); t.tick(200);
  assert.equal(t.window['__omwPack'].done, false);
  open.stream_ops.read(open, half, 0, 100, 100);
  assert.ok(Buffer.from(half).equals(t.src[path]!.subarray(100, 200)));
  t.FS.streams[3] = null;
  same('half way');
  t.tick(500);
  assert.equal(t.window['__omwPack'].done, true);
  same('after');
  assert.equal(await t.pack(), false, 'the package is still held');
  const before = kept(t.FS);
  t.FS.unlink(PACK); // the engine has taken it into its own memory
  assert.equal(before - kept(t.FS), 300_000, 'the pack had memory of its own, and nothing else holds it');
  const texts = Object.entries(t.src).filter(([p]) => SHADER.test(p) && p !== PACK).reduce((a, [, b]) => a + b.length, 0);
  assert.ok(t.window['__omwPack'].kept - 300_000 < texts / 8, `${t.window['__omwPack'].kept} bytes kept of ${texts}`);
  const s = t.FS.open('/resources/shaders/wgsl/noend.vert.wgsl'), b = new Uint8Array(5);
  assert.equal(s.stream_ops.read(s, b, 0, 5, 3), 5);
  assert.equal(Buffer.from(b).toString(), 'a() {');
});

test('1661: ICU data that was not mapped, or was given back, gets memory of its own; ?packtrim=0 keeps all', opts, async () => {
  for (const back of [false, true]) {
    const t = boot('webgl2');
    if (back) { t.FS.mmap('/icu/icudt68l.dat'); t.FS.heap.fill(7); } // unmapped, and used for something else
    t.window['__omwBoot'].released = 1; t.tick(3);
    assert.equal(await t.pack(), false);
    assert.ok(t.FS.readFile('/icu/icudt68l.dat').equals(t.src['/icu/icudt68l.dat']!));
    srcMatch(t.said[0]!, /ICU own\)$/);
  }
  const off = boot('webgl2', '?packtrim=0');
  assert.equal(off.window['__omwPack'], undefined);
  assert.equal(await off.pack(), true);
  assert.ok(off.FS.readFile('/resources/shaders/wgsl/noend.vert.wgsl').length > 0);
});

test('1661: the page starts it when every file is in and the engine has not begun', opts, () => {
  srcMatch(page(), /onRuntimeInitialized: function\(\)\{\n[^\n]*__omwRuntimeUp = true;[^\n]*\n\s*omwPackTrimStart\(FS\);/);
});
