// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 902 (live 2026-12-21, Arrille's): a sale the server refused (a quest item) goes
// back into the pack, and that return was logged as an item from nowhere against an honest player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { itemSources, PENDING_MS } from '../src/core/itemsource';

test('finding 902: a refused sale put back into the pack is not an unexplained increase', async (t) => {
  itemSources.reset();
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 } } });
  t.after(() => server.close());
  const world = server.world as unknown as { binding: { isBound(id: string): boolean } };
  const bound = world.binding.isBound.bind(world.binding);
  world.binding.isBound = (id) => id === 'bk_seydaneentaxrecord' || bound(id);
  const REF = { __refnum: { index: 60, contentFile: 0 } };
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Seller');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  const pack = async (n: number) => {
    c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }, ...(n ? [{ id: 'bk_seydaneentaxrecord', n }] : [])] });
    await new Promise((r) => setTimeout(r, 200));
  };
  await pack(1);
  c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 500 });
  await c.waitEvent('ContainerState');
  const sell = async (opId: number) => {
    c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId, op: 'put', itemId: 'bk_seydaneentaxrecord', n: 1 });
    const r = (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
    assert.deepEqual([r.ok, r.reason], [false, 'bound']);
  };
  await sell(1);
  await pack(0); // sold here...
  await pack(1); // ...refused, and back
  itemSources.sweep(Date.now() + PENDING_MS + 1000);
  assert.equal(itemSources.worst().length, 0, 'the returned record read unexplained');
  // It vouches for no more than was held.
  await sell(2);
  await pack(4);
  itemSources.sweep(Date.now() + PENDING_MS + 1000);
  assert.equal(itemSources.worst().length, 1, 'three more from nowhere still show');
});
