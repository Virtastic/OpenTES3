// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 656, the other half: a content object is moved by the simulator's scripts only (OT3-509),
// but the rule asked who HOLDS the cell, and in the seconds after a login nobody does. There a player's
// move of a door or a crate was stored and shown to everyone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

test('finding 656: where a simulator is expected, no player moves what the game files placed', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Mallory');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const moved = async (index: number, expected: boolean) => {
    server.world.simExpected = () => expected;
    c.sendEvent('ObjectMove', { ref: { __refnum: { index, contentFile: 0 } }, cellKey: '0,0', x: 10, y: 10, z: -90, rotZ: 0 });
    await new Promise((r) => setTimeout(r, 200));
    return (server.world as unknown as { cells: CellStore }).cells.getCached('0,0')?.moved[`c:${index}:0`];
  };
  assert.equal(server.world.holderOf('0,0'), undefined);
  assert.equal(await moved(5, true), undefined, 'the crate stays where it is');
  assert.ok(await moved(6, false), 'a world with no simulator at all (tests, tools) is as before');
});
