// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1210 (OT3-2304): THE GAME A PLAYER LEFT STAYED IN MEMORY BESIDE THE NEXT ONE. Exit put the character
// screen after the game in the tab's history, so the browser kept the whole game page (its cache of data files,
// the engine's memory, the graphics) for a press of Back; live, 13 of 30 quick rejoins began with the old
// page's 400 MB of data files still held, and so did one after six minutes on the character screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PLAY = join(process.cwd(), '..', 'play');
const opts = { skip: existsSync(join(PLAY, 'index.html')) ? false : 'play/ is not in this build context' };
const cut = (from: string, to: string) => {
  const src = readFileSync(join(PLAY, 'index.html'), 'utf8'), a = src.indexOf(from), b = src.indexOf(to, a);
  assert.ok(a > 0 && b > a, `index.html has no ${from}`);
  return src.slice(a, b);
};

/** The page's own ways out, over a tab that writes down how it was left. */
function tab(online: boolean) {
  const left: string[] = [], on: Record<string, ((e: any) => void)[]> = {};
  const location = { reload: () => left.push('reload'), replace: (u: string) => left.push('instead of the game: ' + u),
    set href(u: string) { left.push('after the game: ' + u); } };
  const window: Record<string, any> = { __omwMPEnabled: online, omw: { state: {}, send: async () => { window.omw.state.leaving = 'sent'; } }, Module: {},
    addEventListener: (t: string, f: (e: any) => void) => (on[t] ??= []).push(f), __omwSyncIdle: async () => true };
  const store = { removeItem() {} };
  const code = (readFileSync(join(PLAY, 'index.html'), 'utf8').includes('/*LEFTPAGE*/') ? cut('/*LEFTPAGE*/', '/*END LEFTPAGE*/') : '')
    + cut('window.__omwOnQuit = function(){', '/*WAKELOCK*/') + cut('window.__omwExitToLauncher = function(dest){', '// Lua cannot navigate');
  new Function('window', 'location', 'Module', 'sessionStorage', 'localStorage', 'append', 'fatalOverlay', 'setTimeout', code)(
    window, location, window.Module, store, store, () => {}, () => {}, (f: () => void) => setImmediate(f));
  return { window, left, hide: (persisted: boolean) => (on.pagehide ?? []).forEach((f) => f({ persisted })) };
}
const settled = () => new Promise((r) => setTimeout(r, 30));

test('1210: Exit takes the game out of the tab\'s history, so the browser has no page to keep', opts, async () => {
  const mp = tab(true);
  mp.window.__omwExitToLauncher();
  await settled();
  assert.deepEqual(mp.left, ['instead of the game: /join#characters']);
  const sp = tab(false);
  sp.window.__omwOnQuit();
  await settled();
  assert.deepEqual(sp.left, ['instead of the game: /']);
});

test('1210: a page that goes away hands back its data files at once, kept by the browser or not', opts, () => {
  for (const persisted of [false, true]) {
    const t = tab(true);
    let released = 0;
    t.window.StreamFS = { release: () => { released++; } };
    t.hide(persisted);
    assert.equal(released, 1, `persisted=${persisted}`);
  }
});

test('1210: release() empties the memory of every piece, and a page brought back reads them again', opts, () => {
  const CHUNK = 2 * 1024 * 1024;
  let ctrl: Int32Array, data: Uint8Array, node: any;
  const left: boolean[] = [], shown: ((e: any) => void)[] = [];
  class FakeWorker {
    onmessage: any = null; onerror: any = null; onmessageerror: any = null;
    postMessage(m: any) {
      if (m.left !== undefined) left.push(m.left);
      if (m.init) Atomics.add(new Int32Array(m.ctrl), 7, 1); // up (finding 1343)
      if (m.init) { ctrl = new Int32Array(m.ctrl); data = new Uint8Array(m.data); }
      else if (m.own) { new Uint8Array(m.own, 32).fill(7); Atomics.store(new Int32Array(m.own, 0, 8), 0, 1); } // a piece in bites, whole already (OT3-2209)
      else if (m.gen) { data.fill(7); ctrl[1] = CHUNK; Atomics.store(ctrl, 0, m.gen); }
    }
  }
  const made: Uint8Array[] = [];
  class Bytes extends Uint8Array { constructor(...a: any[]) { super(...(a as [any])); if (typeof a[0] === 'number') made.push(this); } }
  const location = { href: 'https://play.example/', origin: 'https://play.example', search: '' };
  const window: Record<string, any> = { location, __omwLruDefault: 48 };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: {}, caches: {}, Worker: FakeWorker, Blob: class {},
    addEventListener: (t: string, f: any) => { if (t === 'pageshow') shown.push(f); },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }), SharedArrayBuffer, Atomics, Int32Array, Uint8Array: Bytes,
    Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise, performance, setTimeout, clearTimeout, console,
    FS: { createFile: () => (node = { node_ops: {}, stream_ops: {} }), ErrnoError: class {} },
  });
  vm.runInContext(readFileSync(join(PLAY, 'streamfs.js'), 'utf8'), ctx);
  const SF = window.StreamFS;
  SF.init();
  SF.mount('/mwdata/a.esm', 'mwdata/a.esm', 3 * CHUNK);
  const read = (i: number) => { const b = new Uint8Array(16); node.stream_ops.read({ node, position: 0 }, b, 0, 16, i * CHUNK); return b[0]; };
  made.length = 0;
  for (let i = 0; i < 3; i++) read(i);
  assert.equal(SF.stats().cached, 3);
  const held = made.filter((b) => b.length === CHUNK);
  assert.ok(held.length >= 3);
  SF.release();
  assert.deepEqual(left, [true], 'the worker is told to let go of the files (finding 1345)');
  assert.equal(SF.stats().cached, 0);
  assert.deepEqual(held.map((b) => b.length), held.map(() => 0), 'the bytes are gone now, not when the browser next tidies up');
  for (const f of shown.splice(0)) f({ persisted: true });
  assert.deepEqual(left, [true, false], 'and may open them again when the page is brought back');
  const before = SF.stats().misses;
  assert.equal(read(1), 7, 'brought back from the browser\'s own cache, the page reads the piece again');
  assert.equal(SF.stats().misses, before + 1);
});
