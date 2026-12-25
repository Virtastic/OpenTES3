// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2078: THE SERVER'S CLOCK IS SET BACK WHILE SOMEBODY WALKS. How far a player may have come is reckoned
// from a spot with a time on it; that time was in the future then, so for as long as the clock had been set back a
// walker was pulled back to one spot, and a page that had been in some rooms was let into no other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const real = Date.now;
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
type T = { after: (fn: () => unknown) => void };
const world = async (t: T, limits: object, name: string) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: limits as never } });
  t.after(() => { Date.now = real; return server.close(); });
  const c = await TestClient.connect(server.port);
  await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  return { server, c, id: server.api.players().find((p) => p.name === name)!.id };
};
const settled = async (c: TestClient): Promise<void> => { c.sendJson({ t: 'SessionPing', clientTime: 1 }); await c.waitJson('SessionPong'); };

test('a walker keeps walking', async (t) => {
  const { server, c, id } = await world(t, { clientAuthority: true }, 'Walker');
  c.sendCellChange('0,0', 0, 0, 0);
  let x = 0;
  const walk = async (steps: number): Promise<void> => {
    for (let i = 0; i < steps; i++) { c.sendMove({ x: x += 300, y: 0, z: 0 }); await pause(50); }
    await settled(c);
  };
  await walk(12);
  assert.equal(server.roster.get(id)?.pose?.x, x, 'at this pace nobody is held');
  Date.now = () => real() - 30_000;
  await walk(24);
  assert.equal(server.roster.get(id)?.pose?.x, x, 'and not after the clock was set back');
  assert.equal(c.inbox.stateBatches.length, 0, 'nor pulled back');
  c.close();
});

test('the rooms of the last ten seconds are not the rooms of an hour', async (t) => {
  const { server, c, id } = await world(t, { cellLoadsPer10s: 4, cellLoadKickAfter: 3 }, 'Visitor');
  const enter = async (room: string): Promise<string | undefined> => { c.sendCellChange(room, 0, 0, 0); await settled(c); return server.api.cellOfPlayer?.(id); };
  await enter('0,0');
  for (const r of ['Room 1', 'Room 2', 'Room 3']) assert.equal(await enter(r), r);
  Date.now = () => real() - 3_600_000;
  assert.equal(await enter('Room 4'), 'Room 4');
  Date.now = () => real() - 3_600_000 + 60_000; // a minute later
  for (const r of ['Room 5', 'Room 6', 'Room 7']) assert.equal(await enter(r), r);
  assert.notEqual(await enter('Room 8'), undefined);
  c.close();
});

test('the cap holds as before when the clock runs on', async (t) => {
  const { c, server, id } = await world(t, { cellLoadsPer10s: 3, cellLoadKickAfter: 100 }, 'Churner');
  for (const r of ['0,0', 'Room 1', 'Room 2', 'Room 3', 'Room 4', 'Room 5']) { c.sendCellChange(r, 0, 0, 0); await settled(c); }
  assert.notEqual(server.api.cellOfPlayer?.(id), 'Room 5');
  c.close();
});
