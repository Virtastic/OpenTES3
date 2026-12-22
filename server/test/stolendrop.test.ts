// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1689 (finding 195): a stolen item dropped and picked up by a friend carries its stolen
// mark, as a trade does. The thief keeps the marks of what they still hold; picking your own
// drop back up changes nothing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const SPOON = 'misc_com_silverware_spoon';
type Mark = { item: string; owner: string; count: number };
const total = (l: Mark[] | undefined) => (l ?? []).filter((e) => e.item === SPOON).reduce((a, e) => a + e.count, 0);

test('a stolen spoon dropped for a friend moves its mark; the thief picking it back gets it back', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    return c;
  };
  const thief = await join('Thief');
  const friend = await join('Friend');
  thief.sendEvent('PlayerStolen', { list: [{ item: SPOON, owner: 'arrille', count: 2 }] });

  let temp = 1, op = 100;
  const drop = async (c: TestClient, other: TestClient) => {
    const tempId = temp++;
    c.sendEvent('ObjectSpawnRequest', { tempId, recordId: SPOON, cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1, fromInventory: true });
    const ack = (await c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number };
    await other.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === ack.netId);
    return ack.netId;
  };
  const take = async (c: TestClient, net: number) => {
    const opId = op++;
    c.sendEvent('ObjectTakeRequest', { opId, net, cellKey: '0,0' });
    const r = (await c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean };
    assert.equal(r.ok, true);
  };
  const applied = async (c: TestClient) => ((await c.waitEvent('TradeApply')).value as { stolen: Mark[] }).stolen;

  // The thief drops one of two; the friend picks it up: one mark each, both engines told.
  const n1 = await drop(thief, friend);
  await take(friend, n1);
  const [toFriend, toThief] = await Promise.all([applied(friend), applied(thief)]);
  assert.equal(total(toFriend), 1, 'the friend holds a stolen spoon');
  assert.equal(total(toThief), 1, 'the thief keeps the mark of the spoon still held');

  // The friend drops it back; the thief picks it up: two again, the friend clean.
  const n2 = await drop(friend, thief);
  await take(thief, n2);
  const [back, clean] = await Promise.all([applied(thief), applied(friend)]);
  assert.equal(total(back), 2);
  assert.equal(total(clean), 0);

  // The thief's own drop picked back up by the thief: no move, nothing sent.
  const n3 = await drop(thief, friend);
  await take(thief, n3);
  await assert.rejects(thief.waitEvent('TradeApply', () => true, 500), 'a pick-up of your own drop moves no marks');
});
