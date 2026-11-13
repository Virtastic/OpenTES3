// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-366: a trap disarmed or sprung is shared world state: persisted on the cell doc, relayed
// to the cell once, replayed in WorldCellState.traps, and forgotten with a deleted placed ref.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStore, emptyCellDoc } from '../src/persist/cellstore';
import { cellStateBody } from '../src/core/worldstate';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CHEST = { __refnum: { index: 4242, contentFile: 0 } };

test('ObjectTrap is persisted, relayed once to the cell and replayed on resync (OT3-366)', async (t) => {
  const dataDir = tmpDataDir();
  const server: RunningServer = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId: aId } = await a.joinAsNew('Prober');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('WorldCellState');
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Looker');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitEvent('WorldCellState');

  a.sendEvent('ObjectTrap', { ref: CHEST, cellKey: '0,0' });
  assert.deepEqual((await b.waitEvent('ObjectTrap')).value, { ref: CHEST, cellKey: '0,0', byId: aId });
  b.sendEvent('ObjectTrap', { ref: CHEST, cellKey: '0,0' }); // the same removal from a second client
  a.sendEvent('ChatSend', { text: 'trap-fence' });
  await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'trap-fence');
  assert.equal(a.inbox.events.filter((e) => e.name === 'ObjectTrap').length, 1, 'a repeated removal was relayed again');

  b.inbox.events.length = 0;
  b.sendEvent('ResyncRequest', { cellKey: '0,0' });
  const state = (await b.waitEvent('WorldCellState')).value as { traps?: Record<string, boolean> };
  assert.deepEqual(state.traps, { 'c:4242:0': true });

  await server.flush();
  assert.deepEqual((await new CellStore(dataDir).get('0,0')).traps, { 'c:4242:0': true }, 'the removal is not on disk');
});

test('a cell without a removed trap sends no traps section (OT3-366)', () => {
  const body = cellStateBody('0,0', emptyCellDoc(), [], false);
  assert.equal('traps' in body, false);
  const doc = emptyCellDoc();
  doc.traps = { 'c:1:0': true };
  assert.deepEqual(cellStateBody('0,0', doc, [], false)['traps'], { 'c:1:0': true });
});
