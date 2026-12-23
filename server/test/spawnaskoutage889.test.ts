// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 889: AN ACTOR A SCRIPT PLACES WHILE THE SIM PEER IS DOWN STANDS ONCE IT IS BACK. hunterScript
// (BM_Ceremony2) places a Skaal hunter every 18 seconds and adds one to `huntercount`; it asks once. An ask
// made in an outage was refused and forgotten, and so was one the dying peer had not named yet: the count
// kept a hunter nobody could kill, and the stage waits for zero.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { onLog, type LogEntry } from '../src/log';

const CELL = 'solstheim, tombs of skaalara', PEER_PASS = 'peer-pass-889';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Ask = { recordId: string; cellKey: string; x: number; y: number; z: number; count: number; forId: number; private?: boolean; phase?: string };

async function world(t: test.TestContext) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 } } });
  t.after(() => server.close());
  const peerIn = async (name: string) => {
    const peer = await TestClient.simPeer(server.port, PEER_PASS, name);
    t.after(() => peer.close());
    peer.sendCellChange(CELL, 0, 0, 0);
    await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
    return peer;
  };
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const peer = await peerIn('simpeer-one');
  await a.joinAsNew('Avis');
  a.sendCellChange(CELL, 0, 0, 0);
  await a.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'arrived');
  const me = server.roster.inWorld().find((p) => p.name === 'Avis')!;
  me.inChargen = false;
  const ask = (recordId: string) => a.sendEvent('ObjectSpawnRequest', { tempId: 0, recordId, cellKey: CELL, x: 10, y: 20, z: 30, rotZ: 0, count: 1, actor: true });
  const asksOf = (p: TestClient) => p.inbox.events.filter((e) => e.name === 'QuestSpawn').map((e) => e.value as Ask);
  return { server, a, me, peer, peerIn, ask, asksOf };
}

test('finding 889: an actor a script asks for in an outage is placed by the next sim peer, once, for its character', async (t) => {
  const w = await world(t);
  // Not only once the outage is declared: from the moment nobody holds the cell.
  w.server.world.simOutage = () => false;
  w.server.world.simExpected = () => true;
  w.peer.close();
  await settle(400);
  w.ask('skaal_hunter');
  await settle();
  w.server.world.sweepPrivateSpawns(); // nobody to ask yet
  assert.equal(w.asksOf(w.a).length, 0, 'never the player\'s own engine');
  const next = await w.peerIn('simpeer-two');
  w.server.world.sweepPrivateSpawns();
  await settle();
  const got = w.asksOf(next);
  assert.equal(got.length, 1, 'the new peer is asked for the hunter the character\'s count already holds');
  assert.deepEqual({ ...got[0] }, { recordId: 'skaal_hunter', cellKey: CELL, x: 10, y: 20, z: 30, count: 1, forId: w.me.id, private: true, phase: `own:${w.me.charId}` });
  next.sendEvent('ObjectSpawnRequest', { tempId: 7, recordId: 'skaal_hunter', cellKey: CELL, x: 10, y: 20, z: 30, rotZ: 0, count: 1, actor: true, forId: w.me.id });
  await w.a.waitEvent('ObjectPlace', (v) => (v as { recordId?: string }).recordId === 'skaal_hunter');
  w.server.world.sweepPrivateSpawns();
  await settle();
  assert.equal(w.asksOf(next).length, 1, 'one ask, one hunter');
});

test('finding 889: and so is one the dying peer had been asked for and had not named', async (t) => {
  const w = await world(t);
  w.ask('skaal_hunter');
  await w.peer.waitEvent('QuestSpawn'); // taken out of the inbox
  w.server.world.sweepPrivateSpawns();
  await settle();
  assert.equal(w.asksOf(w.peer).length, 0, 'the peer that has the ask is not asked twice');
  w.peer.close();
  await settle(400);
  w.server.world.sweepPrivateSpawns();
  const next = await w.peerIn('simpeer-two');
  w.server.world.sweepPrivateSpawns();
  await settle();
  assert.deepEqual(w.asksOf(next).map((q) => [q.recordId, q.count]), [['skaal_hunter', 1]]);
});

test('finding 889: two friends in one party, both asking in the last moment of the outage: a hunter each, asked once', async (t) => {
  const w = await world(t);
  const b = await TestClient.connect(w.server.port);
  t.after(() => b.close());
  await b.joinAsNew('Brannoc');
  b.sendCellChange(CELL, 0, 0, 0);
  await b.waitUntil(() => w.server.roster.inWorld().some((p) => p.name === 'Brannoc' && p.cellKey === CELL), 'arrived');
  const friend = w.server.roster.inWorld().find((p) => p.name === 'Brannoc')!;
  friend.inChargen = false;
  assert.equal(w.server.social.partyInvite(w.me, friend.accountKey), 'ok');
  assert.equal(w.server.social.partyAccept(friend, w.me.accountKey), 'ok');
  await settle(400);
  w.server.world.countsForCharacter = (rec) => rec === 'skaal_hunter'; // each friend's own count (finding 637)
  w.server.world.simExpected = () => true;
  w.peer.close();
  await settle(400);
  const next = await TestClient.simPeer(w.server.port, PEER_PASS, 'simpeer-two'); // in the world, holding nothing yet
  t.after(() => next.close());
  const said: LogEntry[] = [], stop = onLog((e) => { said.push(e); });
  t.after(stop);
  w.ask('skaal_hunter');
  b.sendEvent('ObjectSpawnRequest', { tempId: 0, recordId: 'skaal_hunter', cellKey: CELL, x: 11, y: 21, z: 31, rotZ: 0, count: 1, actor: true });
  await settle();
  assert.equal(said.filter((e) => e.event === 'world.actor_spawn_unsimulated').length, 2, 'the log says that both asks came, and were kept');
  for (const c of [w.a, b]) {
    assert.equal(c.inbox.events.filter((e) => e.name === 'ObjectSpawnRefused').length, 1);
    assert.equal(w.asksOf(c).length, 0, 'never the page\'s own engine');
  }
  w.server.world.sweepPrivateSpawns(); // a pass before the cell has its holder
  next.sendCellChange(CELL, 0, 0, 0);
  await next.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  for (let i = 0; i < 3; i++) { w.server.world.sweepPrivateSpawns(); await settle(100); }
  assert.deepEqual(w.asksOf(next).map((q) => [q.recordId, q.count, q.forId]), [['skaal_hunter', 1, w.me.id], ['skaal_hunter', 1, friend.id]]);
});
