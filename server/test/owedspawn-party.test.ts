// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 704: WHOSE KILL TARGET IS IT. What a party follower's script places stands in the
// LEADER's world (finding 120), and the target a quest still needs dead (finding 481, Ranes Ienith) was
// put down as owed to that world's character: the leader, who never asked for it. The follower, whose
// script places it only once, lost it when the leader left. The same for a friend whose own script asked
// within the five seconds in which one spawn serves the party: their doOnce was used up for nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-704', CELL = '0,0';
type Body = Record<string, unknown>;
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));

async function rig(t: test.TestContext) {
  const dataDir = tmpDataDir();
  const w = (f: string, v: unknown) => writeFileSync(pathJoin(dataDir, f), JSON.stringify(v));
  w('content-table.json', { storyActors: {} }); w('phase-refs.json', {});
  w('story-kills.json', { target_spawned: [{ quest: 'q_writ', index: 100 }] });
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const join = async (name: string, existing = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
    c.sendEvent('ChargenComplete', {}); // as every page past creation does (finding 1586)
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), `${name} arrived`);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    me.inChargen = false;
    return { c, me };
  };
  const party = async (leader: Awaited<ReturnType<typeof join>>, friend: Awaited<ReturnType<typeof join>>) => {
    assert.equal(server.social.partyInvite(leader.me, friend.me.accountKey), 'ok');
    assert.equal(server.social.partyAccept(friend.me, leader.me.accountKey), 'ok');
    await settle(400);
  };
  const asks = () => peer.inbox.events.filter((e) => e.name === 'QuestSpawn').map((e) => e.value as Body);
  let temp = 1;
  const ask = (x: Awaited<ReturnType<typeof join>>) => x.c.sendEvent('ObjectSpawnRequest',
    { tempId: temp++, recordId: 'target_spawned', cellKey: CELL, x: 10, y: 20, z: 30, rotZ: 0, count: 1, actor: true });
  /** The peer names the body it was asked for. */
  const name = async (forId: number) => {
    const tempId = 1000 + temp++;
    peer.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'target_spawned', cellKey: CELL, x: 10, y: 20, z: 30, rotZ: 0, count: 1, actor: true, forId });
    await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId);
  };
  return { server, peer, join, party, ask, asks, name };
}

test('finding 704: what a follower\'s script placed stays with the follower when the leader leaves, and is owed to them', async (t) => {
  const r = await rig(t);
  const lead = await r.join('Avis'), friend = await r.join('Brannoc');
  await r.party(lead, friend);
  r.ask(friend);
  await r.peer.waitUntil(() => r.asks().length === 1, 'the script\'s ask');
  await r.name(friend.me.id);
  const key = [...(r.server.world as unknown as { privateSpawns: Map<string, unknown> }).privateSpawns.keys()][0]!;
  r.peer.inbox.events.length = 0;
  lead.c.close();
  await settle(5000);
  assert.equal(r.peer.inbox.events.filter((e) => e.name === 'ObjectDelete').length, 0, 'their target is not taken away');
  assert.equal(r.server.world.refPresentFor(friend.me, CELL, key), true, 'and they still see it');
  assert.equal(r.asks().length, 0, 'nor doubled');
  const own = r.peer.inbox.events.filter((e) => e.name === 'AvatarOwn').map((e) => e.value as Body).filter((v) => v['id'] === friend.me.id);
  assert.deepEqual(own.map((v) => v['own']), [], 'their avatar goes on meeting it on the sim peer');
  friend.c.close();
  await r.peer.waitEvent('ObjectDelete');
  r.peer.inbox.events.length = 0;
  await r.join('Avis', true);
  await settle(5000);
  assert.equal(r.asks().length, 0, 'the leader never asked for one');
  const back = await r.join('Brannoc', true);
  await r.peer.waitUntil(() => r.asks().length > 0, 'the follower is owed it', 15_000);
  assert.equal(r.asks()[0]!['forId'], back.me.id);
});

test('finding 704: one body serves the party, and each friend whose script asked for it is owed it', async (t) => {
  const r = await rig(t);
  const lead = await r.join('Avis'), friend = await r.join('Brannoc');
  await r.party(lead, friend);
  r.ask(lead);
  await r.peer.waitUntil(() => r.asks().length === 1, 'the leader\'s ask');
  r.ask(friend);
  await r.name(lead.me.id);
  await settle(5000);
  assert.equal(r.asks().length, 1, 'one body for the two of them, however many are owed it');
  r.peer.inbox.events.length = 0;
  lead.c.close();
  await settle(5000);
  assert.deepEqual([r.peer.inbox.events.filter((e) => e.name === 'ObjectDelete').length, r.asks().length], [0, 0], 'it is the friend\'s now, as it stands (finding 2170)');
  friend.c.close();
  await r.peer.waitEvent('ObjectDelete');
  r.peer.inbox.events.length = 0;
  const back = await r.join('Brannoc', true);
  await r.peer.waitUntil(() => r.asks().length > 0, 'the friend is owed it too', 15_000);
  assert.equal(r.asks()[0]!['forId'], back.me.id);
});

test('finding 704: a world with spawns under two keys names both for its avatars', async (t) => {
  const r = await rig(t);
  const lead = await r.join('Avis'), friend = await r.join('Brannoc');
  await r.party(lead, friend);
  r.ask(friend);
  await r.peer.waitUntil(() => r.asks().length === 1, 'the script\'s ask');
  await r.name(friend.me.id);
  const spawns = (r.server.world as unknown as { privateSpawns: Map<string, unknown> }).privateSpawns;
  spawns.set('n:999999', { cellKey: CELL, charId: friend.me.charId, ownerId: friend.me.id, at: Date.now(), recordId: 'ambusher' });
  lead.c.close();
  await r.peer.waitUntil(() => r.peer.inbox.events.some((e) => e.name === 'AvatarOwn' && (e.value as Body)['id'] === friend.me.id
    && Array.isArray((e.value as Body)['own']) && ((e.value as Body)['own'] as string[]).length === 2), 'both keys', 10_000);
});
