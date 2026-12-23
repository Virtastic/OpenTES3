// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 890: YOUR HUNTER KILLED WITHOUT YOU. A hunter a friend's script placed stands in the party's world
// and fights whoever is there. Its death comes off its own friend's count alone (finding 637); killed while
// that friend was logged out, or by somebody who had left the party, it came off nobody's, and the friend's
// `huntercount` waited for a hunter that was dead (BM_Ceremony2 50, BM_BearHunt2 30).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { WorldState } from '../src/core/worldstate';

const CELL = 'solstheim, tombs of skaalara', PEER_PASS = 'peer-pass-890';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Row = { netId: number; recordId: string };

async function hunt(t: test.TestContext) {
  const dir = tmpDataDir();
  const w = (f: string, v: unknown) => writeFileSync(pathJoin(dir, f), JSON.stringify(v));
  w('content-table.json', {}); w('phase-refs.json', {});
  w('script-classes.json', {
    hunterscript: { run: 'client', analysis: { globalsRead: ['huntercount'], globalsWritten: ['huntercount'] } },
    hunter2script: { run: 'client', attachedTo: ['skaal_hunter'], analysis: { onDeath: true, globalsRead: ['huntercount'], globalsWritten: ['huntercount'] } },
  });
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const enter = async (c: TestClient, name: string) => {
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    me.inChargen = false;
    me.lastActivityAt = Date.now();
    return me;
  };
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendEvent('ChargenComplete', {}); // as every page past creation does (finding 1586)
    return { c, me: await enter(c, name) };
  };
  const a = await join('Avis'), b = await join('Brannoc');
  assert.equal(server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  await settle(400);
  const rows = async () => Object.values((await (server.world as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, Row> }> } }).cells.get(CELL)).placed);
  // B's script places a hunter; the peer builds and names it.
  b.c.sendEvent('ObjectSpawnRequest', { tempId: 0, recordId: 'skaal_hunter', cellKey: CELL, x: 11, y: 22, z: 33, rotZ: 0, count: 1, actor: true });
  await peer.waitEvent('QuestSpawn');
  peer.sendEvent('ObjectSpawnRequest', { tempId: 100, recordId: 'skaal_hunter', cellKey: CELL, x: 11, y: 22, z: 33, rotZ: 0, count: 1, actor: true, forId: b.me.id });
  await settle();
  const [hunter] = await rows();
  assert.ok(hunter);
  const killByA = async () => {
    peer.sendEvent('ActorDeath', { net: hunter.netId, cellKey: CELL, epoch: (grant.value as { epoch: number }).epoch, deathNo: 1, killedRecordId: 'skaal_hunter', killerPlayerId: a.me.id, hitters: [a.me.id] });
    await settle();
  };
  const onDeaths = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ActorOnDeath').length;
  return { server, peer, a, b, hunter, rows, killByA, onDeaths, enter };
}

test('finding 890: a friend\'s hunter killed while they were logged out stands again for them when they are back', async (t) => {
  const h = await hunt(t);
  h.b.c.close();
  await settle(600);
  await h.killByA();
  assert.equal(h.onDeaths(h.a.c), 0, 'it is not on A\'s count');
  h.server.world.sweepPrivateSpawns();
  await settle();
  assert.equal(h.peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length, 0, 'nobody to stand for yet');
  const again = await TestClient.connect(h.server.port);
  t.after(() => again.close());
  await again.joinExisting('Brannoc');
  const me = await h.enter(again, 'Brannoc');
  await settle();
  h.server.world.sweepPrivateSpawns();
  const ask = (await h.peer.waitEvent('QuestSpawn', undefined, 3000)).value as { recordId: string; forId: number; x: number; y: number; z: number; private?: boolean };
  assert.deepEqual([ask.recordId, ask.forId, ask.x, ask.y, ask.z, ask.private], ['skaal_hunter', me.id, 11, 22, 33, true]);
  assert.deepEqual(await h.rows(), [], 'and the dead one is gone');
  h.server.world.sweepPrivateSpawns();
  await settle();
  assert.equal(h.peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length, 0, 'once');
});

test('finding 890: killed by somebody who has left the party, it still comes off its owner\'s count', async (t) => {
  const h = await hunt(t);
  h.server.social.partyLeave(h.a.me.accountKey);
  await settle(400);
  await h.killByA();
  assert.deepEqual([h.onDeaths(h.a.c), h.onDeaths(h.b.c)], [0, 1]);
});

for (const counted of [false, true]) test(`finding 1555: the werewolf kills a hunter and the page closes ${counted ? 'after the count: it is gone' : 'before the script has counted it: it stands again'}`, async (t) => {
  const was = WorldState.UNSENT_MS;
  WorldState.UNSENT_MS = 0;
  t.after(() => { WorldState.UNSENT_MS = was; });
  const h = await hunt(t);
  await h.killByA(); // together: it is on B's count, whose script placed it
  assert.equal(h.onDeaths(h.b.c), 1);
  if (counted) { h.b.c.sendEvent('GlobalVarUpdate', { name: 'huntercount', value: -1 }); await settle(); }
  assert.equal(h.peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length, 0);
  h.b.c.close();
  await settle(1500);
  const again = await TestClient.connect(h.server.port);
  t.after(() => again.close());
  await again.joinExisting('Brannoc');
  const me = await h.enter(again, 'Brannoc');
  await settle();
  for (let i = 0; i < 3; i++) { h.server.world.sweepPrivateSpawns(); await settle(400); } // one pass takes the dead one away, the next asks
  const asks = h.peer.inbox.events.filter((e) => e.name === 'QuestSpawn').map((e) => e.value as { recordId: string; forId: number });
  assert.deepEqual(asks.map((x) => [x.recordId, x.forId]), counted ? [] : [['skaal_hunter', me.id]]);
});

test('finding 1555: the page had counted it, and only its next session could say so: nothing stands again', async (t) => {
  const was = WorldState.UNSENT_MS;
  t.after(() => { WorldState.UNSENT_MS = was; });
  const h = await hunt(t);
  await h.killByA();
  h.b.c.close();
  await settle(1500);
  const again = await TestClient.connect(h.server.port);
  t.after(() => again.close());
  await again.joinExisting('Brannoc');
  await h.enter(again, 'Brannoc');
  const asks = () => h.peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length;
  for (let i = 0; i < 3; i++) { h.server.world.sweepPrivateSpawns(); await settle(300); }
  assert.equal(asks(), 0, 'the outbox may still have it');
  again.sendEvent('GlobalVarUpdate', { name: 'huntercount', value: -1 }); // no table of defaults here: it moved by one from 0
  await settle();
  WorldState.UNSENT_MS = 0;
  for (let i = 0; i < 3; i++) { h.server.world.sweepPrivateSpawns(); await settle(300); }
  assert.equal(asks(), 0);
});
