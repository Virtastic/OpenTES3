// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2767: a made record was cleared out while a page still had its number. The same brew made again was that number
// again; the server did not know it, left it out of the stored pack, and it was gone at the next login.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { CLEARED, RecordStore } from '../src/persist/recordstore';
import { TestClient, tmpDataDir } from './helpers';

const FIRE = { type: 2, cost: 5, charge: 400, isAutocalc: false,
  effects: [{ id: 'firedamage', magnitudeMin: 5, magnitudeMax: 10, duration: 1, range: 1, area: 0 }] };
const sword = (name: string, enchant: string) => ({ name, model: 'meshes/w/w_long_iron.nif', icon: 'icons/w/tx_long_iron.dds', weight: 20, value: 20,
  type: 1, health: 400, enchantCapacity: 40, enchant });

test('finding 2767: a cleared record that somebody names is there again, stored, counted, with its enchantment before it', async () => {
  const dir = tmpDataDir();
  const store = new RecordStore(dir);
  await store.ready();
  const make = async (kind: string, data: object, by = 'ann') => (await store.create(kind as never, data as never, by)).recordNetId;
  const brew = await make('potion', { name: 'brew', value: 7 });
  const other = await make('potion', { name: 'other' });
  const fire = await make('enchantment', FIRE);
  const blade = await make('weapon', sword('Blade', fire));
  const stays = await make('potion', { name: 'stays' });
  assert.equal(await store.remove([brew, other, fire, blade]), 4);
  assert.deepEqual([store.count(), store.countBy('ann')], [1, 1], 'cleared');
  assert.equal(store.get('mp_potion_99'), undefined, 'a number that never was stays unknown');
  assert.deepEqual(store.get(brew), { recordNetId: brew, kind: 'potion', data: { name: 'brew', value: 7 }, byAccount: 'ann' });
  assert.equal(store.findByContent('potion', JSON.stringify({ name: 'brew', value: 7 }))?.recordNetId, brew);
  assert.ok(store.get(blade));
  assert.deepEqual(store.all().map((r) => r.recordNetId), [stays, brew, fire, blade], 'the enchantment before the sword');
  assert.equal(store.countBy('ann'), 4);
  // Cleared once more, and named once more.
  assert.equal(await store.remove([brew]), 1);
  assert.ok(store.get(brew));
  await store.close();
  const again = new RecordStore(dir);
  await again.ready();
  assert.deepEqual(again.all().map((r) => r.recordNetId), [stays, fire, blade, brew], 'after a restart: what was named, not what was not');
  assert.equal((await again.create('potion', { name: 'new' } as never, 'ann')).recordNetId, 'mp_potion_6', 'no number twice');
  await again.close();
});

test('finding 2767: what is kept has an end in number and in size, the oldest goes first, and what comes back makes room', async (t) => {
  const was = { ...CLEARED };
  t.after(() => Object.assign(CLEARED, was));
  const store = new RecordStore(tmpDataDir());
  t.after(() => store.close());
  await store.ready();
  const made: string[] = [];
  for (const name of ['a', 'b', 'c', 'd', 'e']) made.push((await store.create('misc', { name: name.repeat(20) } as never, 'ann')).recordNetId);
  const known = () => made.map((id) => store.get(id) !== undefined);
  CLEARED.records = 3;
  await store.remove(made);
  assert.deepEqual(known(), [false, false, true, true, true], 'by number');
  // Each is 31 characters; room for two of the three that are left.
  Object.assign(CLEARED, { records: 100, chars: 70 });
  await store.remove(made);
  assert.deepEqual(known(), [false, false, false, true, true], 'by size');
  // They came back, so nothing is kept now: both fit again. A sum that only grew would drop them.
  await store.remove([made[3]!]);
  await store.remove([made[4]!]);
  assert.deepEqual(known(), [false, false, false, true, true]);
  assert.equal(store.countBy('ann'), 2, 'what came back counts for its maker again');
});

test('finding 2767: a page puts an enchantment on a second item after the clean-up took it', async (t) => {
  const dataDir = tmpDataDir();
  const fill = new RecordStore(dataDir);
  await fill.ready();
  const fire = (await fill.create('enchantment', FIRE as never, 'maker')).recordNetId;
  for (let i = 0; i < 999; i++) await fill.create('potion', { value: i } as never, 'maker');
  await fill.close();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Maker'); // the page is given all thousand here, and keeps their numbers
  const create = async (tempId: number, kind: string, data: object) => {
    c.sendEvent('RecordCreate', { tempId, kind, data: data as never });
    const mine = (e: { name: string; value: unknown }) => /^RecordCreate(Ack|Refused)$/.test(e.name) && (e.value as { tempId?: number }).tempId === tempId;
    await c.waitUntil(() => c.inbox.events.some(mine), 'an answer');
    return c.inbox.events.find(mine)!;
  };
  assert.equal((await create(1, 'potion', { name: 'the thousand and first' })).name, 'RecordCreateAck'); // room is made
  const got = await create(2, 'weapon', sword('Burner', fire));
  assert.equal(got.name, 'RecordCreateAck', `the sword was refused: ${JSON.stringify(got.value)}`);
});
