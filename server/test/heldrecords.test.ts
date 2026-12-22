// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 609: A THING SOMEBODY ELSE MADE COMES BACK AT THE NEXT LOGIN. A joiner got the custom
// records its own account made; every other one travels ahead of the first event that names it, and the
// join record is not an event. So a friend's potion or enchanted sword in the pack, or the enchantment
// on it, was an unknown id to the page that restored the pack: it was not created, and the next
// declaration of the pack left it out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const fence = async (c: TestClient, text: string) => { c.sendEvent('ChatSend', { text }); await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text); };
type Recs = { records?: { recordNetId: string }[] };

test('finding 609: the records of what a character holds arrive with its login, whoever made them', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  t.after(() => server.close());
  const ann = await TestClient.connect(server.port);
  await ann.joinAsNew('Ann');
  const make = async (kind: string, data: Record<string, unknown>, tempId: number) => {
    ann.sendEvent('RecordCreate', { tempId, kind, data: data as never });
    return ((await ann.waitEvent('RecordCreateAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { recordNetId: string }).recordNetId;
  };
  const potion = await make('potion', { name: 'Ann\'s brew' }, 1);
  const unheld = await make('potion', { name: 'kept by Ann' }, 2);
  const bob = await TestClient.connect(server.port);
  await bob.joinAsNew('Bob');
  bob.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'warrior', name: 'Bob' });
  bob.sendEvent('ChargenComplete', {});
  // A brew the same as one already made anywhere is that record (OT3-81): Bob's own potion is Ann's.
  bob.sendEvent('RecordCreate', { tempId: 9, kind: 'potion', data: { name: 'Ann\'s brew' } });
  assert.equal(((await bob.waitEvent('RecordCreateAck')).value as { recordNetId: string }).recordNetId, potion);
  bob.sendEvent('PlayerInventory', { items: [{ id: potion, n: 2 }, { id: 'gold_001', n: 5 }] } as never);
  await fence(bob, 'declared');
  bob.close(); await bob.closed;
  ann.close(); await ann.closed;

  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  const w = await back.joinExisting('Bob');
  const inv = ((w['playerRecord'] as { inventory?: { id: string }[] })?.inventory ?? []).map((e) => e.id);
  assert.ok(inv.includes(potion), 'the pack still names the potion');
  await fence(back, 'back');
  const got = back.inbox.events.filter((e) => e.name === 'RecordsSync').flatMap((e) => ((e.value as Recs).records ?? []).map((r) => r.recordNetId));
  assert.ok(got.includes(potion), `the record the pack names was sent (got ${JSON.stringify(got)})`);
  assert.equal(got.includes(unheld), false, 'and no other');
});

// OT3-1764: the same for a potion that only still runs (the last bottle is drunk, the pack no longer names it) and for a
// worn ring, whose constant effect needs the enchantment as well, and that first: the page builds the ring from it.
test('findings 609 and 312: a brewed potion still running and a worn enchanted ring come with their records before the join is done', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  t.after(() => server.close());
  const ann = await TestClient.connect(server.port);
  await ann.joinAsNew('Ann');
  let temp = 0;
  const make = async (kind: string, data: Record<string, unknown>) => {
    const tempId = ++temp;
    ann.sendEvent('RecordCreate', { tempId, kind, data: data as never });
    return ((await ann.waitEvent('RecordCreateAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { recordNetId: string }).recordNetId;
  };
  const fx = (magnitude: number, duration: number) => [{ id: 'levitate', range: 0, area: 0, magnitudeMin: magnitude, magnitudeMax: magnitude, duration }];
  const potion = await make('potion', { name: 'Ann\'s flight', effects: fx(5, 60) });
  const enchant = await make('enchantment', { type: 3, cost: 1, charge: 10, effects: fx(1, 1) });
  const ring = await make('clothing', { name: 'Ann\'s ring', type: 8, enchant });
  const bob = await TestClient.connect(server.port);
  await bob.joinAsNew('Bob');
  bob.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'warrior', name: 'Bob' });
  bob.sendEvent('ChargenComplete', {});
  bob.sendEvent('PlayerInventory', { items: [{ id: potion, n: 1 }, { id: ring, n: 1 }] } as never);
  bob.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[12, ring]]) });
  bob.sendEvent('PlayerActivesSave', { list: [{ id: potion, effects: [0], mags: [5], elapsed: 2 }] } as never);
  bob.sendEvent('PlayerInventory', { items: [{ id: ring, n: 1 }] } as never); // the bottle is gone
  await fence(bob, 'worn and drunk');
  bob.close(); await bob.closed;
  ann.close(); await ann.closed;

  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  const rec = (await back.joinExisting('Bob'))['playerRecord'] as { inventory?: { id: string }[]; actives?: { id: string; elapsed: number }[]; equipment?: Record<string, string> };
  assert.deepEqual(rec.actives?.map((a) => [a.id, a.elapsed]), [[potion, 2]], 'the potion still runs');
  assert.deepEqual(rec.inventory?.map((i) => i.id), [ring], 'and is in the pack no more');
  assert.equal(rec.equipment?.['12'], ring);
  await back.waitEvent('RestoreDone');
  const done = back.inbox.events.findIndex((e) => e.name === 'RestoreDone');
  const got = back.inbox.events.slice(0, done).filter((e) => e.name === 'RecordsSync').flatMap((e) => ((e.value as Recs).records ?? []).map((r) => r.recordNetId));
  for (const id of [potion, enchant, ring]) assert.equal(got.filter((g) => g === id).length, 1, `${id} was sent once before the join was done (got ${JSON.stringify(got)})`);
  assert.ok(got.indexOf(enchant) < got.indexOf(ring), 'the enchantment before the ring');
});
