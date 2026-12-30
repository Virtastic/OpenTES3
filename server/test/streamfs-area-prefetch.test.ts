// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-762: the loading screen leaving the Imperial Prison Ship for Seyda Neen (every new player's
// first exterior, streamed from /mwdata) waited on reads nothing had named in time. The engine now
// names the whole area of a nearby door's exterior landing while the player is still inside (mode
// 2, background), and names the area a grid load reads before its synchronous terrain load (mode
// 1, urgent). This runs the PAGE side of play/streamfs.js (window.StreamFS.prefetchPaths, a fake
// Worker records what it is sent) and index.html's Module.__omwPrefetch:
//   - an urgent call names a chunk once, however many of its files share it;
//   - an urgent call's texture pass is urgent too (it went to the background queue, which stands
//     aside for every read the game makes, i.e. for the whole loading screen);
//   - an 'area' call is background (queued), and counted in stats().pfArea;
//   - __omwPrefetch: mode 1 is urgent, mode 2 is an area call, dropped under ?pfarea=0.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
const HTML = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(SFS) && existsSync(HTML) ? false : 'play/ is not in this build context';
const CHUNK = 2048 * 1024;

type Msg = Record<string, any>;

function page(search = '', started = true) {
  const sent: Msg[] = [];
  let worker: { onmessage: ((e: { data: Msg }) => void) | null } | null = null;
  class FakeWorker {
    onmessage: ((e: { data: Msg }) => void) | null = null;
    onerror: unknown = null;
    onmessageerror: unknown = null;
    constructor() { worker = this; }
    postMessage(m: Msg) { if (m.init) Atomics.add(new Int32Array(m.ctrl), 7, 1); else sent.push(m); }
  }
  const node = () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} });
  const location = { href: 'https://play.example/', origin: 'https://play.example', search };
  const window: Record<string, any> = { location };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: {},
    Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }),
    SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise,
    performance, setTimeout, clearTimeout, console, Float64Array,
    FS: { createFile: node, ErrnoError: class {} },
  });
  vm.runInContext(readFileSync(SFS, 'utf8'), ctx);
  const SF = window.StreamFS;
  if (started) SF.init();
  // Loose files resolve without reading an archive directory (resolveVfs: a loose file first).
  const mount = (p: string, size: number) => SF.mount('/mwdata/' + p, 'mwdata/' + p, size);
  const reply = (d: Msg) => worker!.onmessage!({ data: d });
  return { SF, sent, mount, reply, window, ctx };
}

test('OT3-762: an urgent prefetch names a chunk once, however many of its paths share it', { skip }, () => {
  const p = page();
  p.mount('meshes/x/ex_dock.nif', 3 * CHUNK);
  // The same file named twice in one call (as two archive entries in one chunk are).
  assert.equal(p.SF.prefetchPaths(['meshes/x/ex_dock.nif', 'meshes/x/ex_dock.nif'], undefined, true), 3);
  assert.equal(p.sent.length, 1);
  const m = p.sent[0]!;
  assert.equal(m.urgent, 1);
  assert.deepEqual([...m.files[0].offs], [0, CHUNK, 2 * CHUNK], 'each chunk once');
});

// Finding 666: the worker fetches the textures itself (streamfs-texture-urgent.test.ts runs it); the page,
// blocked in the load, has told it beforehand where they are.
test('OT3-762: the textures of an urgent prefetch are urgent too: the worker knows where they are before the request', { skip }, () => {
  const p = page();
  p.mount('meshes/x/ex_dock.nif', 1000);
  p.mount('textures/tx_dock.dds', 5000);
  p.SF.prefetchPaths(['meshes/x/ex_dock.nif'], undefined, true);
  p.SF.prefetchPaths(['meshes/x/ex_dock.nif'], undefined, true);
  assert.equal(p.sent.length, 3, 'told once');
  assert.equal(p.sent[0]!.texDir.names, 'textures/tx_dock.dds');
  assert.equal(p.sent[0]!.texDir.srcs[0].url, 'https://play.example/mwdata/textures/tx_dock.dds');
  assert.equal(p.sent[1]!.urgent, 1);
  assert.equal(p.sent[1]!.meshes.length, 1, 'the model is scanned for the textures it names');
});

test('OT3-762: an area prefetch is background (queued, one at a time) and counted in stats().pfArea', { skip }, () => {
  const p = page();
  p.mount('meshes/x/a.nif', 2 * CHUNK + 10);
  p.mount('meshes/x/b.nif', 100);
  p.mount('meshes/x/c.nif', 100); // every file is mounted at boot, before any prefetch
  assert.equal(p.SF.prefetchPaths(['meshes/x/a.nif', 'meshes/x/b.nif'], undefined, false, 'area'), 4);
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0]!.urgent, undefined, 'background: stands aside while the game reads');
  assert.equal(p.SF.stats().pfArea, 4);
  // A second background request waits for the first (one in flight).
  p.SF.prefetchPaths(['meshes/x/c.nif'], undefined, false);
  assert.equal(p.sent.length, 1, 'queued behind the area prefetch');
  p.reply({ prefetched: p.sent[0]!.id, fetched: 4, chunks: 4, tex: [] });
  assert.equal(p.sent.length, 2, 'sent once the area prefetch finished');
  // The same chunks named again in the background are not fetched twice; urgently they are named again (joined).
  assert.equal(p.SF.prefetchPaths(['meshes/x/a.nif'], false, false, 'area'), 0);
  assert.equal(p.SF.prefetchPaths(['meshes/x/a.nif'], false, true), 3);
});

test('OT3-1679: a cell to be read ahead is here when its own files and textures are, though a door\'s area named them first and still waits', { skip }, () => {
  const p = page();
  for (const f of ['far', 'a', 'b']) p.mount(`meshes/x/${f}.nif`, 100);
  p.mount('textures/t.dds', 100);
  const asked = () => p.sent.filter((x) => x.prefetch), names = () => [...asked().at(-1)!.files.filter((f: Msg) => f.offs.length).map((f: Msg) => f.url.split('/').pop())]; // (the page's own arrays are of another realm)
  const done = (d: Msg = {}) => p.reply({ prefetched: asked().at(-1)!.id, fetched: 1, chunks: 1, tex: [], ...d });
  p.SF.prefetchPaths(['meshes/x/far.nif'], undefined, false, 'area'); // under way
  p.SF.prefetchPaths(['meshes/x/a.nif', 'meshes/x/b.nif', 'textures/t.dds'], undefined, false, 'area'); // waits: another door's
  const id = p.SF.readAhead(['meshes/x/a.nif']);
  assert.ok(id > 0);
  assert.equal(p.SF.aheadHere(id), false, 'named by the area, not here');
  done();
  assert.deepEqual(names(), ['a.nif'], 'before the area that waits');
  assert.equal(p.SF.aheadHere(id), false);
  done({ tex: ['t.dds'] });
  assert.deepEqual(names(), ['t.dds'], 'its textures too, named or not');
  assert.equal(p.SF.aheadHere(id), false);
  done();
  assert.equal(p.SF.aheadHere(id), true);
  assert.deepEqual(names(), ['a.nif', 'b.nif', 't.dds'], 'the area goes on');
  const lost = p.SF.readAhead(['meshes/x/b.nif']);
  done(); // the area
  done({ lost: [asked().at(-1)!.files[0].key + ':0'] });
  assert.equal(p.SF.aheadHere(lost), false, 'a piece did not come: left to the border');
  assert.equal(p.SF.aheadHere(p.SF.readAhead(['meshes/x/own.nif'])), true, 'not from the server: the player\'s own files');
  p.reply({ full: 1 });
  assert.equal(p.SF.readAhead(['meshes/x/a.nif']), 0, 'a browser that keeps nothing');
  assert.equal(p.SF.aheadHere(id), false);
});

test('OT3-1679: without a worker nothing is read ahead: every file would be waited for', { skip }, () => {
  const p = page('', false);
  p.mount('meshes/x/a.nif', 100);
  assert.equal(p.SF.readAhead(['meshes/x/a.nif']), 0);
});

/** index.html's Module.__omwPrefetch, run against a recording StreamFS. */
function omwPrefetch(search: string) {
  const html = readFileSync(HTML, 'utf8');
  const m = /__omwPrefetch: (function\(text, mode, who\)\{[\s\S]*?\n   \}),\n/.exec(html);
  assert.ok(m, 'index.html: __omwPrefetch(text, mode, who) not found');
  const calls: unknown[][] = [];
  const window = { StreamFS: { prefetchPaths: (...a: unknown[]) => { calls.push(a); return 1; } } };
  const fn = vm.runInNewContext(`(${m[1]!})`, { window, StreamFS: window.StreamFS, location: { search }, String, performance });
  return { fn: fn as (text: string, mode: number) => void, calls };
}

test('OT3-762: __omwPrefetch: mode 1 is urgent, mode 2 an area prefetch, mode 0 background; ?pfarea=0 drops mode 2 only', { skip }, () => {
  const a = omwPrefetch('?x=1');
  a.fn('meshes/a.nif\nmeshes/b.nif\n', 0);
  a.fn('meshes/c.nif\n', 1);
  a.fn('meshes/d.nif\n', 2);
  assert.deepEqual(JSON.parse(JSON.stringify(a.calls)), [
    [['meshes/a.nif', 'meshes/b.nif'], null, false, null],
    [['meshes/c.nif'], null, true, null],
    [['meshes/d.nif'], null, false, 'area'],
  ]);
  const b = omwPrefetch('?pfarea=0');
  b.fn('meshes/c.nif\n', 1);
  b.fn('meshes/d.nif\n', 2);
  assert.equal(b.calls.length, 1, 'the area prefetch is dropped');
  assert.equal(b.calls[0]![2], true);
});

const SCENE = join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'mwworld', 'scene.cpp');
test('OT3-762: the engine names a grid load\'s area before its synchronous terrain load, and a door\'s exterior landing as an area', { skip: existsSync(SCENE) ? false : 'openmw/ is not in this build context' }, () => {
  const src = readFileSync(SCENE, 'utf8');
  const body = (name: string) => {
    const at = src.indexOf(`void Scene::${name}(`);
    assert.ok(at >= 0, `Scene::${name} not found`);
    return src.slice(at, src.indexOf('\n    void Scene::', at + 1));
  };
  const grid = body('changeCellGrid');
  const named = grid.indexOf('prefetchGridArea(pos, playerCellIndex, halfGridSize, 1)');
  assert.ok(named >= 0, 'changeCellGrid names its area, urgent');
  assert.ok(named < grid.indexOf('preloadTerrain(pos'), 'before preloadTerrain reads it (sync)');
  assert.ok(named < grid.indexOf('loadCell(cell, loadingListener'), 'before the cells are loaded');
  const near = body('prefetchNearbyFiles');
  srcMatch(near, /isExterior\(\)\)\s*\{[\s\S]*?prefetchGridArea\([\s\S]*?getDoorDest\(\)[\s\S]*?, 2\);/, 'a door out to an exterior names its landing\'s area (mode 2)');
});

// Finding 668, second part: the queue on a line that is slow or drops.
test('finding 668: a piece that never arrived is named again by the next prefetch', { skip }, () => {
  const p = page();
  p.mount('meshes/x/a.nif', 2 * CHUNK);
  assert.equal(p.SF.prefetchPaths(['meshes/x/a.nif'], undefined, false), 2);
  assert.equal(p.SF.prefetchPaths(['meshes/x/a.nif'], false, false), 0, 'under way: not named twice');
  const key = p.sent[0]!.files[0].key;
  p.reply({ prefetched: p.sent[0]!.id, fetched: 1, chunks: 2, tex: [], lost: [`${key}:${CHUNK}`] });
  assert.equal(p.SF.prefetchPaths(['meshes/x/a.nif'], false, false), 1, 'the lost piece, and only that');
});

test('finding 668: the cells around the player go before the area behind a door', { skip }, () => {
  const p = page();
  for (const n of ['a', 'b', 'c', 'near', 'near2']) p.mount(`meshes/x/${n}.nif`, 100);
  for (const n of ['a', 'b', 'c']) p.SF.prefetchPaths([`meshes/x/${n}.nif`], false, false, 'area');
  for (const n of ['near', 'near2']) p.SF.prefetchPaths([`meshes/x/${n}.nif`], false, false);
  const order = [];
  for (let i = 0; i < 5; i++) {
    const m = p.sent[i]!;
    order.push(/(\w+)\.nif/.exec(m.files[0].url)![1]);
    p.reply({ prefetched: m.id, fetched: 1, chunks: 1, tex: [] });
  }
  assert.deepEqual(order, ['a', 'near', 'near2', 'b', 'c']);
});

test('OT3-1697: where a trip may take the player goes before the area behind a door, after the cells around them', { skip }, () => {
  const p = page();
  for (const n of ['a', 'b', 'c', 'near', 'trip', 'trip2']) p.mount(`meshes/x/${n}.nif`, 100);
  for (const n of ['a', 'b', 'c']) p.SF.prefetchPaths([`meshes/x/${n}.nif`], false, false, 'area');
  for (const n of ['trip', 'trip2']) p.SF.prefetchPaths([`meshes/x/${n}.nif`], false, false, 'trip');
  p.SF.prefetchPaths(['meshes/x/near.nif'], false, false);
  const order = [];
  for (let i = 0; i < 6; i++) {
    const m = p.sent[i]!;
    order.push(/(\w+)\.nif/.exec(m.files[0].url)![1]);
    p.reply({ prefetched: m.id, fetched: 1, chunks: 1, tex: [] });
  }
  assert.deepEqual(order, ['a', 'near', 'trip', 'trip2', 'b', 'c']);
});
