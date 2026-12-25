// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1230: Tarhiel stands on an unseen platform in the sky, which fallingScript takes away two
// seconds after somebody comes within 2,000 units of his journal, once. Nothing put it back: from his second time
// on he dropped as soon as the simulator had him, 7,000 units from anybody.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1';
const CELL = '-3,-8';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const HIM = 474443, PLATFORM = 476745;
const FAR: [number, number, number] = [-23000, -64000, 700], NEAR: [number, number, number] = [-16000, -58500, 700];
const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Body = Record<string, unknown>;

test('finding 1230: his platform is back when he is, and goes only when somebody is there to see him fall', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), '{}');
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true }, time: { scale: 0 } } });
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, ...FAR);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  // What the server says of itself (byId 0), not the echo of the peer's own word.
  const platform = () => peer.inbox.events.filter((e) => e.name === 'ObjectEnabled').map((e) => e.value as Body)
    .filter((b) => b['byId'] === 0 && JSON.stringify(b).includes(String(PLATFORM))).map((b) => b['enabled']);
  const join = async (name: string, at: [number, number, number]) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, ...at);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return c;
  };

  // His first fall, by the script.
  peer.sendEvent('ObjectEnabled', { ref: R(HIM), cellKey: CELL, enabled: true, script: 'fallingscript' });
  peer.sendEvent('ObjectEnabled', { ref: R(PLATFORM), cellKey: CELL, enabled: false, script: 'fallingscript' });
  peer.sendEvent('ActorDeath', { ref: R(HIM), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'agronian guy' });
  await settle(2_500);
  assert.deepEqual(platform(), [], 'nothing is put back while he lies there');

  // 72 hours on somebody comes into the cell, 8,000 units from the spot.
  server.api.world.advanceTime(73);
  const a = await join('Avis', FAR);
  await peer.waitUntil(() => platform().length > 0, 'the platform is put back');
  assert.deepEqual(platform(), [true]);
  await settle(4_500);
  assert.deepEqual(platform(), [true], 'and he stands on it while nobody is near');

  // They walk up to the spot.
  a.sendCellChange(CELL, ...NEAR);
  await peer.waitUntil(() => platform().length > 1, 'the platform goes when somebody is there');
  assert.deepEqual(platform(), [true, false]);
  await settle(4_500);
  assert.deepEqual(platform(), [true, false], 'once');
});
