// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1348 (OT3-2890): "NEW GAME" FROM THE TITLE MENU read the prison ship one piece of 2 MB at a time with the page
// frozen: only an online character's first start had those pieces in the boot's download.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const skip = existsSync(join(ROOT, 'play', 'index.html')) ? false : 'play/ is not in this build context';
const read = (p: string) => readFileSync(join(ROOT, 'play', p), 'utf8');
const MB2 = 2 * 1024 * 1024;
type Msg = Record<string, any>;

function streamfs(opts: { saveData?: boolean } = {}) {
  const sent: Msg[] = [];
  let worker: any = null;
  class FakeWorker { onmessage: any = null; constructor() { worker = this; } postMessage(m: Msg) { if (m.init) Atomics.add(new Int32Array(m.ctrl), 7, 1); else sent.push(m); } }
  const node = () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} }), location = { href: 'https://play.example/', origin: 'https://play.example', search: '' }, window: Msg = { location };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: { connection: { saveData: !!opts.saveData } }, Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }), SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Float64Array,
    Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise, performance, setTimeout, clearTimeout, console, FS: { createFile: node, ErrnoError: class {} },
  });
  vm.runInContext(read('streamfs.js'), ctx);
  const SF = window.StreamFS;
  SF.init();
  const mount = (p: string, pieces = 1) => SF.mount('/mwdata/' + p, 'mwdata/' + p, pieces * MB2);
  const asked = () => sent.filter((m) => m.prefetch);
  const answer = (m: Msg) => worker.onmessage({ data: { prefetched: m.id, fetched: 1, tex: [], named: [], lost: [] } });
  return { SF, mount, asked, answer };
}

test('finding 1348: with no save the pieces go out at once, in one request, and are not asked for twice', { skip }, () => {
  const p = streamfs();
  p.mount('Morrowind.bsa', 5); p.mount('Video/mw_intro.bik', 2);
  const items = [{ path: '/mwdata/Morrowind.bsa', offs: [0, 2 * MB2, 9 * MB2] }, { path: '/mwdata/Video/mw_intro.bik' }, { path: '/mwdata/not-here.bsa', offs: [0] }];
  assert.equal(p.SF.fetchAhead(items, true), 4, 'a piece past the end of the file and a file that is not there are left out');
  assert.equal(p.asked().length, 1);
  assert.equal(p.asked()[0]!.urgent, 1);
  assert.equal(JSON.stringify(p.asked()[0]!.files.map((f: Msg) => f.offs.map((o: number) => o / MB2))), '[[0,2],[0,1]]');
  assert.equal(p.SF.fetchAhead(items, true), 0);
  assert.equal(p.asked().length, 1);
});

test('finding 1348: with a save they come one at a time, after everything else that waits', { skip }, () => {
  const p = streamfs();
  p.mount('Morrowind.bsa', 5); p.mount('Sound/rain.wav'); p.mount('Sound/thunder.wav'); p.mount('meshes/sword.nif');
  assert.equal(p.SF.prefetchPaths(['Sound/rain.wav'], false), 1);
  assert.equal(p.SF.fetchAhead([{ path: '/mwdata/Morrowind.bsa', offs: [0, MB2] }], false), 2);
  p.SF.prefetchPaths(['Sound/thunder.wav'], false);
  p.SF.prefetchIdle(['meshes/sword.nif']);
  const order: string[] = [];
  for (let i = 0; i < 5; i++) { const m = p.asked()[i]!; assert.ok(m && !m.urgent && m.files.length === 1 && m.files[0].offs.length === 1); order.push(`${m.files[0].url.split('/').pop()}:${m.files[0].offs[0] / MB2}`); assert.equal(p.asked().length, i + 1, 'one at a time'); p.answer(m); }
  assert.deepEqual(order, ['rain.wav:0', 'thunder.wav:0', 'sword.nif:0', 'Morrowind.bsa:0', 'Morrowind.bsa:1']);
});

test('finding 1348: nothing is fetched ahead on a connection that saves data', { skip }, () => {
  const p = streamfs({ saveData: true });
  p.mount('Morrowind.bsa', 5);
  assert.equal(p.SF.fetchAhead([{ path: '/mwdata/Morrowind.bsa', offs: [0] }], true), 0);
  assert.equal(p.asked().length, 0);
});

test('finding 1348: only a start to the title menu does it, once the saves are read, and a save decides how', { skip }, async () => {
  const html = read('index.html'), from = html.indexOf('                   if (window.__omwTitleMenu) window.__omwSavesRead'), end = "'err'); });", block = html.slice(from, html.indexOf(end, from) + end.length);
  assert.ok(from > 0);
  const run = async (flags: Msg, tree: Record<string, string[]>, ok = true) => {
    const calls: any[] = [], said: string[] = [], there: Record<string, string[]> = {};
    let menus = 0, saves!: (v: boolean) => void;
    const FS = { analyzePath: (p: string) => ({ exists: p in there }), readdir: (p: string) => ['.', '..', ...there[p]!], stat: (p: string) => ({ mode: p in there ? 1 : 0 }), isDir: (m: number) => m === 1 };
    const StreamFS = { mounted: (re: RegExp) => ['/mwdata/Sound/Vo/Misc/CharGen Class2.mp3', '/mwdata/Video/mw_intro.bik', '/mwdata/Video/mw_logo.bik'].filter((p) => re.test(p)), fetchAhead: (items: any[], now: boolean) => calls.push([items.map((i) => i.path), now]) };
    const window = { OmwSpSaves: { spPaths: () => ({ root: '/user' }) }, __omwSavesRead: new Promise<boolean>((r) => { saves = r; }), ...flags };
    vm.runInNewContext(block, { window, FS, StreamFS, NEW_GAME_SET: [{ path: 'ship' }], append: (l: string) => said.push(l), newGameMenus: () => { menus++; } });
    await new Promise((r) => setImmediate(r));
    assert.equal(calls.length, 0, 'nothing is decided before the saves are read');
    Object.assign(there, tree); // the browser hands them over only now
    saves(ok);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(said, []);
    return JSON.parse(JSON.stringify([calls, menus]));
  };
  const all = ['ship', '/mwdata/Sound/Vo/Misc/CharGen Class2.mp3', '/mwdata/Video/mw_intro.bik'], T = { __omwTitleMenu: true };
  assert.deepEqual(await run(T, {}), [[[all, true]], 1], 'a first visit');
  assert.deepEqual(await run(T, { '/user/saves': ['Nerevar'], '/user/saves/Nerevar': [] }), [[[all, true]], 1], 'a folder without a save');
  assert.deepEqual(await run(T, { '/user/saves': ['Nerevar'], '/user/saves/Nerevar': ['Quick.omwsave'] }), [[[all, false]], 0]);
  assert.deepEqual(await run(T, {}, false), [[[all, false]], 0], 'saves that could not be read are not "no saves"');
  assert.deepEqual(await run({ ...T, __noMovies: true }, {}), [[[all.slice(0, 2), true]], 1]);
  assert.deepEqual(await run({ __omwNewGame: true }, {}), [[], 0], 'an online character has them in the boot\'s download');
  const load = /__loadUserStore\(__userRoot, function\(stored\)\{\s*(.*)/.exec(html);
  assert.equal(load?.[1], '__savesRead(!stored.failed && !stored.unread.length);', 'the store says so as soon as it is in');
});
