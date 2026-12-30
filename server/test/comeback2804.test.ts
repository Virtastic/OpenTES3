// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2804 and 2805: THE DEAD STOOD UP WHERE THE SAME THING KILLED THEM AGAIN.
// 2804: outside a town door, a vampire by day, a character every guard kills on sight, or one whose enemy waits a few steps off;
//       [rules] respawnInside puts them behind that door. Off: as before.
// 2805: Mournhold is rooms only: the last room was the place of the return, also when they died in it (the plaza under attack).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { loadConfig } from '../src/config';
import { outsideKills, townReturn, withRoomBefore, type TownPoint } from '../src/core/comeback';
import { TestClient, tmpDataDir } from './helpers';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DOOR = { cellKey: '-3,-3', x: -21319, y: -18232, z: 1086 };
const GUILD = { cellKey: 'Balmora, Guild of Mages', x: 10, y: 20, z: 30 };
const FAR = { cellKey: '10,10', x: 83000, y: 83000, z: 500 };
type Pt = typeof DOOR;

async function boot(t: test.TestContext, respawnInside: boolean) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 0, doorLinkCheck: 'off' }, rules: { respawnDelaySeconds: 0, ...(respawnInside ? { respawnInside } : {}) } as never },
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Ratcatcher');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Ratcatcher')!;
  me.joinedWorldAt = Date.now() - 60_000;
  let n = 0;
  const go = async (p: Pt) => { c.sendCellChange(p.cellKey, p.x, p.y, p.z); await pause(80); c.sendMove({ x: p.x, y: p.y, z: p.z }); await pause(80); };
  const dies = async (): Promise<Pt> => {
    c.inbox.events.length = 0;
    c.sendEvent('PlayerDeath', { n: ++n });
    const { cellKey, x, y, z } = (await c.waitEvent('PlayerResurrect', () => true, 3000)).value as Pt;
    return { cellKey, x, y, z };
  };
  return { server, c, me, go, dies, settlement: () => server.playerStore.getCached(me.charId)?.settlement };
}

test('finding 2804: a vampire who dies by day comes back behind the door, and the door stays the town\'s point', async (t) => {
  const { server, me, go, dies, settlement } = await boot(t, true); // the world starts at nine in the morning
  await go(DOOR); await go(GUILD); await go(FAR);
  assert.deepEqual(await dies(), DOOR, 'anybody else: outside the door, as before');
  server.playerStore.update(me.charId, (doc) => { doc.globals = { ...doc.globals, PCVampire: 1 }; });
  await go(FAR);
  assert.deepEqual(await dies(), GUILD);
  await go(GUILD); // the arrival of the respawn
  assert.equal(settlement()?.cellKey, DOOR.cellKey);
  assert.deepEqual([settlement()?.x, settlement()?.y], [DOOR.x, DOOR.y], 'never the spot in the wilds where they died');
  assert.deepEqual(await dies(), DOOR, 'they died behind that door: not there again');
});

test('finding 2804: whoever the guards kill on sight, and whoever fell beside the door; and nothing of it with the rule off', async (t) => {
  const on = await boot(t, true);
  await on.go(DOOR); await on.go(GUILD); await on.go(FAR);
  on.me.bounty = 4999;
  assert.deepEqual(await on.dies(), DOOR, 'they would arrest: one can pay');
  on.me.bounty = 5000;
  assert.deepEqual(await on.dies(), GUILD);
  on.me.bounty = 0;
  const beside = { ...DOOR, x: DOOR.x + 1500 };
  await on.go(beside);
  assert.deepEqual(await on.dies(), GUILD, 'the enemy stands 1500 from the door');
  await on.go(GUILD);
  assert.equal(on.settlement()?.x, DOOR.x, 'the door, not the spot 1500 from it where they fell');

  const off = await boot(t, false);
  await off.go(DOOR); await off.go(GUILD); await off.go(beside);
  off.me.bounty = 9000;
  assert.deepEqual(await off.dies(), DOOR);
  assert.equal(loadConfig(tmpDataDir()).rules.respawnInside, false, 'and off is what ships');
});

test('finding 2805: who dies in the last room of Mournhold comes back in the one before it, and not in the first again after that', async (t) => {
  const { go, dies, settlement } = await boot(t, false);
  const bazaar = { cellKey: 'Mournhold, Great Bazaar', x: 1, y: 2, z: 3 }, plaza = { cellKey: 'Mournhold, Plaza Brindisi Dorom', x: 40, y: 50, z: 60 };
  await go(bazaar);
  assert.deepEqual(await dies(), bazaar, 'no other room known: where they are');
  await go(plaza);
  assert.deepEqual(await dies(), bazaar, 'out of the plaza and its fabricants');
  await go(bazaar);
  assert.deepEqual(settlement(), { name: 'mournhold', ...bazaar }, 'the plaza is no room to come back to');
  await go(plaza); await go(FAR);
  assert.deepEqual(await dies(), plaza, 'a death anywhere else: the last room, as before');
});

test('findings 2804, 2805: the choice itself', () => {
  const at = (hour: number, over = {}) => outsideKills({ vampire: true, hour, ...over });
  assert.deepEqual([4.9, 5, 12, 19.9, 20, 23, 29, 36].map((h) => at(h)), [undefined, 'sun', 'sun', 'sun', undefined, undefined, 'sun', 'sun']);
  assert.equal(at(12, { vampire: false }), undefined);
  assert.equal(at(0, { vampire: false, bounty: 5000 }), 'guards');
  const town: TownPoint = { name: 'balmora', ...DOOR, inside: GUILD };
  assert.deepEqual(townReturn(town, { ...DOOR, x: DOOR.x + 3500 }, undefined, true).at, DOOR, 'far enough');
  assert.deepEqual(townReturn(town, { cellKey: 'Balmora, Lucky Lockup', x: DOOR.x, y: DOOR.y, z: 0 }, undefined, true).at, DOOR, 'a room has other coordinates');
  assert.deepEqual(townReturn({ name: 'balmora', ...DOOR }, DOOR, 'sun', true).at, DOOR, 'a point kept before this: nothing known behind the door');
  assert.deepEqual(withRoomBefore({ name: 'vivec', ...GUILD }, town), { name: 'vivec', ...GUILD }, 'another town, or a point outdoors, is no room before');
  const high = { name: 'mournhold temple', cellKey: 'Mournhold Temple: High Chapel', x: 1, y: 1, z: 1 }, yard = { cellKey: 'Mournhold, Temple Courtyard', x: 2, y: 2, z: 2 };
  assert.deepEqual(withRoomBefore(high, { name: 'mournhold', ...yard }).before, yard, 'the temple and the city are one town');
  assert.deepEqual(withRoomBefore({ ...high, x: 9 }, { ...high, before: yard }).before, yard, 'a login in the same room keeps what was known');
});
