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
