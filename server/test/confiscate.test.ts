// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-475: confiscated goods go to the character's own view of the evidence chest, in a cell
// they are not in; nobody else's view and the shared row stay empty.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStore } from '../src/persist/cellstore';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CHEST = { __refnum: { index: 5150, contentFile: 0 } };
const PRISON = 'vivec, hlaalu prison cells';

test('Confiscated files the goods under the thief\'s own view of the evidence chest (OT3-475)', async (t) => {
  const dataDir = tmpDataDir();
  const server: RunningServer = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Thief');
  await a.waitEvent('PlayerList');
  a.sendCellChange('-3,-9', 0, 0, 0);
  await a.waitEvent('WorldCellState');
  const charId = server.roster.get(playerId)!.charId;

  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'misc_dwrv_goblet00', n: 2 });
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'misc_dwrv_goblet00', n: 1 });
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: 'ingred_moon_sugar_01', n: 5 });
  a.sendEvent('Confiscated', { ref: CHEST, cellKey: PRISON, itemId: '', n: 1 }); // junk
  await a.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'Confiscated').catch(() => undefined);
  await server.flush();
  const cont = (await new CellStore(dataDir).get(PRISON)).containers['c:5150:0'];
  assert.ok(cont, 'no evidence chest row');
  assert.deepEqual(cont.items, [], 'the shared roll stays empty');
  assert.deepEqual(cont.views?.[charId]?.items, [{ id: 'misc_dwrv_goblet00', n: 3 }, { id: 'ingred_moon_sugar_01', n: 5 }]);
  assert.equal(Object.keys(cont.views ?? {}).length, 1, 'nobody else has a view');
});
