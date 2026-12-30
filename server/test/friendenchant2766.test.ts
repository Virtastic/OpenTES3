// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2766: a page is sent what its account made, at the login. A sword with an enchantment a friend had made came
// without it, and was plain for the whole session.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { RecordStore } from '../src/persist/recordstore';
import { TestClient, tmpDataDir } from './helpers';

const FIRE = { type: 2, cost: 5, charge: 400, isAutocalc: false,
  effects: [{ id: 'firedamage', magnitudeMin: 5, magnitudeMax: 10, duration: 1, range: 1, area: 0 }] };
const sword = (name: string, enchant: string) => ({ name, model: 'meshes/w/w_long_iron.nif', icon: 'icons/w/tx_long_iron.dds', weight: 20, value: 20,
  type: 1, health: 400, enchantCapacity: 40, enchant });

test('finding 2766: the enchantment a friend made comes before the sword one made with it, once, and nothing else of the friend\'s', async (t) => {
  const dataDir = tmpDataDir();
  const fill = new RecordStore(dataDir);
  await fill.ready();
  const make = async (kind: string, data: object, by: string) => (await fill.create(kind as never, data as never, by)).recordNetId;
  const theirs = await make('enchantment', FIRE, 'ann');
  const brew = await make('potion', { name: 'Ann\'s own' }, 'ann');
  const first = await make('weapon', sword('One', theirs), 'bob');
  const second = await make('weapon', sword('Two', theirs), 'bob');
  const mine = await make('enchantment', { ...FIRE, charge: 401 }, 'bob');
  const third = await make('weapon', sword('Three', mine), 'bob');
  await fill.close();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  t.after(() => server.close());
  const bob = await TestClient.connect(server.port);
  t.after(() => bob.close());
  await bob.joinAsNew('Bob');
  bob.sendEvent('ChatSend', { text: 'here' });
  await bob.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'here');
  const got = bob.inbox.events.filter((e) => e.name === 'RecordsSync')
    .flatMap((e) => ((e.value as { records?: { recordNetId: string }[] }).records ?? []).map((r) => r.recordNetId));
  assert.deepEqual(got, [theirs, first, second, mine, third]);
  assert.equal(got.includes(brew), false);
});
