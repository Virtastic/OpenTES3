// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-981: the town respawn point stays outside the door. s995 on 833e1eaf: p1 came off the
// strider in -3,-3, into the Guild of Fighters, Drarayne Thelas' house and then her storage; the
// storage's cave rat wiped them and every respawn.sent named the storage itself (via
// settlement:balmora), so all three came back beside the rat and died again. Each interior they
// walked into had overwritten the town's outdoor point with its own arrival spot.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 0, doorLinkCheck: 'off' } },
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Ratcatcher');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Ratcatcher')!;
  me.joinedWorldAt = Date.now() - 60_000;
  const settlement = () => server.playerStore.getCached(me.charId)?.settlement;
  return { c, me, settlement };
}

test('OT3-981: a house, then its storage, keep the town\'s point outside the door they came in by', async (t) => {
  const { c, settlement } = await boot(t);
  c.sendCellChange('-3,-3', -21319, -18232, 1086); await pause(100);
  c.sendMove({ x: -21319, y: -18232, z: 1086 }); await pause(100);
  c.sendCellChange('Balmora, Guild of Fighters', 255, 242, 215); await pause(100);
  const outside = settlement();
  assert.equal(outside?.name, 'balmora');
  assert.equal(outside?.cellKey, '-3,-3', 'in from outdoors: outside the door');
  c.sendCellChange("Balmora, Drarayne Thelas' House", 57, -221, 128); await pause(100);
  c.sendCellChange("Balmora, Drarayne Thelas' Storage", 110, -30, 152); await pause(100);
  assert.deepEqual(settlement(), outside, 'house and storage: still outside the guild\'s door, never beside the rats');
});

test('OT3-981: with no outdoor point of that town the inside arrival stands; another town replaces it', async (t) => {
  const { c, settlement } = await boot(t);
  // Arrived inside (a ?start= or a login indoors): the inside spot, as before.
  c.sendCellChange("Balmora, Drarayne Thelas' House", 57, -221, 128); await pause(100);
  assert.equal(settlement()?.cellKey, "Balmora, Drarayne Thelas' House");
  c.sendCellChange("Balmora, Drarayne Thelas' Storage", 110, -30, 152); await pause(100);
  assert.equal(settlement()?.cellKey, "Balmora, Drarayne Thelas' Storage", 'an inside point is not an outdoor one: the newest stands');
  // Another town's interior straight from here (a Mark/Recall, a scripted move): that town now.
  c.sendCellChange('Vivec, Foreign Quarter Plaza', 0, 0, 0); await pause(100);
  assert.equal(settlement()?.name, 'vivec');
  assert.equal(settlement()?.cellKey, 'Vivec, Foreign Quarter Plaza');
});
