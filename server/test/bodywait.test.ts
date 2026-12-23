// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 927 (OT3-2279): WHO IS IN NO CELL'S LIST WAS READ WITH THE GAME STOPPED: another player's body and gear,
// a Dark Brotherhood assassin, the creature that wakes a sleeper (live 2026-12: the assassins' armour, 5 reads, 3.1 s).
// The hold itself is bodywait.lua's (Lua runner); here: the page answers for each body, and the engine names them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const CPP = 'openmw/apps/openmw';
const skip = existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, CPP)) ? false : 'play/ or openmw/ is not in this build context';
const ESM = join(process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata'), 'Tribunal.esm');

type Msg = Record<string, any>;
function page() {
  const sent: Msg[] = [];
  let worker: any = null;
  // Finding 1343: the page ends a worker that never says it is up (ctrl[7]).
  class FakeWorker { onmessage: any = null; onerror: any = null; onmessageerror: any = null; constructor() { worker = this; } postMessage(m: Msg) { if (m.init) Atomics.add(new Int32Array(m.ctrl), 7, 1); if (m.prefetch) sent.push(m); } }
  const location = { href: 'https://play.example/', origin: 'https://play.example', search: '' };
  const window: Record<string, any> = { location };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: {}, Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }), SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Float64Array,
    Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise, performance, setTimeout, clearTimeout, console,
    FS: { createFile: () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} }), ErrnoError: class {} },
  });
  vm.runInContext(read('play/streamfs.js'), ctx);
  window.StreamFS.init();
  for (const f of ['helm', 'boots', 'robe']) window.StreamFS.mount(`/mwdata/meshes/${f}.nif`, `mwdata/meshes/${f}.nif`, 9000);
  const html = read('play/index.html');
  const hook = (name: string) => { const at = html.indexOf(`   ${name}: function(`); assert.ok(at > 0, `${name} is not in the page`); return html.slice(at, html.indexOf('\n   },', at) + 5); };
  const M = vm.runInContext(`(function(){ var StreamFS = window.StreamFS; return {${['__omwPrefetch', '__omwArrived', '__omwBodyHere'].map(hook).join(',')}}; })()`, ctx);
  return { sent, M, done: (m: Msg) => worker.onmessage({ data: { prefetched: m.id, fetched: 1, tex: [], named: [], lost: [] } }) };
}

test('finding 927: the page answers for each body by itself, and for the last thing asked about it', { skip }, () => {
  const { sent, M, done } = page();
  assert.equal(M.__omwBodyHere('7'), 1, 'nothing asked for');
  M.__omwPrefetch('meshes/helm.nif', 5, '7');
  M.__omwPrefetch('meshes/robe.nif', 5, '8');
  assert.ok(sent.length === 2 && sent.every((m) => m.urgent), 'both fetched at once, not behind the background queue');
  assert.deepEqual([M.__omwBodyHere('7'), M.__omwBodyHere('8'), M.__omwArrived()], [0, 0, 1], 'on their way; nobody waits to arrive');
  done(sent[1]!);
  assert.deepEqual([M.__omwBodyHere('7'), M.__omwBodyHere('8')], [0, 1]);
  M.__omwPrefetch('meshes/boots.nif', 5, '7');
  done(sent[0]!);
  assert.equal(M.__omwBodyHere('7'), 0, 'the first helmet came, the boots they changed to have not');
  done(sent[2]!);
  assert.equal(M.__omwBodyHere('7'), 1);
});

test('finding 927: the engine names a body with what it wears, and at the Rest window whoever may come', { skip }, () => {
  const s = read(`${CPP}/mwworld/scene.cpp`);
  srcMatch(s, /void Scene::prefetchBodies\([\s\S]{0,2200}collectRefModels\([\s\S]{0,700}addWornModels\([\s\S]{0,300}nameModels\(/);
  srcMatch(s, /cell\.forEachConst\([\s\S]{0,900}collectRefModels\(store, ptr, models\);/); // the same rule as a cell's own
  srcMatch(read(`${CPP}/mwmp/luabindings.cpp`), /api\["prefetchBody"\][\s\S]{0,900}api\["bodyHere"\]/);
  const w = read(`${CPP}/mwgui/waitdialog.cpp`);
  srcMatch(w, /void WaitDialog::onOpen\(\)[\s\S]{0,900}prefetchBodies\(sleepersVisitors\(\), \{\}, \{\}\);/);
  srcMatch(w, /sleepersVisitors\(\)[\s\S]{0,900}mSleepList[\s\S]{0,400}startsWith\("db_assassin"\)/);
});

test('finding 927: the assassins the attack script places are called so', { skip: skip || (existsSync(ESM) ? false : 'no retail data') }, () => {
  const ids = new Set([...readFileSync(ESM).toString('latin1').matchAll(/PlaceAtPC\s+"?(\w+)"?\s+1\s+128\s+1/gi)].map((m) => m[1]!.toLowerCase()).filter((id) => /assass/.test(id)));
  assert.ok(ids.size >= 3, `${[...ids]}`);
  for (const id of ids) assert.match(id, /^db_assassin/);
});

test('finding 1767: a spell, or a thing used for its magic, names the creatures it calls', { skip }, () => {
  const s = read(`${CPP}/mwworld/scene.cpp`), at = s.indexOf('void Scene::prefetchBodies('), fn = s.slice(at, s.indexOf('\n    }\n', at));
  srcMatch(fn, /isSummoningEffect\([\s\S]{0,250}getSummonedCreature\([\s\S]{0,150}creature->mModel/);
  srcMatch(fn, /search\(id\)\)\s*\{\s*addCalled\(spell->mEffects\);\s*continue;/); // before ManualRef, which knows no spells
  srcMatch(fn, /getEnchantment\(ptr\)[\s\S]{0,120}addCalled\(magic->mEffects\);\s*continue;/);
});
