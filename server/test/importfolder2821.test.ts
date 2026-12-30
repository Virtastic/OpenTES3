// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2821: an imported save went into the folder of the hero of that name who was here already. The game keeps one
// quick save per folder and writes over the oldest, so the next F5 was the end of somebody else's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = new URL('../../play/spsaves.js', import.meta.url);
const opts = existsSync(src) ? {} : { skip: 'play/ is not part of the server image' };
type Value = { timestamp: Date; mode: number; contents?: Uint8Array };
type Store = Map<string, Value>;

/** Just enough IndexedDB: a transaction puts all of its entries at its end, or none when there is no room for them. */
function idb(dbs: Record<string, Store>, room: () => number) {
  const ask = (fn: () => unknown): Record<string, unknown> => {
    const r: Record<string, unknown> = {};
    queueMicrotask(() => { r.result = fn(); (r.onsuccess as (() => void) | undefined)?.(); });
    return r;
  };
  return {
    databases: () => Promise.resolve(Object.keys(dbs).map((name) => ({ name }))),
    open: (name: string) => ask(() => {
      const m = (dbs[name] ??= new Map());
      return {
        close() {},
        transaction() {
          const tx: Record<string, unknown> = {}, puts: [string, Value][] = [];
          tx.objectStore = () => ({
            getAllKeys: () => ask(() => [...m.keys()].sort()),
            get: (k: string) => ask(() => m.get(k)),
            put: (v: Value, k: string) => { puts.push([k, v]); },
          });
          setTimeout(() => {
            if (puts.reduce((n, [, v]) => n + (v.contents?.length ?? 0), 0) > room()) {
              tx.error = null; // a put that is refused is told first, and says nothing yet
              (tx.onerror as (() => void) | undefined)?.();
              tx.error = Object.assign(new Error('The current transaction exceeded its quota limitations.'), { name: 'QuotaExceededError' });
              (tx.onabort as (() => void) | undefined)?.();
              return;
            }
            for (const [k, v] of puts) m.set(k, v);
            (tx.oncomplete as (() => void) | undefined)?.();
          }, 1);
          return tx;
        },
      };
    }),
  };
}

const enc = new TextEncoder();
const cat = (parts: Uint8Array[]): Uint8Array => new Uint8Array(parts.flatMap((p) => [...p]));
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const sub = (tag: string, d: Uint8Array | string) => { const b = typeof d === 'string' ? enc.encode(d) : d; return cat([enc.encode(tag), u32(b.length), b]); };
const rec = (tag: string, parts: Uint8Array[]) => { const b = cat(parts); return cat([enc.encode(tag), u32(b.length), new Uint8Array(8), b]); };
type Hero = { race?: string; head?: string; player?: string };
/** A save as the engine writes one: the header, the profile, an item somebody made, the player's own record. */
const save = (desc: string, at: number, h: Hero = {}) => cat([
  rec('TES3', [sub('FORM', u32(38)), sub('HEDR', new Uint8Array(300)), sub('MAST', 'Morrowind.esm\0')]),
  rec('SAVE', [sub('PLNA', h.player ?? 'Zack'), sub('PLLE', u32(3)), sub('PLCE', 'Balmora'), sub('TIME', u32(at)), sub('DESC', desc), sub('DEPE', 'Morrowind.esm')]),
  rec('ARMO', [sub('NAME', '\u0002$dynamic0')]),
  rec('NPC_', [sub('NAME', '\u0002player'), sub('FNAM', h.player ?? 'Zack'), sub('RNAM', '\u0002' + (h.race ?? 'Nord')), sub('CNAM', '\u0002Knight'),
    sub('BNAM', '\u0002' + (h.head ?? 'b_n_nord_m_head_01')), sub('KNAM', '\u0002hair'), sub('FLAG', u32(1)), sub('NPDT', u32(at))]),
]);

type Answer = { ok: boolean; key?: string; why?: string; already?: boolean };
type Saves = { importSave(b: Uint8Array, name: string, locks?: unknown, of?: { time?: number; from?: string }): Promise<Answer>; heroOf(b: Uint8Array): string };
/** The page (a new one each time) and what the browser keeps. `had`: what the game itself has saved so far. */
function page(kept: Store = new Map(), room = () => 1e9): { S: Saves; kept: Store } {
  const g: Record<string, unknown> = { indexedDB: idb({ '/omwsp/mw': kept }, room), Promise, Map, Set, Date, Array, Uint8Array, DataView, TextDecoder, TextEncoder, setTimeout, clearTimeout };
  g.globalThis = g;
  vm.runInNewContext(readFileSync(src, 'utf8'), g);
  return { S: g.OmwSpSaves as Saves, kept };
}
const root = '/omwsp/mw/saves/';
const had = (files: Record<string, Uint8Array>): Store =>
  new Map(Object.entries(files).map(([k, contents], i) => [root + k, { timestamp: new Date(i + 1), mode: 33206, contents }]));
const files = (m: Store) => [...m.keys()].filter((k) => /\.omwsave$/.test(k)).map((k) => k.slice(root.length)).sort();
/** F5 after loading `key`: the game's rule, one quick save a folder, over the oldest (QuickSaveManager). */
function f5(m: Store, key: string, at: number) {
  const dir = key.slice(0, key.lastIndexOf('/') + 1), text = new TextDecoder('latin1');
  const old = [...m].filter(([k, v]) => k.startsWith(dir) && v.contents && text.decode(v.contents).includes('Quicksave'))
    .sort((a, b) => a[1].timestamp.getTime() - b[1].timestamp.getTime())[0];
  m.set(old ? old[0] : dir + 'Quicksave.omwsave', { timestamp: new Date(2e12 + at), mode: 33206, contents: save('Quicksave', at) });
}

test('2821: two heroes of one name: F5 on each leaves the other\'s quick save alone', opts, async () => {
  const mine = save('Quicksave', 10), { S, kept } = page(had({ 'Zack/Quicksave.omwsave': mine }));
  const r = await S.importSave(save('Quicksave', 20, { race: 'Breton' }), 'Quicksave.omwsave');
  assert.equal(r.ok, true);
  assert.deepEqual(files(kept), ['Zack (2)/Quicksave.omwsave', 'Zack/Quicksave.omwsave']);
  f5(kept, r.key!, 21);
  f5(kept, r.key!, 22);
  assert.ok(kept.get(root + 'Zack/Quicksave.omwsave')!.contents === mine, 'the save that was here is the save that is here');
  assert.equal(files(kept).length, 2);
});

test('2821: the saves of one hero, imported on one visit, come into one folder; those of another of the same name do not', opts, async () => {
  const { S, kept } = page();
  for (const [name, b] of [['1', save('at the ghostgate', 1)], ['Quicksave', save('Quicksave', 2)], ['Autosave', save('Autosave', 3)],
    ['1', save('a second one called 1', 4)], ['2', save('she', 5, { head: 'b_n_nord_f_head_01' })], ['Quicksave (1)', save('Quicksave', 6)]] as const)
    assert.equal((await S.importSave(b, `${name}.omwsave`)).ok, true, name);
  assert.deepEqual(files(kept), ['Zack (2)/1.omwsave', 'Zack (2)/Quicksave (1).omwsave', 'Zack (3)/2.omwsave',
    'Zack/1.omwsave', 'Zack/Autosave.omwsave', 'Zack/Quicksave.omwsave']);
});

test('2821: a folder the game has written to since, or one of an earlier visit, is somebody\'s', opts, async () => {
  const a = page();
  const r = await a.S.importSave(save('1', 1), '1.omwsave');
  f5(a.kept, r.key!, 2);
  await a.S.importSave(save('Quicksave', 3), 'Quicksave.omwsave');
  assert.deepEqual(files(a.kept), ['Zack (2)/Quicksave.omwsave', 'Zack/1.omwsave', 'Zack/Quicksave.omwsave']);
  await page(a.kept).S.importSave(save('2', 4), '2.omwsave');
  assert.deepEqual(files(a.kept).filter((f) => f.endsWith('/2.omwsave')), ['Zack (3)/2.omwsave']);
});

test('2821: the same file twice is here already, also under another name and out of the folder the game made', opts, async () => {
  const b = save('Quicksave', 1, { player: 'Zack the Bold' }), { S, kept } = page(had({ 'Zack_the_Bold/Quicksave.omwsave': b }));
  for (const name of ['Quicksave.omwsave', 'Quicksave (1).omwsave']) {
    const r = await S.importSave(b.slice(), name);
    assert.deepEqual([r.ok, r.already, r.key, r.why], [false, true, `${root}Zack_the_Bold/Quicksave.omwsave`, 'this save is here already']);
  }
  assert.equal(files(kept).length, 1);
  assert.equal((await S.importSave(save('Quicksave', 2, { player: 'Zack the Bold' }), 'Quicksave.omwsave')).ok, true, 'one byte differs: another save');
  assert.deepEqual(files(kept), ['Zack the Bold/Quicksave.omwsave', 'Zack_the_Bold/Quicksave.omwsave']);
});

test('2821: no room: nothing of the import stays, the others are as they were, and the next one is told the truth', opts, async () => {
  const mine = save('1', 1);
  let room = 0;
  const { S, kept } = page(had({ 'Zack/1.omwsave': mine }), () => room), before = [...kept.keys()];
  const r = await S.importSave(save('2', 2), '2.omwsave');
  assert.equal(r.ok, false);
  assert.match(r.why!, /no room left/);
  assert.deepEqual([...kept.keys()], before);
  assert.ok(kept.get(root + 'Zack/1.omwsave')!.contents === mine);
  room = 1e9;
  assert.equal((await S.importSave(save('2', 2), '2.omwsave')).ok, true, 'and not "here already"');
});

test('2821: names no folder can take, and saves already mixed in one folder', opts, async () => {
  const mixed = had({ 'Zack/Quicksave.omwsave': save('Quicksave', 1), 'Zack/Quicksave (2).omwsave': save('Quicksave', 2) });
  const { S, kept } = page(mixed), was = files(kept);
  for (const player of ['../..', 'A/B:"C"', '\u0418\u0432\u0430\u043d', ' ']) assert.equal((await S.importSave(save('1', 1, { player }), '1.omwsave')).ok, true, player);
  assert.deepEqual(files(kept).filter((f) => !was.includes(f)), ['ABC/1.omwsave', 'Imported (2)/1.omwsave', 'Imported/1.omwsave', '\u0418\u0432\u0430\u043d/1.omwsave'].sort());
  assert.ok(was.every((f) => kept.has(root + f)), 'what was mixed before stays as it is');
});

test('2825: an imported save keeps the time it was written, so the newest is the newest', opts, async () => {
  const { S, kept } = page(), day = (d: number) => new Date(2026, 5, d).getTime();
  for (const [name, d] of [['b', 3], ['a', 9], ['c', 1]] as const) await S.importSave(save(name, d), `${name}.omwsave`, undefined, { time: day(d) });
  const order = [...kept].filter(([k]) => /\.omwsave$/.test(k)).sort((x, y) => y[1].timestamp.getTime() - x[1].timestamp.getTime()).map(([k]) => k.slice(-9, -8));
  assert.deepEqual(order, ['a', 'b', 'c']);
  const before = Date.now();
  for (const [i, time] of [undefined, 0, NaN, before + 9e9].entries()) {
    const r = await S.importSave(save('x', 100 + i), `x${i}.omwsave`, undefined, { time }), t = kept.get(r.key!)!.timestamp.getTime();
    assert.ok(t >= before && t <= Date.now(), `${time}: the present`);
  }
});

test('2822: the folders of one zip stay apart, whatever the saves say, and a second time everything is here already', opts, async () => {
  const { S, kept } = page(), zip = [['1', 'a', 1], ['2', 'a', 2], ['3', 'b', 3]] as const;
  for (const [name, from, n] of zip) assert.equal((await S.importSave(save(name, n), `${name}.omwsave`, undefined, { from })).ok, true);
  const all = ['Zack (2)/3.omwsave', 'Zack/1.omwsave', 'Zack/2.omwsave'];
  assert.deepEqual(files(kept), all);
  for (const [name, from, n] of zip) assert.equal((await S.importSave(save(name, n), `${name}.omwsave`, undefined, { from })).already, true);
  assert.deepEqual(files(kept), all);
  // A folder packed by hand can hold two heroes of one name.
  assert.equal((await S.importSave(save('4', 4, { race: 'Breton' }), '4.omwsave', undefined, { from: 'a' })).ok, true);
  assert.deepEqual(files(kept), ['Zack (2)/3.omwsave', 'Zack (3)/4.omwsave', ...all.slice(1)]);
});
