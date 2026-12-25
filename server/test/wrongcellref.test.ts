// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 650: AN OBJECT MESSAGE THAT NAMES THE WRONG CELL. A spawned object (a drop, an
// actor the peer placed) belongs to the cell doc that holds it, and "only its placer may touch it"
// was asked of the cell the SENDER named: a net id that cell does not hold read as "already gone,
// nothing left to grief" and was let through. Clients resolve a net id wherever it stands, so any
// player could remove, move, lock or hide anybody's drop, and a quest's spawned actor, on every
// screen around by naming a neighbouring cell; and a row stored for an id nobody has been given
// yet hid that later object for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-650';
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
type Ctx = { after(fn: () => unknown): void };

async function rig(t: Ctx) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0');
    return c;
  };
  const drop = async (c: TestClient, tempId: number) => {
    c.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'misc_com_bottle_01', cellKey: '0,0', x: 1, y: 1, z: 0, rotZ: 0, count: 1 });
    return ((await c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
  };
  const cells = (server.world as unknown as { cells: CellStore }).cells;
  return { server, join, drop, cells };
}
const TOUCH = ['ObjectDelete', 'ObjectMove', 'ObjectLock', 'ObjectEnabled'];

test('finding 650: naming a neighbouring cell does not let a player touch somebody else\'s drop', async (t) => {
  const { join, drop, cells } = await rig(t);
  const a = await join('Ann');
  const b = await join('Bea');
  const net = await drop(a, 7);
  await b.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === net);
  a.inbox.events.length = 0;
  b.sendEvent('ObjectDelete', { net, cellKey: '1,0' });
  b.sendEvent('ObjectMove', { net, cellKey: '1,0', x: 5, y: 5, z: -900, rotZ: 0 });
  b.sendEvent('ObjectLock', { net, cellKey: '1,0', lockLevel: 100 });
  b.sendEvent('ObjectEnabled', { net, cellKey: '1,0', enabled: false });
  await settle();
  assert.deepEqual(a.inbox.events.filter((e) => TOUCH.includes(e.name)).map((e) => e.name), [], 'nobody hears of it');
  const doc = cells.getCached('1,0');
  assert.deepEqual([doc?.moved, doc?.locks, doc?.enabled ?? {}], [{}, {}, {}], 'and nothing is stored for it');
});

test('finding 650: nothing is stored for an object nobody has placed yet, and the placer still owns their drop', async (t) => {
  const { join, drop, cells } = await rig(t);
  const a = await join('Ann');
  const b = await join('Bea');
  const net = await drop(a, 8);
  for (let i = 1; i <= 5; i++) {
    b.sendEvent('ObjectEnabled', { net: net + i, cellKey: '0,0', enabled: false });
    b.sendEvent('ObjectLock', { net: net + i, cellKey: '0,0', lockLevel: 100 });
    b.sendEvent('ObjectMove', { net: net + i, cellKey: '0,0', x: 0, y: 0, z: -900, rotZ: 0 });
  }
  await settle();
  const next = await drop(a, 9);
  assert.ok(next > net && next <= net + 5, 'the next drop gets one of the ids named above');
  const doc = cells.getCached('0,0')!;
  assert.deepEqual([doc.moved, doc.locks, doc.enabled ?? {}], [{}, {}, {}], 'no row waited for it');
  // Its placer still locks and hides it.
  a.sendEvent('ObjectLock', { net: next, cellKey: '0,0', lockLevel: 40 });
  await b.waitEvent('ObjectLock', (v) => (v as { net?: number }).net === next);
  a.sendEvent('ObjectEnabled', { net: next, cellKey: '0,0', enabled: false });
  await b.waitEvent('ObjectEnabled', (v) => (v as { net?: number }).net === next);
});
