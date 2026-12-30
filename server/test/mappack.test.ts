// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2514: the generated relief of earlier visits. It was made again on every visit, and a cell showed it only
// when it was loaded a second time. The page keeps the maps now (play/streamfs.js, StreamFS.maps) and the
// engine takes them at its start. The player's saves come first (findings 1087, 1088): nothing is stored
// into their room, and a save that does not fit takes this store's before the game files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const RES = join(ROOT, 'openmw', 'components', 'resource');
const engine = existsSync(join(RES, 'imagemanager.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(join(ROOT, 'play', 'streamfs.js')) ? {} : { skip: 'play/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = Object.keys(engine).length ? engine : hasGxx ? {} : { skip: 'no host g++' };
const MB = 1048576;

test('OT3-2514: a pack of maps is read back whole or refused, and other maps have another version', host, () => {
  const exe = join(tmpDir('mappack-'), 'mappack');
  execFileSync('g++', ['-std=c++20', '-O2', '-Wall', '-Wextra', '-Werror', '-pthread', '-fsanitize=address,undefined', '-I', join(ROOT, 'openmw'),
    join(ROOT, 'wasm-build', 'mappack-hosttest', 'test.cpp'), ...['mappack', 'mapworker', 'normalgen', 'normalgenold', 's3tcdecode'].map((f) => join(RES, `${f}.cpp`)), '-o', exe],
  { stdio: ['ignore', 'pipe', 'pipe'] });
  const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
  assert.equal(run.status, 0, String(run.stdout).slice(-2000) + String(run.stderr).slice(0, 2000));
  // The maps normalgen.cpp makes of a fixed picture. Another number: raise kMapsVersion (mappack.hpp), so that
  // no visitor keeps relief of the old kind, and put the new pair here.
  assert.equal(/^print .*$/m.exec(String(run.stdout))?.[0], 'print 3617023168 version 1');
});

/* eslint-disable @typescript-eslint/no-explicit-any */
type Disk = Map<string, { bytes: Uint8Array; at: number }>;
/** The page's store on a disk of `quotaMb`; `other`: what the rest of the page uses. */
function visit(disk: Disk, o: { quotaMb?: number; other?: () => number; files?: [string, number | string][]; lies?: boolean; full?: boolean; locked?: string[]; silent?: boolean } = {}) {
  const src = /const maps = (\(\(\) => \{[\s\S]*?\n {2}\}\)\(\));/.exec(readFileSync(join(ROOT, 'play', 'streamfs.js'), 'utf8'))![1]!;
  const quota = (o.quotaMb ?? 10000) * MB, other = o.other ?? (() => 0);
  const used = () => [...disk.values()].reduce((n, f) => n + f.bytes.length, 0) + other();
  let clock = [...disk.values()].reduce((n, f) => Math.max(n, f.at), 0);
  const handle = (name: string) => ({
    getFile: async () => { const f = disk.get(name)!; return { size: f.bytes.length, lastModified: f.at, arrayBuffer: async () => f.bytes.slice().buffer }; },
    createWritable: async () => { if (o.silent) await new Promise(() => {}); let b = new Uint8Array(0); return {
      write: async (x: Uint8Array) => { if (used() + x.length > quota) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); b = x.slice(); },
      close: async () => { disk.set(name, { bytes: b, at: ++clock }); }, abort: async () => {} }; },
  });
  const dir = {
    getDirectoryHandle: async () => dir,
    getFileHandle: async (name: string) => { if (!disk.has(name)) disk.set(name, { bytes: new Uint8Array(0), at: ++clock }); return handle(name); },
    removeEntry: async (name: string) => { if (o.locked?.includes(name)) throw new Error('held'); disk.delete(name); },
    async *entries() { for (const name of [...disk.keys()]) yield [name, handle(name)]; },
  };
  const navigator = { storage: { getDirectory: async () => dir, estimate: async () => (o.lies ? { quota: used() + 10240 * MB, usage: used() } : { quota, usage: used() }) } };
  const S = { all: new Map(o.files ?? [['/mwdata/Morrowind.bsa', 300], ['/mwdata/Morrowind.esm', 80]]) }, ST = { full: o.full };
  return new Function('S', 'ST', 'navigator', `return ${src};`)(S, ST, navigator) as {
    open(level: number, mb: number): Promise<void>; next(): number; take(): Uint8Array; stale(): void; put(b: Uint8Array): Promise<void>; drop(): Promise<number> };
}
const pack = (n: number, mb = 1) => new Uint8Array(mb * MB).fill(n);
const taken = (m: ReturnType<typeof visit>) => { const out: number[] = []; while (m.next()) out.push(m.take()[0]!); return out; };
const sum = (d: Disk) => [...d.values()].reduce((n, f) => n + f.bytes.length, 0) / MB;

test('OT3-2514: the second visit has the maps of the first, before the engine starts', page, async () => {
  const disk: Disk = new Map();
  const a = visit(disk);
  await a.open(2, 48);
  assert.deepEqual(taken(a), [], 'nothing on a first visit');
  await a.put(pack(1)); await a.put(pack(2));
  const b = visit(disk);
  await b.open(2, 48);
  assert.deepEqual(taken(b), [2, 1]);
  const swapped = visit(disk, { files: [['/mwdata/Morrowind.bsa', '300@2'], ['/mwdata/Morrowind.esm', 80]] });
  await swapped.open(2, 48);
  assert.deepEqual(taken(swapped), [], 'nor those of a file replaced by one of the same size');
  const mid = visit(disk);
  await mid.open(1, 24);
  assert.deepEqual(taken(mid), [], 'the maps of another level are not taken');
  const modded = visit(disk, { files: [['/mwdata/Morrowind.bsa', 300], ['/spmods/x/Textures/tx_wall.dds', 5]] });
  await modded.open(2, 48);
  assert.deepEqual(taken(modded), [], 'nor those of other textures');
  const plugin = visit(disk, { files: [['/mwdata/Morrowind.bsa', 300], ['/mwdata/Morrowind.esm', 80], ['/mwdata/quest.esp', 5]] });
  await plugin.open(2, 48);
  assert.deepEqual(taken(plugin), [2, 1], 'a plugin without textures changes nothing');
});

test('OT3-2514: two texture mods that change places have other relief', page, async () => {
  const disk: Disk = new Map(), a: [string, number] = ['/omwspmods/a/textures/tx_wall.dds', 5], b: [string, number] = ['/omwspmods/b/textures/tx_wall.dds', 6];
  const first = visit(disk, { files: [a, b] });
  await first.open(2, 48);
  await first.put(pack(1));
  const same = visit(disk, { files: [a, b] }), other = visit(disk, { files: [b, a] });
  await same.open(2, 48); await other.open(2, 48);
  assert.deepEqual([taken(same), taken(other)], [[1], []]);
});

test('OT3-2514: an empty file, left by a page that was closed while it stored, does not hide the maps behind it', page, async () => {
  const disk: Disk = new Map();
  const a = visit(disk);
  await a.open(2, 48);
  await a.put(pack(1));
  const name = [...disk.keys()][0]!;
  disk.set(name + 'x', { bytes: new Uint8Array(0), at: 99 });
  const b = visit(disk);
  await b.open(2, 48);
  assert.deepEqual(taken(b), [1]);
  assert.equal(disk.has(name + 'x'), false);
});

test('OT3-2514: a browser that never answers keeps no save waiting, and the maps do not pile up in memory', { ...page, timeout: 20000 }, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const disk: Disk = new Map();
  const a = visit(disk);
  await a.open(2, 48);
  await a.put(pack(1));
  const b = visit(disk, { silent: true });
  await b.open(2, 48);
  const lines = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => b.put(pack(i)));
  assert.equal(new Set(lines).size, 4, 'four at most');
  const got = b.drop();
  t.mock.timers.tick(3000);
  assert.equal(await got, 0, 'the save goes on to the game files');
});

test('OT3-2514: a pack the engine refused is deleted, and the store keeps to its size, the oldest first', page, async () => {
  const disk: Disk = new Map();
  const a = visit(disk);
  await a.open(2, 4);
  for (let i = 1; i <= 6; ++i) await a.put(pack(i));
  assert.equal(sum(disk), 4);
  const b = visit(disk);
  await b.open(2, 4);
  assert.equal(b.next(), MB);
  assert.equal(b.take()[0], 6);
  b.stale();
  assert.deepEqual(taken(b), [5, 4, 3]);
  await b.put(pack(7));
  assert.equal([...disk.values()].some((f) => f.bytes[0] === 6), false);
});

test('OT3-2514: nothing is stored into the room of the saves', page, async () => {
  const disk: Disk = new Map();
  const near = visit(disk, { quotaMb: 1000, other: () => 899 * MB + MB / 2 }); // a tenth is left alone: half a MB is free
  await near.open(2, 48);
  await near.put(pack(1));
  assert.equal(disk.size, 0);
  const streams = visit(disk, { full: true }); // the store of the game files has found the storage full
  await streams.open(2, 48);
  await streams.put(pack(1));
  assert.equal(disk.size, 0);
  // A browser that says "10 GB more than you use": the write fails, nothing is left behind, and it is not tried again.
  const lied = visit(disk, { quotaMb: 100, other: () => 99.5 * MB, lies: true });
  await lied.open(2, 48);
  await lied.put(pack(1));
  await lied.put(pack(2, 0.25));
  assert.equal(disk.size, 0);
});

test('OT3-2514: a save that does not fit gets this room first, and it is not taken again', page, async () => {
  const disk: Disk = new Map();
  const a = visit(disk);
  await a.open(2, 48);
  for (let i = 1; i <= 5; ++i) await a.put(pack(i));
  const writing = a.put(pack(6)); // one that waits its turn is not written any more
  assert.equal(await a.drop(), 5 * MB);
  await writing;
  assert.equal(disk.size, 0);
  await a.put(pack(7));
  assert.equal(disk.size, 0);
  assert.equal(a.next(), 0);
  const src = readFileSync(join(ROOT, 'play', 'streamfs.js'), 'utf8');
  srcMatch(src, /async giveRoom\(bytes\) \{\s*const own = await maps\.drop\(\);/);
  srcMatch(src, /return own \+ await new Promise\(/);
});

test('OT3-2514: no file store in this browser: nothing happens', page, async () => {
  const src = /const maps = (\(\(\) => \{[\s\S]*?\n {2}\}\)\(\));/.exec(readFileSync(join(ROOT, 'play', 'streamfs.js'), 'utf8'))![1]!;
  const m = new Function('S', 'ST', 'navigator', `return ${src};`)({ all: new Map([['a.bsa', 1]]) }, {}, { storage: {} });
  await m.open(2, 48);
  await m.put(pack(1));
  assert.equal(m.next(), 0);
  assert.equal(await m.drop(), 0);
});

test('OT3-2514: the page reads the maps before the start, at most 1.5 s, on both ways to the data; the engine takes them first', { ...page, ...engine }, () => {
  const html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  srcMatch(html, /__keptMaps\(\);\s*removeRunDependency\('mw-local'\);/);
  srcMatch(html, /__keptMaps\(\);\s*var released = false, release = function\(\)\{ if \(released\) return; released = true; removeRunDependency\('mw-data'\); \};/);
  srcMatch(html, /addRunDependency\('kept-maps'\);\s*setTimeout\(go, 1500\);/);
  srcMatch(html, /window\.__omwGenNormals = __genNormals;/);
  const g = readFileSync(join(RES, 'generatedmaps.cpp'), 'utf8');
  srcMatch(g, /entry\.mSerial = fromStore \? 0 : \+\+mSerial;/, 'the newest pack comes first: in order of arrival its maps would be the first to go');
  srcMatch(g, /it->second\.mSerial = \+\+mSerial;\s*return \(gloss/, 'the first use in this visit counts');
  srcMatch(g, /const std::uint32_t parts\[\] = \{ kMapsVersion, sharedMaterials\(mVFS\)\.hash\(\),/, 'another material table, other maps');
  srcMatch(g, /mVersion = hashBytes\(parts, sizeof\(parts\)\);\s*restore\(1000\);/);
  srcMatch(g, /restore\(1\);[^\n]*\n\s*save\(\);/, 'what comes later is taken one pack a frame');
  srcMatch(g, /if \(!fromStore && mSaved\.insert\(diffuse\)\.second\)\s*\{\s*writeMap\(/);
});
