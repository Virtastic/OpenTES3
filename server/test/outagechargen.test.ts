// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-322 (L2): one character in chargen no longer lifts the outage holds for a whole cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('during an outage, a chargen player in the cell lifts the hold only for their own claims', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  server.world.simOutage = () => true;
  const cell = 'Seyda Neen';
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cell), 'arrived');
    return { c, p: server.roster.inWorld().find((p) => p.name === name)! };
  };
  const a = await join('Outsider');
  const b = await join('Newbie');
  b.p.inChargen = true;
  a.p.inChargen = false;
  const holder = server.world.holderOf(cell);
  if (holder !== undefined) { t.skip('a client holds this cell in the default config: the hold path is not reached'); return; }
  a.c.sendEvent('ObjectSpawnRequest', { tempId: 901, recordId: 'cliff racer', cellKey: cell, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
  const refused = await a.c.waitEvent('ObjectSpawnRefused', (v) => (v as { tempId?: number }).tempId === 901, 3000);
  assert.equal((refused.value as { reason?: string }).reason, 'unsimulated', 'the outsider\'s claim waits for the peer');
  b.c.sendEvent('ObjectSpawnRequest', { tempId: 902, recordId: 'chargen boat guard', cellKey: cell, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
  await sleep(400);
  assert.ok(!b.c.inbox.events.some((e) => e.name === 'ObjectSpawnRefused' && (e.value as { tempId?: number }).tempId === 902),
    'the chargen player\'s own claim is not held (the escort walk)');
  // OT3-278: and it goes to the chargen player's OWN engine (its private view), never the shared world.
  await b.c.waitEvent('QuestSpawn', (v) => (v as { recordId?: string }).recordId === 'chargen boat guard', 3000);
});
