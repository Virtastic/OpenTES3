// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-981: the town respawn point stays outside the door. s995 on 833e1eaf: p1 came off the
// strider in -3,-3, into the Guild of Fighters, Drarayne Thelas' house and then her storage; the
// storage's cave rat wiped them and every respawn.sent named the storage itself (via
// settlement:balmora), so all three came back beside the rat and died again. Each interior they
// walked into had overwritten the town's outdoor point with its own arrival spot.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot(t: test.TestContext, links?: Record<string, string[]>, rules: object = {}) {
  const prev = process.env.OMW_PHASE_TABLES;
  if (links) {
    const tables = join(tmpDataDir(), 'phase-tables');
    mkdirSync(tables, { recursive: true });
    writeFileSync(join(tables, 'door-links.json'), JSON.stringify({ links, travel: [] }));
    process.env.OMW_PHASE_TABLES = tables;
  }
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 0, doorLinkCheck: 'off' }, rules: rules as never },
  });
  if (links) { if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev; }
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Ratcatcher');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Ratcatcher')!;
  me.joinedWorldAt = Date.now() - 60_000;
  const settlement = () => server.playerStore.getCached(me.charId)?.settlement;
  return { server, c, me, settlement };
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

// OT3-2072 (finding 801): the doors of the content say whether the outdoor spot is that town's.
const DOORS = {
  '-3,-3': ['balmora, guild of mages', 'balmora, guild of fighters'],
  'balmora, guild of mages': ['-3,-3'], 'balmora, guild of fighters': ['-3,-3'],
  '2,4': ['ghostgate, tower of dusk'], 'ghostgate, tower of dusk': ['2,4'],
  'mournhold, royal palace: courtyard': ['mournhold, plaza brindisi dorom'],
  'mournhold, plaza brindisi dorom': ['mournhold, royal palace: courtyard'],
};

test('finding 801: a Recall, an invite or a Follow from the wilds into a town building never makes the wilds that town\'s respawn point', async (t) => {
  const { c, me, settlement } = await boot(t, DOORS);
  c.sendCellChange('10,10', 83000, 83000, 500); await pause(100);
  c.sendMove({ x: 83000, y: 83000, z: 500 }); await pause(100);
  c.sendCellChange('Balmora, Guild of Mages', 10, 20, 30); await pause(100); // no door joins the two
  assert.deepEqual(settlement(), { name: 'balmora', cellKey: 'Balmora, Guild of Mages', x: 10, y: 20, z: 30 }, 'where they arrived, in the town');
  assert.notEqual(me.lastOutside?.x, 83000, 'nor is it the outdoor side of a shrine in there');
  // Mournhold has no outdoors at all.
  c.sendCellChange('10,10', 83000, 83000, 500); await pause(100);
  c.sendCellChange('Mournhold, Royal Palace: Courtyard', 1, 2, 3); await pause(100);
  assert.equal(settlement()?.cellKey, 'Mournhold, Royal Palace: Courtyard');
});

test('finding 801: the town\'s own door still records the doorstep, also from just over a cell border, and a building the table does not know is believed', async (t) => {
  const { c, settlement } = await boot(t, DOORS);
  c.sendCellChange('-3,-3', -21319, -18232, 1086); await pause(100);
  c.sendCellChange('Balmora, Guild of Fighters', 255, 242, 215); await pause(100);
  assert.equal(settlement()?.cellKey, '-3,-3');
  c.sendCellChange('1,4', 16380, 36000, 900); await pause(100); // the gate's door is a few steps off, in 2,4
  c.sendCellChange('Ghostgate, Tower of Dusk', 0, 0, 0); await pause(100);
  assert.equal(settlement()?.cellKey, '1,4');
  c.sendCellChange('5,5', 45000, 45000, 100); await pause(100);
  c.sendCellChange('Vivec, A Modded Shop', 0, 0, 0); await pause(100);
  assert.equal(settlement()?.cellKey, '5,5', 'mod content: as before');
});

test('finding 801: a point saved wrong before (Balmora at the login placeholder 0,0) is neither used nor kept', async (t) => {
  const { server, c, me, settlement } = await boot(t, DOORS,
    { respawnDelaySeconds: 0, respawnCellKey: '-2,-9', respawnX: -11000, respawnY: -71000, respawnZ: 120 });
  c.sendCellChange('10,10', 83000, 83000, 500); await pause(100);
  const save = (cellKey: string) => server.playerStore.update(me.charId, (doc) => { doc.settlement = { name: 'balmora', cellKey, x: 1, y: 2, z: 3 }; });
  save('0,0');
  c.sendEvent('PlayerDeath', { n: 1 });
  const up = await c.waitEvent('PlayerResurrect', () => true, 3000);
  assert.equal((up.value as { cellKey: string }).cellKey, '-2,-9', 'the next choice, never the wilds at 0,0');
  c.sendCellChange('Balmora, Guild of Mages', 10, 20, 30); await pause(100);
  assert.equal(settlement()?.cellKey, 'Balmora, Guild of Mages', 'the wrong point is replaced');
  // Negative control: a doorstep that is Balmora's is used.
  save('-3,-3');
  c.inbox.events.length = 0;
  c.sendEvent('PlayerDeath', { n: 2 });
  const home = await c.waitEvent('PlayerResurrect', () => true, 3000);
  assert.equal((home.value as { cellKey: string }).cellKey, '-3,-3');
});
