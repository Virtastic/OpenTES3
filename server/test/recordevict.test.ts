// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-377: unreferenced custom records are evicted near the ceiling; referenced and the newest stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RecordStore } from '../src/persist/recordstore';
import { evictUnreferenced, idsInDb, pickEvictable, scanFiles } from '../src/core/recordevict';
import { tmpDataDir } from './helpers';

test('pickEvictable: oldest unreferenced first, the newest are protected, stops at the target', () => {
  const all = Array.from({ length: 10 }, (_, i) => ({ recordNetId: `mp_misc_${i + 1}`, kind: 'misc' as const, data: {} }));
  const ref = new Set(['mp_misc_1', 'mp_misc_3']);
  assert.deepEqual(pickEvictable(all, ref, 6, 2), ['mp_misc_2', 'mp_misc_4', 'mp_misc_5', 'mp_misc_6']);
  assert.deepEqual(pickEvictable(all, ref, 9, 0), ['mp_misc_2'], 'only as many as needed');
  assert.deepEqual(pickEvictable(all, ref, 20, 0), [], 'under the target: nothing');
  assert.deepEqual(pickEvictable(all, new Set(), 0, 9), ['mp_misc_1'], 'the protected tail stays whatever the target');
});

test('evictUnreferenced removes what no stored row names, keeps what a character, a cell or a trade holds', async () => {
  const dir = tmpDataDir();
  const store = new RecordStore(dir);
  const ids: string[] = [];
  for (let i = 0; i < 8; i++) ids.push((await store.create('potion', { name: `p${i}`, value: i }, i < 4 ? 'alice' : 'bob')).recordNetId);
  // players.db: a character holds ids[0]; world.db: a cell holds ids[1] in a container; trades.db: ids[2].
  const put = (file: string, table: string, col: string, text: string) => {
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (k INTEGER PRIMARY KEY, ${col} TEXT)`);
    db.prepare(`INSERT INTO ${table} (${col}) VALUES (?)`).run(text);
    db.close();
  };
  put(join(dir, 'players.db'), 'players', 'doc', JSON.stringify({ inventory: [{ id: ids[0], n: 1 }] }));
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(dir, 'world'), { recursive: true });
  put(join(dir, 'world', 'world.db'), 'cells', 'doc', JSON.stringify({ containers: { 'c:1:0': { items: [{ id: ids[1], n: 2 }] } } }));
  put(join(dir, 'trades.db'), 'trades', 'doc', `{"gave":"${ids[2]}"}`);

  const seen = new Set<string>();
  assert.equal(idsInDb(join(dir, 'players.db'), seen), true);
  assert.deepEqual([...seen], [ids[0]]);

  const files = scanFiles(dir, dir);
  const r = await evictUnreferenced(store, { target: 3, protectNewest: 2, files });
  assert.equal(r.ok, true);
  // 8 records, target 3: 5 must go, but only ids[3], ids[4], ids[5] are unreferenced and outside the newest 2.
  assert.equal(r.evicted, 3);
  assert.deepEqual(store.all().map((x) => x.recordNetId), [ids[0], ids[1], ids[2], ids[6], ids[7]]);
  assert.equal(store.get(ids[3]!), undefined);
  assert.equal(store.countBy('alice'), 3, 'the quota counts follow');
  assert.equal(store.countBy('bob'), 2);
  assert.equal(store.findByContent('potion', JSON.stringify({ name: 'p3', value: 3 })), undefined, 'a re-brew mints a fresh record');
  const fresh = await store.create('potion', { name: 'p3', value: 3 }, 'alice');
  assert.ok(Number(fresh.recordNetId.split('_').pop()) > 8, 'ids are never reused');
  await store.flush();
  // An unreadable store means nothing is evicted.
  const bad = join(dir, 'bad.db');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(bad, 'not a database at all, just text long enough to be read as a bad header........');
  const none = await evictUnreferenced(store, { target: 0, protectNewest: 0, files: [bad] });
  assert.deepEqual([none.ok, none.evicted], [false, 0]);
});
