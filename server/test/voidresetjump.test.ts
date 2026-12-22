// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (docs/sp-with-friends/154): A FALL INTO THE VOID IS NOT A TELEPORT CHEAT. An interior
// player who drops below the cell's lowest reference is reset by the engine (Scene::playerMoved)
// to the destination of a door that leads into the cell, as a lone teleport with nothing the
// server saw behind it. More than 1024 u from where they fell, the same-cell jump check (#361)
// refused it: the player was handed back the spot in the void.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { refusals } from '../src/core/refusals';
import { voidResetExplains, VOID_RESETS_PER_MIN } from '../src/net/connection';

const CELL = 'Arkngthand, Hall of Centrifuge';
const ENTRY = { x: -1568, y: 3456, z: 320 }; // a door destination into it (Morrowind.esm)
const VOID = { x: 1400, y: 1200, z: -1900 }; // fallen through the floor, far from the entry

async function boot(t: { after(fn: () => unknown): void }): Promise<RunningServer> {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 240 } },
  });
  t.after(() => server.close());
  return server;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jumps = (name: string) => refusals.recent(name.toLowerCase()).filter((e) => e.check === 'same_cell_jump').length;

async function fallen(server: RunningServer, name: string) {
  const c = await TestClient.connect(server.port);
  const w = await c.joinAsNew(name);
  c.sendCellChange(CELL, VOID.x, VOID.y, VOID.z + 1500);
  await c.waitEvent('PlayerCellChange');
  const me = server.roster.get(w.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  me.pose = { ...(me.pose ?? { yaw: 0 }), x: VOID.x, y: VOID.y, z: VOID.z } as typeof me.pose;
  me.lastDeclared = { x: VOID.x, y: VOID.y, z: VOID.z, at: Date.now() - 200 };
  return { c, me };
}

test('a void reset onto the entry of the interior is accepted', async (t) => {
  const server = await boot(t);
  const { c, me } = await fallen(server, 'Faller');
  t.after(() => c.close());
  c.sendEvent('PlayerCellChange', { cellKey: CELL, ...ENTRY, alone: true });
  await wait(300);
  assert.equal(jumps('Faller'), 0, 'the void reset was refused as a teleport');
  assert.deepEqual([me.pose?.x, me.pose?.y], [ENTRY.x, ENTRY.y], 'the player was handed back the spot in the void');
});

test('not lone, or not on an entry, or downward: still refused', async (t) => {
  const server = await boot(t);
  const { c, me } = await fallen(server, 'Cheat');
  t.after(() => c.close());
  c.sendEvent('PlayerCellChange', { cellKey: CELL, ...ENTRY }); // no alone
  await wait(300);
  assert.equal(jumps('Cheat'), 1);
  me.lastDeclared = { x: VOID.x, y: VOID.y, z: VOID.z, at: Date.now() - 200 };
  c.sendEvent('PlayerCellChange', { cellKey: CELL, x: ENTRY.x + 900, y: ENTRY.y, z: ENTRY.z, alone: true }); // off any entry
  await wait(300);
  assert.equal(jumps('Cheat'), 2);
  assert.deepEqual([me.pose?.x, me.pose?.y], [VOID.x, VOID.y]);
});

test('voidResetExplains: lone, up, onto an entry of this interior, rate-capped', () => {
  const now = Date.now();
  assert.equal(voidResetExplains(CELL, ENTRY.x, ENTRY.y, ENTRY.z, true, -1900, [], now), true);
  assert.equal(voidResetExplains(CELL.toUpperCase(), ENTRY.x, ENTRY.y, ENTRY.z, true, -1900, [], now), true);
  assert.equal(voidResetExplains(CELL, ENTRY.x, ENTRY.y, ENTRY.z, true, 900, [], now), false, 'a reset goes up');
  assert.equal(voidResetExplains(CELL, ENTRY.x, ENTRY.y, ENTRY.z, false, -1900, [], now), false);
  assert.equal(voidResetExplains(CELL, ENTRY.x, ENTRY.y, ENTRY.z, true, undefined, [], now), false);
  assert.equal(voidResetExplains('Some Mod Cell', 0, 0, 0, true, -1900, [], now), false);
  assert.equal(voidResetExplains('-2,-9', -10204, -71510, 328, true, -1900, [], now), false, 'an exterior has no void reset');
  const recent: number[] = [];
  for (let i = 0; i < VOID_RESETS_PER_MIN; i++) assert.equal(voidResetExplains(CELL, ENTRY.x, ENTRY.y, ENTRY.z, true, -1900, recent, now), true);
  assert.equal(voidResetExplains(CELL, ENTRY.x, ENTRY.y, ENTRY.z, true, -1900, recent, now), false);
});
