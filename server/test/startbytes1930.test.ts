// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1930 (OT3-3036): THE FIRST VISIT WAITED FOR 250 MB AND NEEDED 75. The files the first load reads are 20 MB, strewn over
// the archives, and the boot fetched the 160 MB of 2 MB pieces around them; the intro film, the guide's lines and the sounds of the
// world (39 MB), none of them read before the load is over, were waited for too. 80 s on 25 Mbit/s before the engine began.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { until } from './streamfsgame';
import { CHUNK, SIZE, game } from './streamfsreal';

const ROOT = join(import.meta.dirname, '..', '..');
const PAGE = process.env.PAGESRC ?? join(ROOT, 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const PACK = join(DATA, '..', 'moddata', 'openmw-web-assets.bsa');
const noData = skip || (existsSync(join(DATA, 'Morrowind.esm')) && existsSync(PACK) ? false : 'no retail data or asset pack here');
const html = () => readFileSync(PAGE, 'utf8');
const onDisk = (p: string) => (p.startsWith('/mods/') ? join(DATA, '..', 'moddata', p.slice(6)) : join(DATA, p.slice(8)));
type Item = { path: string; offs?: number[]; spans?: [number, number][] };
type Kind = '__omwNewGame' | '__omwBootRoom' | '__omwTitleMenu';

/** The page's own table and its reader. */
function lib(): any {
  const h = html(), at = h.indexOf('/*START BYTES*/'), end = h.indexOf('/*END START BYTES*/');
  return at < 0 ? {} : new Function(`${h.slice(at, end)}\nreturn { OMW_START_BYTES, omwStartBytes };`)();
}
const SHIPPED = skip ? {} : lib().OMW_START_BYTES ?? {};
const sizeOf = (p: string) => Object.values(SHIPPED as Record<string, Record<string, [number, string]>>).map((t) => t[p]?.[0]).find(Boolean);

/** Runs the page's boot list as it is: what is waited for, in order, and what is asked for once that is here. */
async function boot(kind: Kind, o: { files: string[]; size?: (p: string) => number | undefined; search?: string; line?: number; ahead?: boolean; off?: string[]; ordered?: Record<string, { n?: number[]; r?: number[] }> }) {
  const h = html(), from = h.indexOf('var LD = window.__omwLoading, pre = '), to = h.indexOf('window.__omwPreload = d;', from);
  assert.ok(from > 0 && to > from, 'the boot list is where it was');
  const waited: Item[][] = [], ahead: { items: Item[]; now: boolean }[] = [], dropped: string[][] = [], bar: number[] = [], text: string[] = [];
  const window: Record<string, any> = { __omwLoading: { set: (_p: unknown, _t: string, sub: string) => text.push(sub), step: (n: number) => bar.push(n) }, __omwFx: { off: o.off ?? [] }, [kind]: true, __omwSkipMenu: kind !== '__omwTitleMenu' };
  let now = 1e12;
  const StreamFS = {
    dropOld: async (keep: string[]) => { dropped.push([...keep]); return 0; }, chunk: CHUNK, sizeOf: o.size ?? sizeOf, mounted: (re: RegExp) => o.files.filter((p) => re.test(p)), canFetchAhead: () => o.ahead ?? true,
    fetchAhead: (items: Item[], n: boolean) => { ahead.push({ items: [...items], now: n }); return items.length; },
    preload: async (items: Item[], progress: (d: any) => void) => { waited.push([...items]); for (const part of [0.5, 1]) progress({ done: 1, total: 100, bytes: 1, have: part * 74 * 1048576, part }); now += 10_000; return { line: (o.line ?? 25) * 1.25e6 }; },
  };
  const po = /var omwBootPieces = \{\};\n([\s\S]*?)\n {7}async function mountAssetPack/.exec(h)?.[1] ?? ''; // OT3-2208
  const l = lib(), norm = (search: string, off: string[]) => search + (off ?? []).map((x) => `&${x}=0`).join('');
  vm.runInNewContext(`${po}\n${h.slice(from, to)} });`, { omwBootPieces: o.ordered ?? {}, window, StreamFS, location: { search: o.search ?? '' }, omwStartBytes: l.omwStartBytes, omwFxSearch: norm, append() {}, Date: { now: () => now }, Math, setTimeout });
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  return { waited, ahead, bar, text, dropped };
}
const FEW = ['/mwdata/Morrowind.esm', '/mwdata/Sound/Fx/foot/walkl.wav', '/mwdata/Sound/Fx/regn/wndcalm.wav', '/mwdata/Sound/Vo/Misc/CharGen Boat1.mp3', '/mwdata/Video/mw_intro.bik', '/mwdata/Video/mw_logo.bik', '/mwdata/Video/menu_background.bik'];
const names = (l: Item[] | undefined) => (l ?? []).map((i) => i.path.split('/').pop());

test('finding 1930: a new character waits for the content files and the bytes the start reads; the film, the guide and the sounds follow, in that order', { skip }, async () => {
  const b = await boot('__omwNewGame', { files: FEW });
  assert.equal(b.waited.length, 1);
  const w = b.waited[0]!;
  assert.deepEqual(w.filter((i) => /\.(wav|mp3|bik)$/.test(i.path) && !i.offs).map((i) => i.path), []);
  assert.deepEqual(w.filter((i) => /\.bsa$/.test(i.path) && i.offs).map((i) => i.path), [], 'no archive in whole pieces');
  assert.equal(w.filter((i) => i.spans).length, 4);
  assert.deepEqual([names(b.ahead[0]?.items), b.ahead[0]?.now], [['mw_intro.bik', 'CharGen Boat1.mp3', 'walkl.wav', 'wndcalm.wav'], true]);
  assert.match(html(), /if \(startLater && window\.__omwNewGame\) StreamFS\.fetchAhead\(startLater\.concat\(/, 'the pieces around them still come, later');
});

test('OT3-2208: an archive in play order is as long as the original: never the original\'s byte places, but the pieces it brings', { skip }, async () => {
  const of = (b: { waited: Item[][] }, p: string) => JSON.stringify(b.waited[0]!.filter((i) => i.path === p)); // text: the objects are another realm's
  const M = '/mwdata/Morrowind.bsa', P = '/mods/openmw-web-assets.bsa', all = [M, '/mwdata/Tribunal.bsa', '/mwdata/Bloodmoon.bsa', P];
  const one = await boot('__omwNewGame', { files: FEW, ordered: { [M]: { n: [0, 1, 2], r: [0, 1] } } });
  assert.equal(of(one, M), JSON.stringify([{ path: M, offs: [0, CHUNK, 2 * CHUNK] }]));
  assert.equal(one.waited[0]!.filter((i) => i.spans).length, 3, 'the three others as they were');
  for (const kind of ['__omwNewGame', '__omwBootRoom', '__omwTitleMenu'] as const) {
    const b = await boot(kind, { files: FEW, ordered: Object.fromEntries(all.map((p) => [p, { n: [0, 1], r: [0, 1] }])) });
    for (const p of all) assert.equal(of(b, p), JSON.stringify([{ path: p, offs: [0, CHUNK] }]), `${kind} ${p}`);
    if (kind === '__omwNewGame') assert.deepEqual(names(b.ahead[0]?.items).slice(0, 1), ['mw_intro.bik'], 'the film still comes behind the start');
    for (const a of b.ahead) assert.deepEqual(a.items.filter((i) => /\.bsa$/.test(i.path) && (i.offs ?? []).some((x) => x > CHUNK)), [], `${kind}: nor later`);
  }
});

test('finding 1930: on a line too slow for the film, and where nothing can be kept, they are waited for as before', { skip }, async () => {
  const slow = await boot('__omwNewGame', { files: FEW, line: 5 });
  assert.deepEqual(slow.waited.slice(1).map(names), [['mw_intro.bik']]);
  assert.deepEqual(slow.text, ['37 MB · 50%', '74 MB · 100%', '111 MB', '148 MB'], 'the second wait goes on where the first ended');
  assert.deepEqual(slow.bar, [33, 45], 'and the bar does not go back');
  const none = await boot('__omwNewGame', { files: FEW, ahead: false });
  assert.deepEqual(none.waited.slice(1).map(names), [['mw_intro.bik', 'CharGen Boat1.mp3', 'walkl.wav', 'wndcalm.wav']]);
});

test('finding 1930: a returning character and the title menu, too; the title keeps its films in front', { skip }, async () => {
  const room = await boot('__omwBootRoom', { files: FEW });
  assert.deepEqual(names(room.waited[0]!.filter((i) => !i.spans)), ['Morrowind.esm']);
  assert.deepEqual(names(room.ahead[0]?.items), ['walkl.wav', 'wndcalm.wav']);
  const menu = await boot('__omwTitleMenu', { files: FEW });
  assert.deepEqual(names(menu.waited[0]!.filter((i) => !i.spans)), ['Morrowind.esm', 'mw_logo.bik', 'menu_background.bik']);
});

test('finding 1930: an archive of another size, ?startbytes=0 and the live switch fetch whole pieces as before', { skip }, async () => {
  const other = await boot('__omwNewGame', { files: FEW, size: (p) => (p.startsWith('/mods/') ? 5 : sizeOf(p)) });
  assert.deepEqual(names(other.waited[0]!.filter((i) => i.offs && /bsa$/.test(i.path))), ['openmw-web-assets.bsa']);
  assert.equal(other.waited[0]!.filter((i) => i.spans).length, 3);
  for (const how of [{ search: '?startbytes=0' }, { off: ['startbytes'] }]) {
    const b = await boot('__omwNewGame', { files: FEW, ...how });
    assert.deepEqual([b.waited[0]!.some((i) => i.spans), names(b.waited[0]!.filter((i) => !i.offs)).filter((n) => /bik|mp3|walkl/.test(n!)), b.ahead.length], [false, ['walkl.wav', 'CharGen Boat1.mp3', 'mw_intro.bik'], 0]);
  }
});

test('finding 1930: the bar shows the part of the bytes, not of the files', { skip }, async () => {
  assert.deepEqual((await boot('__omwNewGame', { files: FEW })).bar, [22 + 11, 22 + 23]);
});

test('finding 1930: how much is waited for, with the retail files and the pack that ships', { skip: noData }, async () => {
  const files: string[] = [], walk = (dir: string, at: string) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = `${at}/${e.name}`; if (e.isDirectory() || (e.isSymbolicLink() && statSync(join(dir, e.name)).isDirectory())) walk(join(dir, e.name), p); else files.push(p); } };
  walk(DATA, '/mwdata');
  const mb = (l: Item[]) => l.reduce((n, i) => {
    const size = statSync(onDisk(i.path)).size;
    if (i.spans) return n + i.spans.reduce((m, [a, b]) => m + b - a, 0);
    if (i.offs) return n + i.offs.reduce((m, o) => m + Math.max(0, Math.min(CHUNK, size - o)), 0);
    return n + (/\.esm$/i.test(i.path) ? size * 0.38 : size);
  }, 0) / 1e6;
  for (const [kind, most] of [['__omwNewGame', 65], ['__omwBootRoom', 65], ['__omwTitleMenu', 80]] as [Kind, number][]) {
    const b = await boot(kind, { files, size: (p) => statSync(onDisk(p)).size });
    const n = b.waited.reduce((m, l) => m + mb(l), 0);
    assert.ok(n < most, `${kind}: ${n.toFixed(0)} MB are waited for before the engine starts, at most ${most} meant`);
  }
});

test('finding 1930: the table fits the archives: their sizes, their directories, and every model of the ship', { skip: noData }, async () => {
  const { bsaHead, bsaFiles, ARCHIVES } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs')).href);
  const { readRecords, zstr, sub } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href);
  const spans = (kind: string) => new Map<string, [number, number][]>(lib().omwStartBytes(kind, (p: string) => statSync(onDisk(p)).size, '').spans.map((s: Item) => [s.path, s.spans]));
  const where = new Map<string, { arch: string; off: number; size: number }>();
  for (const [arch] of ARCHIVES) for (const [n, f] of bsaFiles(bsaHead(onDisk(arch)))) where.set(n, { arch, ...f });
  for (const kind of ['new', 'room', 'menu']) {
    const s = spans(kind);
    for (const [arch, rows] of Object.entries(SHIPPED[kind] as Record<string, [number, string]>)) {
      assert.equal(rows[0], statSync(onDisk(arch)).size, `${kind}: ${arch} is another file than the one recorded: record again (wasm-build/start-bytes.mjs)`);
      const l = s.get(arch)!;
      assert.ok(l[0]![0] === 0 && l[0]![1] >= bsaHead(onDisk(arch)).length, `${kind}: the directory of ${arch}`);
      let at = -1;
      for (const [a, b] of l) { assert.ok(a > at && b > a && b <= rows[0], `${kind}: ${arch} ${a}-${b}`); at = b; }
    }
  }
  const refs = new Set<string>(), models = new Map<string, string>();
  for (const r of readRecords(join(DATA, 'Morrowind.esm'))) {
    if (r.type === 'CELL') {
      if (zstr(sub(r, 'NAME')).toLowerCase() !== 'imperial prison ship') continue;
      let first = true;
      for (const [k, v] of r.subs) if (k === 'NAME') { if (first) first = false; else refs.add(zstr(v).toLowerCase()); }
    } else { const m = sub(r, 'MODL'), id = sub(r, 'NAME'); if (m && id) models.set(zstr(id).toLowerCase(), zstr(m).toLowerCase().replace(/\//g, '\\')); }
  }
  const s = spans('new'), out: string[] = [];
  refs.delete('northmarker'); // the engine never draws it
  for (const id of refs) { const f = models.get(id) && where.get('meshes\\' + models.get(id)); if (f && !s.get(f.arch)?.some(([a, b]) => a <= f.off && f.off + f.size <= b)) out.push(id); }
  assert.ok(refs.size > 20);
  assert.deepEqual(out, [], 'things in the ship whose model the start does not hold');
});

const PACKED = '/mods/openmw-web-assets.bsa';
test('finding 2134: the page takes the files the pack stands in for when the pack is not mounted, and only then', { skip }, () => {
  for (const kind of ['new', 'room', 'menu']) {
    const get = (size: (p: string) => number | undefined) => new Map<string, [number, number][]>(lib().omwStartBytes(kind, size, '').spans.map((s: Item) => [s.path, s.spans]));
    const total = (m: Map<string, [number, number][]>, but = '') => [...m].filter(([p]) => p !== but).flatMap(([, l]) => l).reduce((n, [a, b]) => n + b - a, 0);
    const on = get(sizeOf), off = get((p) => (p === PACKED ? undefined : sizeOf(p)));
    assert.ok(on.has(PACKED) && !off.has(PACKED), kind);
    assert.ok(total(off) > total(on, PACKED), `${kind}: more of the game's own archives`);
    assert.equal(total(get((p) => (p === PACKED ? 5 : sizeOf(p)))), total(on, PACKED), `${kind}: another pack is a pack`);
    for (const [p, l] of off) {
      let at = -1;
      for (const [a, b] of l) { assert.ok(a > at && b > a, `${kind}: ${p} ${a}-${b}: in order, apart`); at = b; }
      for (const [a, b] of on.get(p)!) assert.ok(l.some(([x, y]) => x <= a && b <= y), `${kind}: ${p}: nothing lost`);
    }
  }
});

test('finding 2134: a start without the pack holds the original of every file it takes from the pack, and every model of the ship', { skip: noData }, async () => {
  const { bsaHead, bsaFiles, ARCHIVES } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs')).href);
  const { readRecords, zstr, sub } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href);
  const size = (p: string) => statSync(onDisk(p)).size, own = new Map<string, { arch: string; off: number; size: number }>();
  for (const [arch] of ARCHIVES) if (arch !== PACKED) for (const [n, f] of bsaFiles(bsaHead(onDisk(arch)))) own.set(n, { arch, ...f });
  const spans = (kind: string, pack: boolean) => new Map<string, [number, number][]>(lib().omwStartBytes(kind, (p: string) => (p === PACKED && !pack ? undefined : size(p)), '').spans.map((s: Item) => [s.path, s.spans]));
  const lost = (names: Iterable<string>, s: Map<string, [number, number][]>) => [...names].filter((n) => { const f = own.get(n); return f && !s.get(f.arch)?.some(([a, b]) => a <= f.off && f.off + f.size <= b); });
  for (const kind of ['new', 'room', 'menu']) {
    const on = spans(kind, true), used = [...bsaFiles(bsaHead(onDisk(PACKED)))].filter(([, f]) => on.get(PACKED)!.some(([a, b]) => a < f.off + f.size && f.off < b)).map(([n]) => n as string);
    assert.deepEqual(lost(used, spans(kind, false)).slice(0, 5), [], `${kind}: originals the start without the pack does not hold (wasm-build/start-bytes.mjs)`);
    if (kind === 'new') assert.ok(lost(used, on).length > 50, 'with the pack they are not fetched');
  }
  const refs = new Set<string>(), models = new Map<string, string>();
  for (const r of readRecords(join(DATA, 'Morrowind.esm'))) {
    if (r.type === 'CELL') {
      if (zstr(sub(r, 'NAME')).toLowerCase() !== 'imperial prison ship') continue;
      let first = true;
      for (const [k, v] of r.subs) if (k === 'NAME') { if (first) first = false; else refs.add(zstr(v).toLowerCase()); }
    } else { const m = sub(r, 'MODL'), id = sub(r, 'NAME'); if (m && id) models.set(zstr(id).toLowerCase(), 'meshes\\' + zstr(m).toLowerCase().replace(/\//g, '\\')); }
  }
  refs.delete('northmarker');
  assert.deepEqual(lost([...refs].map((id) => models.get(id) ?? ''), spans('new', false)), [], 'models of the ship');
});

const SPANS: [number, number][] = [[0, 8192], [CHUNK - 4096, CHUNK + 4096], [5 * CHUNK + 409600, 5 * CHUNK + 491520], [SIZE - 1000, SIZE]];
const LEFT = SPANS.reduce((n, [a, b]) => n + b - a, 0);
async function reader(f: (g: Awaited<ReturnType<typeof game>>, right: (at: number, len: number) => void, asked: () => number[]) => Promise<void>, lru = 0) {
  const g = await game(lru ? `?lru=${lru}` : '');
  try { await f(g, (at, len) => assert.equal(g.is(g.read(at, len).b, at, len), 0, `${len} bytes at ${at}`), () => [Atomics.load(g.st, 5), Atomics.load(g.st, 6)]); } finally { await g.close(); }
}
test('finding 1930: only those bytes are fetched, and read without another request', { skip, timeout: 60_000 }, () => reader(async (g, right, asked) => {
  const d = await g.SF.preload([{ path: '/mwdata/m.bsa', spans: SPANS }], () => {}, 30_000);
  assert.deepEqual([d.done, d.total, d.line, asked()], [4, 4, LEFT, [4, LEFT]]);
  for (const [a, b] of SPANS) { right(a, b - a); right(a + 100, 700); }
  assert.deepEqual(asked(), [4, LEFT]);
  right(8000, 9000); // out of a range and on, over its edge
  right(CHUNK - 9000, 20_000); // before it, through it, behind it
  assert.ok(asked()[0]! > 4);
}));

test('OT3-2405: when the loading screen goes they stay until their piece is on the device: nothing the start brought comes twice with the game stopped', { skip, timeout: 60_000 }, () => reader(async (g, right, asked) => {
  await g.SF.preload([{ path: '/mwdata/m.bsa', spans: SPANS }], () => {}, 30_000);
  g.SF.started();
  assert.equal(g.SF.stats().startKept, LEFT);
  for (const [a, b] of SPANS) right(a, b - a);
  assert.deepEqual(asked(), [4, LEFT], 'the moons, read again behind the first hatch');
  // The piece round one of them is fetched ahead, as every piece of the start is: its bytes go, and it is read from the device.
  g.SF.fetchAhead([{ path: '/mwdata/m.bsa', offs: [5 * CHUNK] }], true);
  await until('the piece is stored', () => g.SF.stats().startKept < LEFT);
  assert.equal(g.SF.stats().startKept, LEFT - 81920);
  const was = asked()[0];
  right(5 * CHUNK + 409600, 5000);
  assert.equal(asked()[0], was, 'and not from the line');
  // One that lies over an edge goes when both of its pieces are there.
  g.SF.fetchAhead([{ path: '/mwdata/m.bsa', offs: [0] }], true);
  await until('the first piece', () => g.SF.stats().startKept === 8192 + 1000);
  g.SF.fetchAhead([{ path: '/mwdata/m.bsa', offs: [CHUNK, 8 * CHUNK] }], true);
  await until('all of them', () => g.SF.stats().startKept === 0);
}));

test('OT3-2405: a piece the game has read itself is asked for once more, so that the bytes of the start in it can go', { skip, timeout: 60_000 }, () => reader(async (g, right) => {
  await g.SF.preload([{ path: '/mwdata/m.bsa', spans: SPANS }], () => {}, 30_000);
  g.SF.started();
  for (const s of [0, 1, 5, 8]) right(s * CHUNK + 20_000, 5000); // beside them: their pieces come whole
  g.SF.fetchAhead([{ path: '/mwdata/m.bsa', offs: [0, CHUNK] }], true); // at once
  g.SF.fetchAhead([{ path: '/mwdata/m.bsa', offs: [5 * CHUNK, 8 * CHUNK] }]); // behind everything
  await until('all of them', () => g.SF.stats().startKept === 0);
  for (const [a, b] of SPANS) right(a, b - a);
}));

test('OT3-2405: they count in the room the page may take, and go with the page', { skip, timeout: 60_000 }, () => reader(async (g) => {
  await g.SF.preload([{ path: '/mwdata/m.bsa', spans: [[0, 3 * CHUNK]] }], () => {}, 30_000);
  g.SF.started();
  const { startKept, lruMax } = g.SF.stats();
  assert.equal(startKept, 3 * CHUNK);
  for (let i = 3; i < 8; i++) g.read(i * CHUNK, 100);
  assert.ok(g.SF.stats().cached + 3 <= lruMax, `${g.SF.stats().cached} pieces and 3 of the start, ${lruMax} may be held`);
  g.SF.release();
  assert.equal(g.SF.stats().startKept, 0);
}, 7));

test('finding 1930: what this device holds is not fetched again', { skip, timeout: 60_000 }, () => reader(async (g, right, asked) => {
  await g.SF.preload([{ path: '/mwdata/m.bsa' }], () => {}, 30_000); // every piece, into the store
  const was = asked();
  g.SF.release(); g.SF.started(); // out of the page's memory
  const d = await g.SF.preload([{ path: '/mwdata/m.bsa', spans: SPANS }], () => {}, 30_000);
  assert.deepEqual([d.done, d.bytes, asked()], [4, 0, was]);
  for (const [a, b] of SPANS) right(a, b - a);
  assert.deepEqual(asked(), was);
}));

test('OT3-2208: an old profile started twice from a server without a list loses nothing it has stored', { skip }, async () => {
  const files = [...FEW, '/mwdata/Morrowind.bsa', '/mwdata/Tribunal.bsa', '/mods/openmw-web-assets.bsa'];
  for (let start = 0; start < 2; start++) assert.deepEqual((await boot('__omwBootRoom', { files })).dropped, [], 'nobody is told to delete');
  // With one: only of what is read in play order. The pack here is served as it always was, or its list came too late.
  assert.deepEqual((await boot('__omwBootRoom', { files, ordered: { '/mwdata/Morrowind.bsa': { r: [0] } } })).dropped, [['/mwdata/Tribunal.bsa', '/mods/openmw-web-assets.bsa']]);
});
