// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2765: making room among the made records took the enchantment of a sword somebody carried. The sword names it
// in its own record only, and the scan read packs, cells, trades and letters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { RecordStore } from '../src/persist/recordstore';
import { evictUnreferenced, pickEvictable } from '../src/core/recordevict';
import { TestClient, tmpDataDir } from './helpers';

const FIRE = { type: 2, cost: 5, charge: 400, isAutocalc: false,
  effects: [{ id: 'firedamage', magnitudeMin: 5, magnitudeMax: 10, duration: 1, range: 1, area: 0 }] };
const sword = (name: string, enchant: string) => ({ name, model: 'meshes/w/w_long_iron.nif', icon: 'icons/w/tx_long_iron.dds', weight: 20, value: 20,
  type: 1, health: 400, enchantCapacity: 40, enchant });
const rec = (recordNetId: string, data: object, byAccount?: string) => ({ recordNetId, kind: 'misc' as const, data: data as never, ...(byAccount ? { byAccount } : {}) });

/** A pack somebody has: any stored row of players.db counts. */
function inAPack(dataDir: string, ids: string[]): void {
  const db = new DatabaseSync(join(dataDir, 'players.db'));
  db.exec('CREATE TABLE IF NOT EXISTS held (k INTEGER PRIMARY KEY, doc TEXT)');
  db.prepare('INSERT INTO held (doc) VALUES (?)').run(JSON.stringify({ inventory: ids.map((id) => ({ id, n: 1 })) }));
  db.close();
}
async function made(dataDir: string, fill: (make: (kind: string, data: object, by: string) => Promise<string>) => Promise<void>): Promise<void> {
  const store = new RecordStore(dataDir);
  await store.ready();
  await fill(async (kind, data, by) => (await store.create(kind as never, data as never, by)).recordNetId);
  await store.close();
}

test('finding 2765: nothing goes that a record names which stays; an enchantment goes after its item', () => {
  const all = [rec('mp_enchantment_1', {}), rec('mp_enchantment_2', {}), rec('mp_enchantment_3', {}), rec('mp_weapon_4', { enchant: 'mp_enchantment_1' }),
    rec('mp_weapon_5', { enchant: 'mp_enchantment_2' }), rec('mp_potion_6', {}), rec('mp_weapon_7', { enchant: 'mp_enchantment_3' })];
  // weapon 4 is in a pack, weapon 7 is the newest: neither is unused, so 1 and 3 stay whatever the target.
  assert.deepEqual(pickEvictable(all, new Set(['mp_weapon_4']), 0, 1), ['mp_weapon_5', 'mp_potion_6', 'mp_enchantment_2']);
  // Only as many as needed: the sword goes, its enchantment waits for the next time.
  assert.deepEqual(pickEvictable(all, new Set(['mp_weapon_4']), 6, 1), ['mp_weapon_5']);
  // Two swords, one enchantment: it stays until both are gone.
  const two = [rec('mp_enchantment_1', {}), rec('mp_weapon_2', { enchant: 'mp_enchantment_1' }), rec('mp_weapon_3', { enchant: 'mp_enchantment_1' })];
  assert.deepEqual(pickEvictable(two, new Set(['mp_weapon_3']), 0, 0), ['mp_weapon_2']);
  assert.deepEqual(pickEvictable(two, new Set(), 0, 0), ['mp_weapon_2', 'mp_weapon_3', 'mp_enchantment_1']);
});

test('finding 2765: an account at its limit; a sword in a pack, one a friend made, and one being made keep their enchantments', async (t) => {
  const dataDir = tmpDataDir();
  let mine = '', friends = '', reused = '', own = '', theirs = '';
  await made(dataDir, async (make) => {
    mine = await make('enchantment', FIRE, 'brewer');
    friends = await make('enchantment', { ...FIRE, charge: 401 }, 'brewer');
    reused = await make('enchantment', { ...FIRE, charge: 402 }, 'brewer');
    own = await make('weapon', sword('Mine', mine), 'brewer');
    theirs = await make('weapon', sword('Theirs', friends), 'friend'); // another account's sword, this account's enchantment
    for (let i = 0; i < 996; i++) await make('potion', { value: i }, 'brewer');
  });
  inAPack(dataDir, [own, theirs]);
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  let closed = false;
  t.after(async () => { if (!closed) await server.close(); });
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Brewer');
  // The thousand and first thing is itself a sword with an old enchantment nothing else has on.
  c.sendEvent('RecordCreate', { tempId: 5, kind: 'weapon', data: sword('Third', reused) });
  await c.waitUntil(() => c.inbox.events.some((e) => e.name === 'RecordCreateAck' || e.name === 'RecordCreateRefused'), 'an answer');
  const got = c.inbox.events.find((e) => e.name === 'RecordCreateAck' || e.name === 'RecordCreateRefused')!;
  assert.equal(got.name, 'RecordCreateAck', JSON.stringify(got.value));
  c.close();
  await c.closed;
  closed = true;
  await server.close();
  const store = new RecordStore(dataDir);
  t.after(() => store.close());
  await store.ready();
  assert.equal(store.countBy('brewer'), 801, 'room was made');
  for (const id of [own, theirs]) assert.ok(store.get(id), `the sword stays (${id})`);
  assert.ok(store.get(mine), 'the enchantment of a sword in a pack was taken for unused');
  assert.ok(store.get(friends), "the enchantment of a friend's sword was taken for unused");
  assert.ok(store.get(reused), 'the enchantment of the sword being made went before the sword was stored');
});

test('finding 2765: the whole world at its limit', async (t) => {
  const dataDir = tmpDataDir();
  let fire = '', blade = '';
  await made(dataDir, async (make) => {
    fire = await make('enchantment', FIRE, 'ann');
    blade = await make('weapon', sword('Blade', fire), 'bob');
    for (let i = 0; i < 8; i++) await make('potion', { value: i }, 'ann');
  });
  inAPack(dataDir, [blade]);
  const store = new RecordStore(dataDir);
  t.after(() => store.close());
  await store.ready();
  const r = await evictUnreferenced(store, { target: 3, protectNewest: 1, files: [join(dataDir, 'players.db')] });
  assert.deepEqual([r.ok, r.evicted], [true, 7]);
  // all(), not get(): finding 2767 brings back what is named.
  const there = (id: string) => store.all().some((r) => r.recordNetId === id);
  assert.ok(there(blade) && there(fire), 'sword and enchantment stay');
  // What a record waiting to be stored names is asked for as late as this, and stays.
  const last = store.all().at(-1)!.recordNetId;
  const kept = await evictUnreferenced(store, { target: 0, protectNewest: 0, files: [join(dataDir, 'players.db')], keep: () => [last] });
  assert.deepEqual([kept.evicted, there(last)], [0, true]);
});

test('lost-records: says what is gone and what of it a backup has, and writes nothing', async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { main: lost } = await import('../tools/lost-records.mjs') as { main(argv: string[]): number };
  const dataDir = tmpDataDir(), old = tmpDataDir();
  let fire = '', frost = '', blade = '', other = '';
  await made(old, async (make) => {
    fire = await make('enchantment', FIRE, 'ann');
    frost = await make('enchantment', { ...FIRE, charge: 401 }, 'ann');
    blade = await make('weapon', sword('Blade', fire), 'ann');
    other = await make('weapon', sword('Other', frost), 'ann');
  });
  const oldFile = join(old, 'world', 'records.db'), file = join(dataDir, 'world', 'records.db');
  // The same world later: the enchantments are gone, a newer thing is there.
  await made(dataDir, async (make) => {
    await make('enchantment', FIRE, 'ann'); await make('enchantment', { ...FIRE, charge: 401 }, 'ann');
    await make('weapon', sword('Blade', fire), 'ann'); await make('weapon', sword('Other', frost), 'ann');
    await make('potion', { value: 7 }, 'bob');
  });
  const edit = new DatabaseSync(file);
  edit.prepare('DELETE FROM records WHERE recordNetId IN (?, ?)').run(fire, frost);
  edit.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  edit.close();
  inAPack(dataDir, [blade]);
  const rows = () => { const db = new DatabaseSync(file, { readOnly: true }); try { return db.prepare('SELECT recordNetId, kind, data, byAccount FROM records ORDER BY recordNetId').all().map((r) => ({ ...r })); } finally { db.close(); } };
  const run = (args: string[]) => {
    const said: string[] = [], log = console.log, err = console.error;
    console.log = (x: string) => { said.push(x); }; console.error = () => {};
    try { return { code: lost(args), out: said.length ? JSON.parse(said.join('\n')) : undefined }; } finally { console.log = log; console.error = err; }
  };
  const was = rows();
  const report = run(['--data', dataDir]);
  assert.equal(report.code, 0);
  assert.deepEqual(report.out.missing, [{ id: fire, namedBy: [blade], held: 1 }, { id: frost, namedBy: [other], held: 0 }]);
  const compared = run(['--data', dataDir, '--from', oldFile]);
  assert.deepEqual(compared.out.inBackup, [fire, frost]);
  assert.deepEqual(run(['--data', dataDir, '--from', oldFile, '--apply', '--backup-dir', old]), { code: 2, out: undefined });
  assert.deepEqual(rows(), was, 'nothing written');
});
