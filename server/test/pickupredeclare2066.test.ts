// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2066: another one of what was sold or put away, picked up from the world within the hour, was a redeclare
// (counted while the check only watches, refused and flagged under enforce).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { departures } from '../src/core/departures';
import { notePickup, spendPickup, PICKUP_MS, PICKUP_WORTH } from '../src/core/economy';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const BASKET = 'misc_com_basket_02';
type Row = { id: string; n: number };

for (const pickedUp of [true, false]) test(`finding 2066, on the server under enforce: a basket sold, ${pickedUp ? 'another picked up from the floor: kept' : 'and declared again with no pickup: refused as before'}`, async (t) => {
  const dataDir = tmpDataDir(t);
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 }, economy: { redeclareCheck: 'enforce' } } });
  t.after(async () => { await server.close(); departures.reset(); });
  server.world.contentRefId = (_cell, ref) => (ref.includes('4711') ? BASKET : undefined);
  const c = await TestClient.connect(server.port);
  const { welcome } = await c.joinAsNew('Seller');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }], isrc: 1 });
  const charId = String(welcome['characterId']);
  const held = async (): Promise<number> => {
    await new Promise((r) => setTimeout(r, 200)); await server.world.drain(); await server.flush();
    return ((readPlayerDoc(dataDir, charId) as { inventory?: Row[] } | undefined)?.inventory ?? []).filter((i) => i.id === BASKET).reduce((a, i) => a + i.n, 0);
  };
  assert.equal(await held(), 0);
  departures.depart({ charId } as Player, BASKET, 1); // sold a few minutes ago
  if (pickedUp) {
    c.sendEvent('ObjectTakeRequest', { opId: 1, cellKey: '0,0', itemId: BASKET, n: 1, ref: { __refnum: { index: 4711, contentFile: 1 } } } as never);
    assert.equal(((await c.waitEvent('ObjectTakeResult')).value as { ok: boolean }).ok, true);
  }
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: BASKET, n: 1 }], isrc: 1 });
  assert.equal(await held(), pickedUp ? 1 : 0);
});

test('finding 2066: a pickup explains its own kind, once, for a while, and not a treasure on the page\'s word alone', () => {
  const p = {} as Player;
  notePickup(p, BASKET, 1, false, 1_000);
  assert.equal(spendPickup(p, 'iron arrow', 1, 1, 1_000), 0, 'another kind');
  assert.equal(spendPickup(p, BASKET, 3, 4, 1_000), 1, 'as many as were picked up');
  assert.equal(spendPickup(p, BASKET, 1, 4, 1_000), 0, 'once');
  notePickup(p, 'daedric dai-katana', 1, false, 1_000);
  assert.equal(spendPickup(p, 'daedric dai-katana', 1, 50_000, 1_000), 0, 'the page alone says so');
  assert.equal(spendPickup(p, 'daedric dai-katana', 1, undefined, 1_000), 0, 'no known value');
  notePickup(p, 'daedric dai-katana', 1, true, 1_000);
  assert.equal(spendPickup(p, 'daedric dai-katana', 1, 50_000, 1_000), 1, 'the server knows the ref');
  notePickup(p, 'gem', 1_000, false, 1_000);
  assert.equal(spendPickup(p, 'gem', 1_000, 100, 1_000), PICKUP_WORTH / 100, 'worth so much and no more');
  notePickup(p, BASKET, 1, true, 1_000);
  assert.equal(spendPickup(p, BASKET, 1, 4, 1_000 + PICKUP_MS + 1), 0, 'too long ago');
});
