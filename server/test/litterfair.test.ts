// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 653 and 654: WHAT ONE PLAYER FILLS UP IS THEIR OWN. A cell keeps 500 drops; at
// the cap the OLDEST went, whoever's it was, so a few players with a hundred bottles each threw away
// the sword somebody had laid down for a friend. The room now comes from whoever has the most lying
// there. And a cell keeps 2000 door rows: once full, a door nobody had touched yet swung on nobody
// else's screen, nor for the sim peer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { MAX_LITTER_PER_ACCOUNT, MAX_LITTER_PER_CELL } from '../src/core/worldstate';
import { MAX_KEYS_PER_CELL, type CellDoc, type CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

async function rig(t: test.TestContext, table?: Record<string, unknown>) {
  const dataDir = tmpDataDir(t);
  if (table) writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify(table));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { harness: true } } as never });
  t.after(() => server.close());
  const enter = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0');
    return c;
  };
  return { join: enter, cells: (server.world as unknown as { cells: CellStore }).cells };
}

test('finding 653: a full cell makes room from whoever has the most lying there, not from the oldest drop', async (t) => {
  const { join, cells } = await rig(t);
  const a = await join('Ann');
  const doc = await cells.get('0,0');
  const put = (account: string, recordId = 'misc_com_bottle_01') => {
    const netId = cells.allocNetId();
    doc.placed[`n:${netId}`] = { netId, recordId, cellKey: '0,0', x: 1, y: 1, z: 0, rotZ: 0, count: 1, byId: 0, byAccount: account } as CellDoc['placed'][string];
    return `n:${netId}`;
  };
  const gift = put('friend', 'glass dagger'); // the oldest of all
  const few = [put('passer-by'), put('passer-by')];
  const first = put('hoarder0');
  for (let i = 3; i < MAX_LITTER_PER_CELL - 1; i++) put(`hoarder${i % 6}`);
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_CELL);
  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'misc_com_bottle_01', cellKey: '0,0', x: 1, y: 1, z: 0, rotZ: 0, count: 1 });
  await a.waitEvent('ObjectSpawnAck');
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_CELL, 'the cap holds');
  assert.ok(gift in doc.placed, 'the one thing somebody laid down is still there');
  assert.ok(few.every((k) => k in doc.placed));
  assert.ok(!(first in doc.placed), 'the oldest of the account with the most went');
});

test('finding 654: with the door rows of a cell full, a door still swings for everyone', async (t) => {
  const { join, cells } = await rig(t);
  const a = await join('Ann');
  const b = await join('Bea');
  const doc = await cells.get('0,0');
  for (let i = 0; i < MAX_KEYS_PER_CELL; i++) doc.doors[`c:${900_000 + i}:1`] = false;
  a.sendEvent('DoorState', { ref: { __refnum: { index: 77, contentFile: 1 } }, cellKey: '0,0', open: true });
  await b.waitEvent('DoorState', (v) => (v as { open: boolean }).open === true, 2_000);
  assert.equal(doc.doors['c:77:1'], true, 'and who comes later finds it open');
  assert.equal(Object.keys(doc.doors).length, MAX_KEYS_PER_CELL, 'the cap holds');
});

// Finding 2361: somebody who lays their things on the floor of a house has a hundred places there. The hundred and first
// threw away what they had laid down FIRST, so a heap of bottles cost them the sword under it.
test('finding 2361: past a hundred drops of one\'s own the cheapest goes, not the sword that was laid down first', async (t) => {
  const { join: enter, cells } = await rig(t, { itemValues: { 'glass claymore': 80000, misc_com_bottle_01: 1, gold_001: 1, ingred_bread_01: 2, bk_a_letter: 0 } });
  const a = await enter('Ann');
  const doc = await cells.get('0,0');
  let temp = 0;
  const drop = async (recordId: string, count = 1) => {
    const tempId = ++temp;
    a.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: '0,0', x: 1, y: 1, z: 0, rotZ: 0, count });
    return `n:${((await a.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId}`;
  };
  const sword = await drop('glass claymore'), purse = await drop('gold_001', 500), odd = await drop('a_thing_without_a_price'), letter = await drop('bk_a_letter');
  const loaf = await drop('ingred_bread_01');
  const bottles: string[] = [];
  while (temp < MAX_LITTER_PER_ACCOUNT) bottles.push(await drop('misc_com_bottle_01'));
  await drop('misc_com_bottle_01');
  await drop('misc_com_bottle_01');
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_ACCOUNT, 'the cap holds');
  assert.ok(sword in doc.placed, 'the sword is still there');
  assert.ok(purse in doc.placed, 'a heap of gold is worth what is in it');
  assert.ok(odd in doc.placed, 'nor what nobody can price');
  assert.ok(letter in doc.placed, 'nor a letter, which is worth nothing to a trader');
  assert.ok(loaf in doc.placed);
  assert.deepEqual(bottles.map((k) => k in doc.placed).indexOf(true), 2, 'the two oldest bottles went');
});

test('finding 2769: a gem with a soul in it is no empty gem when room is made', async (t) => {
  const { join: enter, cells } = await rig(t, { itemValues: { misc_soulgem_grand: 200, 'iron dagger': 250, misc_com_bottle_01: 1 } });
  const a = await enter('Ann');
  const doc = await cells.get('0,0');
  let temp = 0;
  const drop = async (recordId: string) => {
    const tempId = ++temp;
    a.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: '0,0', x: 1, y: 1, z: 0, rotZ: 0, count: 1 });
    return `n:${((await a.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId}`;
  };
  const filled = await drop('misc_soulgem_grand'), empty = await drop('misc_soulgem_grand');
  doc.placed[filled]!.state = { soul: 'golden saint' };
  while (temp < MAX_LITTER_PER_ACCOUNT) await drop('iron dagger');
  await drop('iron dagger');
  await drop('iron dagger');
  assert.ok(!(empty in doc.placed), 'the empty gem was the cheapest');
  assert.ok(filled in doc.placed, 'the filled one is worth more than any dagger');
});
