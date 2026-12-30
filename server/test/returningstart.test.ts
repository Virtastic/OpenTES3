// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 924 (OT3-2220): A RETURNING PLAYER'S START READ A PLACE NOBODY SEES. Until the server's record moves
// them home, a returning character stood at the game's default start, the middle of cell 0,0: 28 cells at the
// default viewing distance, 81 pieces of 2 MB, read one at a time with the page frozen. On a device that did
// not hold them the first frame came after 32 to 75 s (live 2026-12). Then home was read the same way.
// Now they wait in one small room, fetched with what every start reads before the engine runs; home is named
// to the page when the record arrives, and the move is made when its bytes are here (bootroom.lua, Lua runner).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, openSync, readFileSync, readSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const CPP = 'openmw/apps/openmw';
const skip = existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, CPP)) ? false : 'play/ or openmw/ is not in this build context';
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const PACK = join(DATA, '..', 'moddata', 'openmw-web-assets.bsa');
const noData = skip || (existsSync(join(DATA, 'Morrowind.esm')) && existsSync(PACK) ? false : 'no retail data or asset pack here');
const MB2 = 2 * 1024 * 1024;

const roomName = () => /kBootRoom = "([^"]+)"/.exec(read(`${CPP}/mwmp/bootroom.hpp`))?.[1] ?? '';
/** The page's list for a returning start: archive -> piece numbers. */
function startList(): Map<string, number[]> {
  const html = read('play/index.html');
  const at = html.indexOf('if (window.__omwBootRoom) startSet(');
  assert.ok(at > 0, 'the page has no list for a returning start');
  const out = new Map<string, number[]>();
  for (const m of html.slice(at, html.indexOf('].map(', at)).matchAll(/\['([^']+)',\s*\[([\d,\s]*)\]\]/g)) out.set(m[1]!, m[2]!.split(',').map(Number));
  return out;
}

function* records(file: string): Generator<[string, Buffer]> {
  const d = readFileSync(file);
  for (let p = 0; p < d.length;) { const n = d.readUInt32LE(p + 4); yield [d.toString('latin1', p, p + 4), d.subarray(p + 16, p + 16 + n)]; p += 16 + n; }
}
function* fields(b: Buffer): Generator<[string, Buffer]> {
  for (let p = 0; p < b.length;) { const n = b.readUInt32LE(p + 4); yield [b.toString('latin1', p, p + 4), b.subarray(p + 8, p + 8 + n)]; p += 8 + n; }
}
const str = (b: Buffer) => b.toString('latin1').split('\0')[0]!;

test('finding 924: the room holds nobody, nothing scripted, no water, and has a door to stand at', { skip: noData }, () => {
  const kinds = new Map<string, string>(), scripted = new Set<string>();
  let refs: string[] | null = null, flags = 0, landing = false;
  const want = roomName().toLowerCase();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const [t, b] of records(join(DATA, f))) {
    if (t === 'CELL') {
      let name: string | null = null, fl = 0; const mine: string[] = [];
      for (const [k, v] of fields(b)) {
        if (k === 'NAME') { if (name === null) name = str(v).toLowerCase(); else mine.push(str(v).toLowerCase()); }
        else if (k === 'DATA' && v.length === 12 && !mine.length) fl = v.readUInt32LE(0);
        else if (k === 'DNAM' && str(v).toLowerCase() === want) landing = true;
      }
      if (name === want) { refs = [...(refs ?? []), ...mine]; flags = fl; }
    } else {
      let id = '';
      for (const [k, v] of fields(b)) { if (k === 'NAME' && !id) { id = str(v).toLowerCase(); kinds.set(id, t); } else if (k === 'SCRI' && id) scripted.add(id); }
    }
  }
  assert.ok(refs && refs.length > 0, `no room "${want}" in the retail files`);
  assert.equal(flags & 3, 1, 'an interior without water');
  assert.ok(landing, 'a door leads into it, so the engine has a spot with a floor');
  for (const r of refs) {
    assert.ok(['STAT', 'DOOR'].includes(kinds.get(r) ?? ''), `${r} is a ${kinds.get(r)}: only the hull, furniture and the door may stand there`);
    assert.ok(!scripted.has(r), `${r} has a script`);
  }
});

test('finding 924: every piece the room is read from is in the list, with the archives\' directories', { skip: noData }, async () => {
  const { bsaHead, bsaFiles } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs')).href);
  const archives: [string, string][] = [['/mwdata/Morrowind.bsa', join(DATA, 'Morrowind.bsa')], ['/mwdata/Tribunal.bsa', join(DATA, 'Tribunal.bsa')],
    ['/mwdata/Bloodmoon.bsa', join(DATA, 'Bloodmoon.bsa')], ['/mods/openmw-web-assets.bsa', PACK]];
  const list = startList(), where = new Map<string, { a: number; off: number; size: number }>();
  archives.forEach(([mount, path], a) => {
    const head = bsaHead(path);
    for (let c = 0; c * MB2 < head.length; c++) assert.ok(list.get(mount)?.includes(c), `${mount}: directory piece ${c}`);
    for (const [n, f] of bsaFiles(head)) where.set(n, { a, ...f });
  });
  const bytes = (n: string) => {
    const w = where.get(n)!, b = Buffer.alloc(w.size), fd = openSync(archives[w.a]![1], 'r');
    try { readSync(fd, b, 0, w.size, w.off); } finally { closeSync(fd); }
    return b;
  };
  const models = new Map<string, string>(), refs = new Set<string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const [t, b] of records(join(DATA, f))) {
    let id: string | null = null;
    for (const [k, v] of fields(b)) {
      if (k === 'NAME') { if (id === null) id = str(v).toLowerCase(); else if (t === 'CELL' && id === roomName().toLowerCase()) refs.add(str(v).toLowerCase()); }
      else if (k === 'MODL' && id) models.set(id, 'meshes\\' + str(v).toLowerCase());
    }
  }
  const missing: string[] = [];
  const need = (n: string) => {
    const w = where.get(n);
    if (!w) return;
    for (let c = Math.floor(w.off / MB2); c * MB2 < w.off + w.size; c++) if (!list.get(archives[w.a]![0])?.includes(c)) missing.push(`${n}: ${archives[w.a]![0]} piece ${c}`);
  };
  for (const r of refs) {
    const nif = models.get(r);
    if (!nif || !where.has(nif)) continue;
    need(nif);
    for (const m of bytes(nif).toString('latin1').matchAll(/[\w \\/.-]+\.(?:tga|dds|bmp)/gi)) need('textures\\' + m[0].toLowerCase().replace(/\//g, '\\').split('textures\\').pop()!.replace(/\.\w+$/, '.dds'));
  }
  // ...and of what every start reads whatever the place: the sky, the water, the body, the weather's meshes.
  for (const n of ['textures\\tx_sky_clear.dds', 'textures\\water\\water00.dds', 'meshes\\sky_clouds_01.nif', 'meshes\\ashcloud.nif', 'meshes\\snow.nif',
    'meshes\\xbase_anim.nif', 'meshes\\xbase_anim.kf', 'meshes\\xbase_anim.1st.nif', 'meshes\\xbase_anim.1st.kf', 'meshes\\xbase_anim_female.kf']) { assert.ok(where.has(n), n); need(n); }
  assert.deepEqual(missing.slice(0, 5), [], `${missing.length} pieces the start would read cold`);
  const total = [...list.values()].reduce((n, c) => n + c.length, 0);
  assert.ok(total <= 55, `${total} pieces: the default start read 81, the list must stay well under it`); // 53 since OT3-1683
});

test('finding 924: the three spellings of the room agree, and a data set without it starts as before', { skip }, () => {
  assert.equal(/M\.KEY = '([^']+)'/.exec(read('openmw/files/data/scripts/mp/bootroom.lua'))?.[1], roomName().toLowerCase());
  const w = read(`${CPP}/mwworld/worldimp.cpp`);
  // Translated game files name their cells in their own language: the engine asks before it goes there.
  srcMatch(w, /std::string World::startCellName\([\s\S]{0,900}window\.__omwBootRoom[\s\S]{0,500}findInteriorPosition\(MWMP::kBootRoom, \w+\)\.empty\(\)/);
  srcMatch(w, /if \(!startCell\.empty\(\)\)/);
});

test('finding 924: nothing round the boot room is fetched, and home is named as the load will read it', { skip }, () => {
  const s = read(`${CPP}/mwworld/scene.cpp`);
  srcMatch(s, /void Scene::preloadCells\(float dt\)\s*\{\s*if \(dt <= 1e-06\)\s*return;[\s\S]{0,300}if \(mBootRoom\)\s*return;/);
  srcMatch(s, /void Scene::prefetchArrival\([\s\S]{0,900}postCellFiles\(out, 4\)[\s\S]{0,400}prefetchGridArea\([\s\S]{0,200}, 4\)/);
  srcMatch(s, /const bool now = mode == 1 \|\| mode == 4;/);
  assert.ok((s.match(/mBootRoom = false;/g) ?? []).length >= 2, 'both kinds of cell load end it');
  const l = read(`${CPP}/mwmp/luabindings.cpp`);
  srcMatch(l, /api\["prefetchArrival"\]/);
  srcMatch(l, /api\["arrived"\]/);
});

type Msg = Record<string, any>;
function page(search = '') {
  const sent: Msg[] = [];
  let worker: any = null;
  class FakeWorker { onmessage: any = null; onerror: any = null; onmessageerror: any = null; constructor() { worker = this; } postMessage(m: Msg) { if (m.init) Atomics.add(new Int32Array(m.ctrl), 7, 1); else sent.push(m); } }
  const node = () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} });
  const location = { href: 'https://play.example/', origin: 'https://play.example', search };
  const window: Record<string, any> = { location };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: {}, Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }), SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Float64Array,
    Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise, performance, setTimeout, clearTimeout, console, FS: { createFile: node, ErrnoError: class {} },
  });
  vm.runInContext(read('play/streamfs.js'), ctx);
  window.StreamFS.init();
  const html = read('play/index.html');
  const hook = (name: string) => { const at = html.indexOf(`   ${name}: function(`); assert.ok(at > 0, `${name} is not in the page`); return html.slice(at, html.indexOf('\n   },', at) + 5); };
  const M = vm.runInContext(`(function(){ var StreamFS = window.StreamFS; return {${hook('__omwPrefetch')},${hook('__omwArrived')}}; })()`, ctx);
  return { SF: window.StreamFS, sent, M, reply: (d: Msg) => worker.onmessage({ data: d }), mount: (p: string) => window.StreamFS.mount('/mwdata/' + p, 'mwdata/' + p, MB2) };
}

test('finding 924: the page says when home is here: at the worker\'s last answer, textures and all', { skip }, () => {
  const p = page();
  p.mount('meshes/x/hut.nif'); p.mount('meshes/x/tree.nif');
  assert.equal(p.M.__omwArrived(), 1, 'nothing asked for: nothing to wait for');
  p.M.__omwPrefetch('meshes/x/hut.nif\nmeshes/x/tree.nif', 4);
  const m = p.sent.find((x) => x.prefetch);
  assert.ok(m && m.urgent, 'home is fetched at once, four at a time, not behind the background queue');
  assert.equal(p.M.__omwArrived(), 0, 'on its way');
  p.M.__omwPrefetch('meshes/x/hut.nif', 1); // the load's own naming, or a room's, is not the answer
  p.reply({ prefetched: p.sent.filter((x) => x.prefetch).at(-1)!.id, fetched: 0, tex: [], named: [], lost: [] });
  assert.equal(p.M.__omwArrived(), 0, 'another request\'s answer');
  p.reply({ prefetched: m.id, fetched: 2, tex: [], named: [], lost: [] });
  assert.equal(p.M.__omwArrived(), 1, 'here');
  p.M.__omwPrefetch('meshes/x/hut.nif', 4);
  p.reply({ store: 'cache' }); p.reply({ cacheSlow: 1 });
  assert.equal(p.M.__omwArrived(), 1, 'a browser that can keep nothing: the wait would only fetch it twice');
  p.reply({ store: 'file' });
  assert.equal(p.M.__omwArrived(), 0, 'the file store keeps it');
  p.reply({ prefetched: p.sent.filter((x) => x.prefetch).at(-1)!.id, fetched: 1, tex: [], named: [], lost: [] });
  p.M.__omwPrefetch('meshes/x/hut.nif', 4);
  assert.equal(p.M.__omwArrived(), 0);
  p.reply({ full: 1 });
  assert.equal(p.M.__omwArrived(), 1, 'nor does a store that takes no more (finding 1088)');
  p.M.__omwPrefetch('meshes/x/unknown.nif', 4);
  assert.equal(p.M.__omwArrived(), 1, 'files this page does not stream are not waited for');
});

test('finding 924: only a returning online start waits in the room; ?start, a new character and ?bootroom=0 do not', { skip }, () => {
  const html = read('play/index.html');
  const at = html.indexOf("   arguments: (function(a){ window.__omwSkipMenu");
  const src = html.slice(at + '   arguments: '.length, html.indexOf('\n   })()),', at) + '\n   })())'.length);
  const start = (search: string, hash: string) => {
    const window: Record<string, any> = {}, store = { removeItem() {} };
    const bootParam = (k: string) => new URLSearchParams((search + '&' + hash).replace(/^[?#]/, '').replace(/[?#]/g, '&')).get(k);
    const args = vm.runInNewContext(src, { window, location: { search, hash }, bootParam, sessionStorage: store, localStorage: store, decodeURIComponent });
    return [JSON.stringify(args), !!window.__omwBootRoom];
  };
  assert.deepEqual(start('', '#mp=w'), ['["--skip-menu"]', true]);
  assert.deepEqual(start('', '#mp=w&mpnew=1'), ['["--skip-menu","--new-game"]', false]);
  assert.deepEqual(start('?start=Seyda+Neen', '#mp=w'), ['["--skip-menu","--start","Seyda Neen"]', false]);
  assert.deepEqual(start('?bootroom=0', '#mp=w'), ['["--skip-menu"]', false]);
  assert.deepEqual(start('', ''), ['[]', false]);
});

test('finding 924: the loading screen stays while home is on its way, whatever the other clocks say', { skip }, () => {
  const html = read('play/index.html');
  const a = html.indexOf('  function awaitRestore(){'), fn = html.slice(a, html.indexOf('\n  };', a) + 5).replace('function awaitRestore()', 'awaitRestore = function()');
  let now = 1_000_000;
  const state: Record<string, unknown> = { state: 'Joined', restorePos: JSON.stringify({ x: 0, y: 0, z: 0 }), pose: JSON.stringify({ x: 9000, y: 0, z: 0 }), homeWait: '1' };
  const ctx: Record<string, any> = { window: { omw: { state } }, isMp: true, restoreDeadline: 0, joinedAt: 0, Date: { now: () => now }, String, JSON, Math, awaitRestore: null };
  vm.runInNewContext(fn, ctx);
  assert.equal(ctx.awaitRestore(), true);
  now += 40_000; // a slow connect, then the wait
  assert.equal(ctx.awaitRestore(), true, 'the 20 s limit ended the loading screen in the boot room');
  state.homeWait = '0';
  assert.equal(ctx.awaitRestore(), true, 'the move itself has its time');
  now += 21_000;
  assert.equal(ctx.awaitRestore(), false, 'and never for ever');
  const h = html.indexOf('  function holdUntilSimulated('), hold = html.slice(h, html.indexOf('\n  }\n', h) + 4);
  srcMatch(hold, /if \(st\.homeWait === '1'\) \{ readyAt = 0; [^\n]*setTimeout\(poll, 250\); return; \}/);
});
