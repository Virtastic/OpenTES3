// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 928, 929, 931 and 932: WHAT NO CELL'S LIST NAMES IS FETCHED IN IDLE TIME: the player's own gear, spell
// effects, summoned creatures, the werewolf. Here the page's half: it is the last in line, one file at a time,
// and whatever the scene asks for meanwhile goes first, also when it is a piece the idle list holds already.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const skip = existsSync(join(ROOT, 'play', 'index.html')) ? false : 'play/ is not in this build context';
type Msg = Record<string, any>;

function page(search = '', connection: Record<string, unknown> = {}) {
  const sent: Msg[] = [];
  let worker: any = null;
  class FakeWorker { onmessage: any = null; onerror: any = null; onmessageerror: any = null; constructor() { worker = this; } postMessage(m: Msg) { if (m.init) Atomics.add(new Int32Array(m.ctrl), 7, 1); if (m.prefetch) sent.push(m); } }
  const location = { href: 'https://play.example/', origin: 'https://play.example', search };
  const window: Record<string, any> = { location };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: { connection }, Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }), SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Float64Array,
    Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise, performance, setTimeout, clearTimeout, console,
    FS: { createFile: () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} }), ErrnoError: class {} },
  });
  vm.runInContext(read('play/streamfs.js'), ctx);
  const SF = window.StreamFS;
  SF.init();
  for (const f of ['bolt', 'hit', 'helm', 'robe', 'house', 'wolf']) SF.mount(`/mwdata/meshes/${f}.nif`, `mwdata/meshes/${f}.nif`, 9000);
  SF.mount('/mwdata/textures/tx_bolt.dds', 'mwdata/textures/tx_bolt.dds', 9000);
  const html = read('play/index.html');
  const at = html.indexOf('   __omwPrefetch: function(');
  const M = vm.runInContext(`(function(){ var StreamFS = window.StreamFS; return {${html.slice(at, html.indexOf('\n   },', at) + 5)}}; })()`, ctx);
  const names = (m: Msg) => m.files.filter((f: Msg) => f.offs.length).map((f: Msg) => String(f.key).split('/').pop()!.split('.')[0]).join('+');
  return {
    SF, M, sent, order: () => sent.map(names).join(' '),
    say: (data: Msg) => worker.onmessage({ data }),
    done: (m: Msg, tex: string[] = [], lost: string[] = []) => worker.onmessage({ data: { prefetched: m.id, fetched: 1, tex, named: [], lost } }),
  };
}
const list = (...f: string[]) => f.map((x) => `meshes/${x}.nif`).join('\n');

test('idle files come one at a time, and the scene goes first', { skip }, () => {
  const p = page();
  p.M.__omwPrefetch(list('bolt', 'hit', 'helm'), 6);
  assert.equal(p.order(), 'bolt', 'one file, not the whole list');
  assert.equal(p.sent[0]!.urgent, undefined, 'stands aside while the game reads');
  p.M.__omwPrefetch(list('house'), 0); // the next cell
  p.done(p.sent[0]!);
  assert.equal(p.order(), 'bolt house');
  p.done(p.sent[1]!);
  assert.equal(p.order(), 'bolt house hit');
});

test('nothing idle starts while a load or a body is waited for', { skip }, () => {
  const p = page();
  p.M.__omwPrefetch(list('house'), 1);
  p.M.__omwPrefetch(list('robe'), 5, '7');
  p.M.__omwPrefetch(list('bolt'), 6);
  assert.equal(p.order(), 'house robe');
  p.done(p.sent[0]!);
  assert.equal(p.order(), 'house robe', 'the robe is still on its way');
  p.done(p.sent[1]!);
  assert.equal(p.order(), 'house robe bolt');
});

test('a piece that only waits in the idle list is fetched at once when the scene names it', { skip }, () => {
  const p = page();
  p.M.__omwPrefetch(list('bolt', 'hit', 'house'), 6);
  p.M.__omwPrefetch(list('house'), 0);
  p.done(p.sent[0]!);
  assert.equal(p.order(), 'bolt house');
  p.done(p.sent[1]!);
  p.done(p.sent[2]!); // hit
  // Named again by the list: only its textures are looked for, nothing is fetched twice.
  assert.equal(p.sent.slice(3).every((m) => m.files.every((f: Msg) => !f.offs.length)), true);
});

test('what lies in an open window goes before the rest of the idle list, and a model\'s textures come right after it', { skip }, () => {
  const p = page();
  p.M.__omwPrefetch(list('hit', 'bolt', 'wolf', 'helm'), 6);
  p.M.__omwPrefetch(list('robe', 'helm'), 7);
  p.done(p.sent[0]!);
  p.done(p.sent[1]!, ['tx_bolt.tga']);
  assert.equal(p.order(), 'hit robe tx_bolt');
  p.done(p.sent[2]!);
  p.done(p.sent[3]!);
  assert.equal(p.order(), 'hit robe tx_bolt helm bolt');
});

test('a file the line lost is tried again, last and not for ever', { skip }, () => {
  const p = page();
  p.M.__omwPrefetch(list('bolt', 'hit'), 6);
  const lost = (m: Msg) => p.done(m, [], m.files.flatMap((f: Msg) => f.offs.map((o: number) => f.key + ':' + o)));
  lost(p.sent[0]!);
  p.done(p.sent[1]!);
  for (let i = 2; i < p.sent.length && i < 20; i++) lost(p.sent[i]!);
  assert.equal(p.order(), 'bolt hit bolt bolt');
});

test('?idleahead=0 and Save-Data turn it off; the count is kept', { skip }, () => {
  for (const p of [page('?idleahead=0'), page('', { saveData: true })]) {
    p.M.__omwPrefetch(list('bolt'), 6);
    p.M.__omwPrefetch(list('robe'), 7);
    assert.equal(p.sent.length, 0);
  }
  const p = page();
  p.M.__omwPrefetch(list('bolt'), 6);
  p.done(p.sent[0]!);
  assert.equal(p.SF.stats().idleFetched, 1);
});

test('a browser that has no room left to keep files fetches nothing in idle time', { skip }, () => {
  const p = page();
  p.M.__omwPrefetch(list('bolt', 'hit'), 6);
  p.say({ full: 1 }); // the worker, finding 1088: what comes now is not stored, and is read again when it is needed
  p.done(p.sent[0]!);
  p.M.__omwPrefetch(list('robe'), 7);
  assert.equal(p.order(), 'bolt');
  p.M.__omwPrefetch(list('house'), 1); // what a load waits for goes on as before
  assert.equal(p.order(), 'bolt house');
});

test('finding 1768: the voices of the creatures, named at the start, come after everything the engine names in idle time', { skip }, () => {
  const p = page();
  p.M.__omwPrefetch(list('wolf', 'hit'), 9);
  p.M.__omwPrefetch(list('bolt', 'helm'), 6);
  p.M.__omwPrefetch(list('robe'), 7);
  for (let i = 0; i < 4; i++) p.done(p.sent[i]!);
  assert.equal(p.order(), 'wolf robe bolt helm hit', 'the first was on its way');
  const off = page('?idleahead=0');
  off.M.__omwPrefetch(list('wolf'), 9);
  assert.equal(off.sent.length, 0);
});

test('finding 1766: rolled gear comes after the cells around the player, before a far area, never urgent; ?gearahead=0 drops it', { skip }, () => {
  const p = page();
  p.M.__omwPrefetch(list('bolt'), 0); // on its way
  p.M.__omwPrefetch(list('wolf'), 2);
  p.M.__omwPrefetch(list('helm'), 8);
  p.M.__omwPrefetch(list('house'), 0);
  for (let i = 0; i < 3; i++) p.done(p.sent[i]!);
  assert.equal(p.order(), 'bolt house helm wolf');
  assert.ok(p.sent.every((m) => !m.urgent));
  const off = page('?gearahead=0');
  off.M.__omwPrefetch(list('helm'), 8);
  assert.equal(off.sent.length, 0);
});
