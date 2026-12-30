// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2208: the hosted archives in play order. What must hold: every file inside is the original's, byte for byte; what a
// new player meets first lies first; a page opened before the swap reads the original to its end, a page opened after it the
// new file, and neither ever gets the other's bytes; going back is taking one file away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mwDataRoutes } from '../src/net/mwdata-routes';
import { readPlayOrder } from '../src/net/play-order';
import { bsa } from './streamfsgame';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const HERE = import.meta.dirname, ROOT = join(HERE, '..', '..');
/* eslint-disable @typescript-eslint/no-explicit-any */
const tool = async (): Promise<any> => import(pathToFileURL(join(HERE, '..', 'tools', 'play-order.mjs')).href);

const z = (t: string) => Buffer.from(t + '\0', 'latin1');
const field = (k: string, b: Buffer) => { const h = Buffer.alloc(8); h.write(k, 'latin1'); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b]); };
const record = (k: string, ...fs: Buffer[]) => { const b = Buffer.concat(fs), h = Buffer.alloc(16); h.write(k, 'latin1'); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b]); };
const u32 = (...n: number[]) => { const b = Buffer.alloc(4 * n.length); n.forEach((v, i) => b.writeInt32LE(v, 4 * i)); return b; };
const cell = (name: string, flags: number, x: number, y: number, refs: string[], door = '') => record('CELL', field('NAME', z(name)), field('DATA', u32(flags, x, y)),
  ...refs.flatMap((r, i) => [field('FRMR', u32(i + 1)), field('NAME', z(r))]), ...(door ? [field('DNAM', z(door))] : []));

const some = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed * 97) & 255);
/** A world of a ship, a village with one hut, a town, a creature drawn by a list, and one file nobody uses. */
function data() {
  const dir = tmpDir('playorder-'), model = (id: string) => record('STAT', field('NAME', z(id)), field('MODL', z(id + '.nif')));
  writeFileSync(join(dir, 'Morrowind.esm'), Buffer.concat([...['hull', 'tree', 'bed', 'tower', 'far'].map(model), record('CREA', field('NAME', z('rat')), field('MODL', z('r\\rat.nif'))),
    record('LEVC', field('NAME', z('beasts')), field('CNAM', z('rat'))),
    cell('Imperial Prison Ship', 1, 0, 0, ['hull']), cell('', 0, -2, -9, ['tree', 'beasts'], 'Hut'), cell('Hut', 1, 0, 0, ['bed']), cell('', 0, -3, -2, ['tower']), cell('', 0, 30, 30, ['far'])]));
  const files: Record<string, Uint8Array> = {};
  ['meshes/unused.nif', 'meshes/tower.nif', 'meshes/r/xrat.kf', 'meshes/r/rat.nif', 'meshes/far.nif', 'meshes/bed.nif', 'meshes/tree.nif', 'meshes/hull.nif', 'textures/menu_a.dds', 'meshes/empty.nif', 'textures/bark.dds']
    .forEach((n, i) => { files[n] = n.includes('empty') ? new Uint8Array(0) : some(1000 + 7 * i, i); });
  files['meshes/tree.nif'] = new TextEncoder().encode('xx\x05\0\0\0Bark.tga\0yy');
  writeFileSync(join(dir, 'Morrowind.bsa'), bsa(files));
  const pack = join(dir, 'openmw-web-assets.bsa');
  writeFileSync(pack, bsa({ 'meshes/zz.nif': some(500, 50), 'meshes/bed.nif': some(900, 51) }));
  return { dir, pack, files };
}
/** Each file's bytes, by a reader that is not the tool's. */
const contents = async (path: string) => {
  const { bsaHead, bsaFiles } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs')).href), all = readFileSync(path);
  return new Map<string, string>([...bsaFiles(bsaHead(path))].map(([n, f]: [string, any]) => [n, createHash('sha256').update(all.subarray(f.off, f.off + f.size)).digest('hex')]));
};
const noReader = existsSync(join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs')) ? false : 'wasm-build/ is not in the server image';

test('the files are the same, the order is a player\'s, and an overridden file goes last', async () => {
  const { dir, pack } = data(), { build, check, readBsa } = await tool(), out = join(dir, 'out');
  const w = build(dir, out, pack, ['meshes/hull.nif']);
  const e = w.files['Morrowind.bsa'], b = readBsa(join(out, e.file));
  const names = [...b.files].filter((f: any) => f.size).sort((x: any, y: any) => x.at - y.at).map((f: any) => f.name);
  assert.deepEqual(names, ['textures/menu_a.dds', 'meshes/hull.nif', 'meshes/tree.nif', 'textures/bark.dds', 'meshes/r/rat.nif', 'meshes/r/xrat.kf', 'meshes/tower.nif', 'meshes/far.nif', 'meshes/unused.nif', 'meshes/bed.nif']);
  assert.deepEqual(check(dir, out, pack).map((r: any[]) => r[1]), [11, 2]);
  assert.match(w.packed.file, /^openmw-web-assets\.[0-9a-z]{10}\.bsa$/);
  assert.deepEqual(readdirSync(join(out, 'pack')).sort(), [w.packed.file, 'openmw-web-assets.json'].sort());
  // The same input gives the same files and the same names: nothing to download again after a second build.
  assert.equal(build(dir, join(dir, 'again'), pack, ['meshes/hull.nif']).files['Morrowind.bsa'].file, e.file);
});

test('the check finds one changed byte, a swapped pair of files and a cut-off end', async () => {
  const { dir } = data(), { build, check } = await tool(), out = join(dir, 'out');
  const at = join(out, build(dir, out, undefined, []).files['Morrowind.bsa'].file), good = readFileSync(at);
  const bad = (change: (b: Buffer) => Buffer) => { writeFileSync(at, change(Buffer.from(good))); assert.throws(() => check(dir, out)); };
  bad((b) => { b[b.length - 5]! ^= 1; return b; });
  bad((b) => { const o = Buffer.from(b.subarray(16, 20)); b.copy(b, 16, 24, 28); o.copy(b, 24); return b; });
  bad((b) => b.subarray(0, b.length - 1));
  writeFileSync(at, good);
  assert.equal(check(dir, out).length, 1);
});

const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata'), PACK = join(DATA, '..', 'moddata', 'openmw-web-assets.bsa');
const retail = noReader || (existsSync(join(DATA, 'Morrowind.bsa')) && existsSync(PACK) ? false : 'no retail data or asset pack here');

test('retail: every file of the four archives is the original\'s, read by another reader', { skip: retail }, async (t) => {
  const { load, writeBsa } = await tool(), dir = mkdtempSync('/var/tmp/playorder-'); // 0.3 GB at a time, and /tmp is memory here
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const w = load(DATA, PACK);
  for (const b of w.bsas) {
    const to = join(dir, basename(b.path));
    writeBsa(b, w.order, to, (p: string) => w.owner.get(p)[0] === b);
    const [was, is] = [await contents(b.path), await contents(to)];
    assert.equal(is.size, was.size);
    let other = 0;
    for (const [n, h] of was) if (is.get(n) !== h) other++;
    assert.equal(other, 0, `${basename(b.path)}: ${other} files differ`);
    assert.equal(statSync(to).size, statSync(b.path).size);
    rmSync(to);
  }
});

test('retail: a start needs few pieces, and what the rule names is what a real new game read', { skip: retail || (existsSync(join(ROOT, 'play', 'index.html')) ? false : 'no play/') }, async () => {
  const { load, bootNames, BOOT_RULE, PIECE } = await tool(), { parseBootList } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs')).href);
  const w = load(DATA, PACK), start = bootNames(w), recorded = new Map<string, Set<number>>(parseBootList(readFileSync(join(ROOT, 'play', 'index.html'), 'utf8')).entries.map(([p, c]: any) => [basename(p), new Set(c)]));
  const pieces = (b: any, f: any): number[] => { const o = []; for (let q = Math.floor((b.start + f.at) / PIECE); q <= Math.floor((b.start + f.at + Math.max(1, f.size) - 1) / PIECE); q++) o.push(q); return o; };
  for (const b of w.bsas) {
    const list = recorded.get(basename(b.path))!, mine = start.n.filter((p: string) => w.owner.get(p)[0] === b).map((p: string) => b.by.get(p));
    const held = new Set(mine.flatMap((f: any) => pieces(b, f)));
    const unknown = [...list].filter((q) => q * PIECE >= b.start && !held.has(q));
    assert.deepEqual(unknown, [], `${basename(b.path)}: pieces a new game read that hold nothing the order puts first`);
    const never = mine.filter((f: any) => BOOT_RULE.test(f.name) && !pieces(b, f).every((q) => list.has(q))).map((f: any) => f.name);
    assert.deepEqual(never, [], `${basename(b.path)}: named by the rule, never read by a new game`);
  }
  const end = new Map(w.bsas.map((b: any) => [b, b.start])), then = new Set<string>();
  for (const p of w.order) { const [b, f] = w.owner.get(p), at = end.get(b) as number; end.set(b, at + f.size); if (start.n.includes(p)) for (let q = Math.floor(at / PIECE); q <= Math.floor((at + f.size) / PIECE); q++) then.add(basename(b.path) + q); }
  assert.ok(then.size <= 16, `a new character's start: ${then.size} pieces, 14 on 2026-12-22, 77 in the old order`);
});

async function gateway(dataOrigin = '') {
  const { dir, files } = data(), po = join(dir, 'playorder'), game = join(dir, 'gamedata'), { build, readBsa } = await tool();
  mkdirSync(game);
  for (const f of ['Morrowind.esm', 'Morrowind.bsa']) copyFileSync(join(dir, f), join(game, f));
  const route = mwDataRoutes({ gameDataDir: game, playOrderDir: po, mayServe: () => true, dataOrigin: () => dataOrigin });
  const srv = createServer((q, r) => { void Promise.resolve(route(q, r, new URL(q.url ?? '/', 'http://x'))).then((ok) => { if (!ok) { r.writeHead(404); r.end(); } }); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const entry = async () => ((await (await fetch(base + '/mwdata-manifest.json')).json()) as any[]).find((e) => e.p === 'Morrowind.bsa');
  // As play/index.html asks (the last test holds the page to it): `o` where the manifest names one.
  const get = (e: any, from: number, n: number) => fetch(`${base}/mwdata/${e.o ? e.o.f : `${e.p}?v=${e.s.toString(36)}.${e.m.toString(36)}`}`, { headers: { range: `bytes=${from}-${from + n - 1}` } });
  const file = async (e: any, name: string, layout: string) => { const b = readBsa(layout), f = b.by.get(name); const r = await get(e, b.start + f.at, f.size); return { status: r.status, etag: r.headers.get('etag'), body: Buffer.from(await r.arrayBuffer()) }; };
  return { dir, po, game, files, build: () => build(dir, po, undefined, []).files['Morrowind.bsa'], entry, get, file, stop: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}

test('the swap: an open page goes on with the original, a new page gets the new file, neither the other\'s bytes', async () => {
  const g = await gateway(), original = join(g.game, 'Morrowind.bsa');
  try {
    const before = await g.entry();
    assert.equal(before.o, undefined);
    const e = g.build(), after = await g.entry(), ordered = join(g.po, e.file);
    assert.deepEqual(after.o, { f: e.file, s: e.size, b: { n: [0], r: [0] } });
    const { o: _, ...plain } = after;
    assert.deepEqual(plain, before, 'a page that does not know of it reads what it always did');
    for (const n of ['meshes/hull.nif', 'meshes/unused.nif']) {
      const old = await g.file(before, n, original), now = await g.file(after, n, ordered);
      assert.equal(old.status, 206); assert.equal(now.status, 206);
      assert.ok(old.etag && now.etag && old.etag !== now.etag, 'each has an ETag of its own');
      assert.ok(old.body.equals(g.files[n]!), 'the page opened before the swap'); assert.ok(now.body.equals(g.files[n]!), 'the page opened after it');
    }
    // Back again: the list goes, the files stay. A new page has the original, the open one its version.
    renameSync(join(g.po, 'playorder.json'), join(g.po, 'playorder.off'));
    assert.deepEqual(await g.entry(), before);
    assert.ok((await g.file(after, 'meshes/hull.nif', ordered)).body.equals(g.files['meshes/hull.nif']!));
    // The files go too: that page gets no byte of the original. A server without this change answers the same: no such file.
    rmSync(ordered);
    const gone = await g.get(after, 0, 100);
    assert.equal(gone.status, 404);
    assert.equal((await gone.arrayBuffer()).byteLength, 0);
  } finally { await g.stop(); }
});

test('a new file that is cut off, or made from another original, is not handed out', async () => {
  const g = await gateway();
  try {
    const before = await g.entry(), at = join(g.po, g.build().file), good = readFileSync(at);
    writeFileSync(at, good.subarray(0, good.length - 1));
    assert.deepEqual(await g.entry(), before);
    writeFileSync(at, good);
    assert.ok((await g.entry()).o, 'whole again, and nobody touched the list');
    rmSync(at);
    assert.deepEqual(await g.entry(), before, 'taken away, and the list left behind');
    writeFileSync(at, good);
    const later = () => { const t = new Date(Date.now() + 5000); utimesSync(join(g.po, 'playorder.json'), t, t); };
    later();
    assert.ok((await g.entry()).o, 'whole again');
    writeFileSync(join(g.game, 'Morrowind.bsa'), bsa({ 'meshes/other.nif': some(100, 1) }));
    utimesSync(join(g.po, 'playorder.json'), new Date(0), new Date(0));
    assert.equal((await g.entry()).o, undefined);
  } finally { await g.stop(); }
});

test('a disk that fails for a moment is asked again; no list, a wrong list and a missing archive are an answer', async () => {
  const dir = tmpDir('playorder-'), list = join(dir, 'playorder.json'), ask = async () => { let n = 0; assert.equal((await readPlayOrder(dir, dir, () => { n++; })).size, 0); return n; };
  assert.equal(await ask(), 0, 'no list');
  writeFileSync(list, 'not a list');
  assert.equal(await ask(), 0, 'a wrong one');
  writeFileSync(list, JSON.stringify({ files: { 'Morrowind.bsa': { file: 'Morrowind.0123456789.bsa', size: 1, dir: '', from: { size: 1, dir: '' } } } }));
  assert.equal(await ask(), 0, 'the archive is not there');
  rmSync(list); mkdirSync(list); // reads as EISDIR: an error of the disk
  assert.equal(await ask(), 1);
  srcMatch(readFileSync(join(HERE, '..', 'src', 'net', 'mwdata-routes.ts'), 'utf8'), /at: sure \? at : 'unsure'/);
});

test('no play order beside a data origin, which serves the originals whatever is asked', async () => {
  const g = await gateway('https://data.example');
  try { g.build(); assert.equal((await g.entry()).o, undefined); } finally { await g.stop(); }
});

test('the page takes the pieces to fetch first from the archive, and the pack under its own name', { skip: existsSync(join(ROOT, 'play', 'index.html')) ? false : 'no play/' }, async () => {
  const html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  const fn = /var omwBootPieces = \{\};\s*(function omwPieces\(list, kind\)\{[\s\S]*?\n {7}\})/.exec(html);
  assert.ok(fn);
  const at = (b: unknown, kind: string) => (new Function('StreamFS', 'omwBootPieces', `${fn[1]}; return omwPieces;`)({ chunk: 10 }, { '/a.bsa': b }) as (l: unknown[], k: string) => unknown)([{ path: '/a.bsa', offs: [50, 60] }, { path: '/b.bsa', offs: [50] }], kind);
  const is = (offs: number[]) => [{ path: '/a.bsa', offs }, { path: '/b.bsa', offs: [50] }];
  assert.deepEqual(at({ n: [0, 1], r: [0, 2] }, 'new'), is([0, 10]), 'the other archive keeps the page\'s own list');
  assert.deepEqual(at({ n: [0, 1], r: [0, 2] }, 'room'), is([0, 20]));
  assert.deepEqual(at({ n: [0, 1], r: [0, 2] }, 'menu'), is([0, 20]), 'a kind it does not name: never the places of the original');
  assert.deepEqual(at({ n: [], r: [] }, 'new'), is([0]), 'one that says nothing: its directory');
  srcMatch(html, /var o = !window\.__mwDataOrigin && f\.o;\s*if \(o\) \{ __rel = 'mwdata\/' \+ encodeURI\(o\.f\); f\.s = o\.s; omwBootPieces\['\/mwdata\/' \+ f\.p\] = o\.b \|\| \{\}; \}/);
  srcMatch(html, /omwBootPieces\['\/mods\/' \+ ASSET_PACK_NAME\] = o\.b;/);
  assert.equal(html.split('StreamFS.dropOld(').length - 1, 1, 'one place deletes, and it looks whether there is a list first');
});
