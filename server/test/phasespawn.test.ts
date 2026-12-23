// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-805: a summon the sim peer's engine made for a phase-tagged actor (Almalexia [kA] casting
// Summon Fabricant in Sotha Sil's dome, s718) inherits the summoner's phases (actors.lua) and the
// naming request carries them. The server shows it to the viewers of those phases only: the
// ObjectPlace, a cell (re)load, and its actor events. A naming with no phases (every unphased
// cell, every untagged summoner) is shared as before.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { spawnPhasesOf } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-805';
const CELL = '0,0';
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));

async function rig(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, id: playerId };
  };
  const a = await join('Ann'); // in her private fight: phase kA
  const b = await join('Ben'); // no quest: the base phase
  const annChar = server.roster.inWorld().find((p) => p.name === 'Ann')!.charId;
  server.world.playerPhaseKey = (charId) => (charId === annChar ? 'kA' : undefined);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  return { server, a, b, peer };
}

const summon = { tempId: 0, actor: true, recordId: 'fabricant_summon', cellKey: CELL, x: 10, y: 0, z: 0, rotZ: 0, count: 1 };
const placesOf = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ObjectPlace').map((e) => (e.value as { netId: number }).netId);

test('OT3-805: a summon named with its summoner\'s phases reaches only the viewers of those phases', async (t) => {
  const { a, b, peer } = await rig(t);
  a.c.inbox.events.length = b.c.inbox.events.length = 0;
  peer.sendEvent('ObjectSpawnRequest', { ...summon, tempId: 811, phases: ['kA'] });
  const netId = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 811)).value as { netId: number }).netId;
  await a.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === netId);
  await settle();
  assert.deepEqual(placesOf(b.c), [], 'the base-phase bystander is not shown A\'s fight\'s summon');

  // ...nor on a cell (re)load; A's load lists it, without the phases on the wire.
  b.c.inbox.events.length = 0;
  b.c.sendEvent('ResyncRequest', { cellKey: CELL });
  const sb = (await b.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { placed: { netId: number }[] };
  assert.equal(sb.placed.filter((p) => p.netId === netId).length, 0, 'not in B\'s cell state');
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ResyncRequest', { cellKey: CELL });
  const sa = (await a.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { placed: { netId: number; phases?: unknown }[] };
  const mine = sa.placed.filter((p) => p.netId === netId);
  assert.equal(mine.length, 1, 'in A\'s cell state');
  assert.equal(mine[0]!.phases, undefined, 'the phases stay server-side');
});

test('OT3-805: a summon named without phases (an untagged summoner) is shared as before', async (t) => {
  const { a, b, peer } = await rig(t);
  a.c.inbox.events.length = b.c.inbox.events.length = 0;
  peer.sendEvent('ObjectSpawnRequest', { ...summon, tempId: 812 });
  const netId = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 812)).value as { netId: number }).netId;
  await a.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === netId);
  await b.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === netId);
});

test('OT3-805: a summon tagged base reaches the base phase and not kA', async (t) => {
  const { a, b, peer } = await rig(t);
  a.c.inbox.events.length = b.c.inbox.events.length = 0;
  peer.sendEvent('ObjectSpawnRequest', { ...summon, tempId: 813, phases: ['base'] });
  const netId = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 813)).value as { netId: number }).netId;
  await b.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === netId);
  await settle();
  assert.deepEqual(placesOf(a.c), [], 'A, in kA, is not shown it');
});

test('OT3-805: spawnPhasesOf reads a bounded, sorted, de-duplicated list of keys', () => {
  const list = (xs: unknown[]) => new Map(xs.map((x, i) => [i + 1, x])) as never;
  const body = (v: unknown) => new Map([['phases', v]]) as never;
  assert.equal(spawnPhasesOf(new Map() as never), undefined);
  assert.equal(spawnPhasesOf(body(list([]))), undefined);
  assert.equal(spawnPhasesOf(body('kA')), undefined, 'not a list');
  assert.deepEqual(spawnPhasesOf(body(list(['kB', 'kA', 'kB', 7]))), ['kA', 'kB']);
  assert.equal(spawnPhasesOf(body(list(Array.from({ length: 300 }, (_, i) => `k${i}`)))), undefined, 'too many: every phase');
  assert.equal(spawnPhasesOf(body(list(Array.from({ length: 200 }, (_, i) => `k${i}`))))?.length, 200, 'finding 1876: a crowd of 200 worlds');
});
