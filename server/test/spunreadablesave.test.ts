// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1081, the front page: one stored save the browser cannot read made the list of saves empty
// ("No saves yet."), so the others could not be downloaded either; and it stopped the move of the
// saves of an older version at every start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = new URL('../../play/spsaves.js', import.meta.url);
const opts = existsSync(src) ? {} : { skip: 'play/ is not part of the server image' };
type Value = { timestamp: Date; mode: number; contents?: Uint8Array };

/** Just enough IndexedDB: one store per database, and a set of keys whose read fails. */
function idb(dbs: Record<string, Map<string, Value>>, unreadable: string[]) {
  const ask = (fn: () => unknown): Record<string, unknown> => {
    const r: Record<string, unknown> = {};
    queueMicrotask(() => {
      try { r.result = fn(); (r.onsuccess as (() => void) | undefined)?.(); }
      catch (e) { r.error = e; (r.onerror as (() => void) | undefined)?.(); }
    });
    return r;
  };
  return {
    databases: () => Promise.resolve(Object.keys(dbs).map((name) => ({ name }))),
    open: (name: string) => ask(() => {
      const m = (dbs[name] ??= new Map());
      return {
        close() {},
        transaction() {
          const tx: Record<string, unknown> = {
            objectStore: () => ({
              getAllKeys: () => ask(() => [...m.keys()].sort()),
              get: (k: string) => ask(() => { if (unreadable.includes(k)) throw new Error('Failed to read large IndexedDB value'); return m.get(k); }),
              put: (v: Value, k: string) => { m.set(k, v); },
              delete: (k: string) => { m.delete(k); },
            }),
          };
          setTimeout(() => (tx.oncomplete as (() => void) | undefined)?.(), 2);
          return tx;
        },
      };
    }),
  };
}
type Saves = { listSaves(s: string): Promise<{ file: string }[]>; migrate(ls: unknown): Promise<{ moved: number }> };
function load(dbs: Record<string, Map<string, Value>>, unreadable: string[]): Saves {
  const g: Record<string, unknown> = { indexedDB: idb(dbs, unreadable), Promise, Map, Set, Date, Uint8Array, DataView, TextDecoder, TextEncoder, setTimeout, clearTimeout };
  g.globalThis = g;
  vm.runInNewContext(readFileSync(src, 'utf8'), g);
  return g.OmwSpSaves as Saves;
}
const file = (): Value => ({ timestamp: new Date(1), mode: 33206, contents: new Uint8Array(8) });

test('1081: the list shows every save that can be read', opts, async () => {
  const dir = '/omwsp/mw/saves/hero/';
  const S = load({ '/omwsp/mw': new Map(['a', 'b', 'c'].map((n) => [`${dir}${n}.omwsave`, file()])) }, [`${dir}a.omwsave`]);
  assert.deepEqual([...(await S.listSaves('mw'))].map((s) => s.file).sort(), ['b.omwsave', 'c.omwsave']);
});

test('1081: the move of older saves takes the readable ones, keeps the other, and tries it again next time', opts, async () => {
  const old = '/userdata/data-home/openmw/saves/hero/';
  const legacy = new Map(['a', 'b'].map((n) => [`${old}${n}.omwsave`, file()]));
  const dbs: Record<string, Map<string, Value>> = { '/userdata': legacy };
  const bad = [`${old}a.omwsave`];
  const kept = new Map<string, string>();
  const ls = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
  const all = (): string[] => Object.entries(dbs).filter(([n]) => n !== '/userdata').flatMap(([, m]) => [...m.keys()]).filter((k) => k.endsWith('.omwsave'));
  const S = load(dbs, bad);
  await S.migrate(ls);
  assert.ok(all().some((k) => k.endsWith('/b.omwsave')), 'the readable one moved');
  assert.ok(legacy.has(bad[0]!), 'the other is still where it was');
  bad.length = 0;
  await S.migrate(ls);
  assert.ok(all().some((k) => k.endsWith('/a.omwsave')), 'and moves once it can be read');
  assert.equal(legacy.has(`${old}a.omwsave`), false);
});
