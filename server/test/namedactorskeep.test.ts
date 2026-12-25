// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 445: A CELL THE SIM PEER LETS GO KEEPS ITS CREATURES. The peer drops a room the
// moment its last player leaves and a street's ring after two minutes indoors, and its engine keeps
// every creature of an unloaded cell (as the retail game does). The server deleted their names
// anyway: back in a dungeon room the peer streamed creatures no client had (unseen, and hostile);
// outdoors the delete reached the peer, so the list rolled again and what was killed stood alive.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import type { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const ROOM = 'old mournhold: bazaar sewers';
type Row = { netId: number; recordId: string };
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

const worldOf = (server: RunningServer, id: number): WorldState =>
  (server.roster.inWorld().find((p) => p.id === id)!.peer as unknown as { ctx: { world: WorldState } }).ctx.world;

let peers = 0;
async function world(t: { after(fn: () => unknown): void }, dataDir = tmpDataDir()) {
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 600 }, time: { scale: 0 } } as never });
  let open = true;
  const close = async () => { if (open) { open = false; await server.close(); } };
  t.after(close);
  const newPeer = async () => {
    const peer = await TestClient.simPeer(server.port, PEER_PASS, `Peer${++peers}`);
    t.after(() => peer.close());
    return peer;
  };
  const hold = async (peer: TestClient, cellKey = ROOM) => {
    peer.inbox.events.length = 0;
    peer.sendCellChange(cellKey, 0, 0, 0);
    return ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === cellKey)).value as { epoch: number }).epoch;
  };
  const spawn = async (peer: TestClient, recordId: string, tempId: number, cellKey = ROOM) => {
    peer.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
    return ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
  };
  const visit = async (name: string, cellKey = ROOM) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(cellKey, 0, 0, 0);
    const st = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cellKey)).value as { placed: Row[]; deaths: string[] };
    return { c, nets: st.placed.map((p) => p.netId).sort((a, b) => a - b), deaths: st.deaths };
  };
  const deleted = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ObjectDelete').map((e) => (e.value as { net: number }).net);
  return { server, close, newPeer, hold, spawn, visit, deleted, dataDir };
}

test('445: a room the peer let go and took again still names its creatures, the killed one dead', async (t) => {
  const w = await world(t);
  const peer = await w.newPeer();
  const epoch = await w.hold(peer);
  const ghost = await w.spawn(peer, 'ancestor_ghost', 1);
  const archer = await w.spawn(peer, 'skeleton archer', 2);
  peer.sendEvent('ActorDeath', { net: archer, cellKey: ROOM, epoch, deathNo: 1, killedRecordId: 'skeleton archer', lev: true });
  await settle();
  peer.sendCellChange('old mournhold: palace sewers', 0, 0, 0); // the last player went next door
  await settle();
  assert.deepEqual(w.deleted(peer), [], 'the peer still has both bodies: it is told to delete neither');
  await w.hold(peer);
  const v = await w.visit('Back');
  assert.deepEqual(v.nets, [ghost, archer], 'both are named under the ids the peer streams them by');
  assert.deepEqual(v.deaths, [`n:${archer}`], 'and the one killed lies dead');
});

test('445: a peer that is gone takes its creatures with it, in the cells it had let go too', async (t) => {
  const w = await world(t);
  const peer = await w.newPeer();
  const epoch = await w.hold(peer);
  const dead = await w.spawn(peer, 'ancestor_ghost', 1);
  await w.spawn(peer, 'ancestor_ghost', 2);
  peer.sendEvent('ActorDeath', { net: dead, cellKey: ROOM, epoch, deathNo: 1, killedRecordId: 'ancestor_ghost', lev: true });
  peer.sendCellChange('elsewhere', 0, 0, 0);
  await settle();
  peer.close();
  await peer.closed;
  const next = await w.newPeer(); // a restarted engine: it rolls the room's lists itself
  await w.hold(next);
  const rolled = await w.spawn(next, 'ancestor_ghost', 1);
  const v = await w.visit('After');
  assert.deepEqual(v.nets, [rolled], 'only what the engine that simulates the room has');
  assert.deepEqual(v.deaths, [], 'no death row for a body nobody has');
});

test('445: the creatures of the last process are not handed to the engine of this one', async (t) => {
  const dataDir = tmpDataDir();
  const a = await world(t, dataDir);
  const peer = await a.newPeer();
  await a.hold(peer);
  await a.spawn(peer, 'ancestor_ghost', 1);
  peer.sendCellChange('elsewhere', 0, 0, 0);
  await settle();
  await a.close();
  const b = await world(t, dataDir);
  const next = await b.newPeer();
  await b.hold(next);
  const rolled = await b.spawn(next, 'ancestor_ghost', 1);
  assert.deepEqual((await b.visit('Deployed')).nets, [rolled]);
});

test('445: a private spawn swept from a room the peer let go is removed on the peer as well', async (t) => {
  const w = await world(t);
  const peer = await w.newPeer();
  await w.hold(peer);
  const net = await w.spawn(peer, 'db_assassin1b', 1);
  const state = worldOf(w.server, peer.playerId);
  const doc = await (state as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, { owner?: unknown }> }> } }).cells.get(ROOM);
  doc.placed[`n:${net}`]!.owner = { charId: 'sleeper', at: Date.now() };
  peer.sendEvent('ResyncRequest', { cellKey: ROOM }); // the row is registered with the sweep
  await peer.waitEvent('WorldCellState', (v) => (v as { placed: unknown[] }).placed.length === 1);
  await w.hold(peer, 'elsewhere');
  state.sweepPrivateSpawns('sleeper');
  await settle();
  assert.deepEqual((await w.visit('Later')).nets, [], 'swept with its character gone');
  assert.deepEqual(w.deleted(peer), [net], 'and the body goes too: unnamed, it would wait there, unseen and hostile');
});
