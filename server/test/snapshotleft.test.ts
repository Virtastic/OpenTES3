// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 045: A CELL'S SNAPSHOT NAMES ONLY THE ACTORS STILL IN IT. The holder's 5 s
// ActorSnapshot of a cell is handed to the next grant of that cell, which teleports each entry's
// actor to its pose wherever the actor stands now (actors.lua MP_ActorAuthorityGrant resolves the
// ref, not the cell). A follower that went indoors with its player was still in the street's last
// snapshot, folded when the street emptied: the next grant of the street (a friend walking by, the
// player coming back out, a peer restart) pulled it out of the house.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-045';
const FOLLOWER = { __refnum: { index: 77, contentFile: 0 } };
const GUARD = { __refnum: { index: 12, contentFile: 0 } };
const HOUSE = "seyda neen, arrille's tradehouse";
type Grant = { cellKey: string; epoch: number; snapshot: { actors?: { ref?: { __refnum: { index: number } } }[] } };
const indexes = (g: Grant) => (g.snapshot.actors ?? []).map((a) => a.ref?.__refnum.index);

test('finding 045: an actor that walks out of a cell is gone from that cell\'s snapshot, live and folded', async (t) => {
  const dataDir = tmpDataDir();
  const cfg = { requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } } };
  let server = await startServer(cfg);
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  const grantOf = async (p: TestClient, ck: string) =>
    (await p.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === ck)).value as Grant;

  peer.sendCellChange('0,0', 0, 0, 0);
  let epoch = (await grantOf(peer, '0,0')).epoch;
  // The street's snapshot: a guard at his post and the follower beside its player.
  const snap = () => peer.sendEvent('ActorSnapshot', { cellKey: '0,0', epoch, actors: [
    { ref: GUARD, x: 100, y: 100, z: 0, dead: false },
    { ref: FOLLOWER, x: 4000, y: 4000, z: 10, dead: false },
  ] });
  snap();
  // The street empties (folded into its doc), and is held again: the doc's snapshot is the live one.
  peer.sendCellChange('40,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityRevoke', (v) => (v as { cellKey: string }).cellKey === '0,0');
  peer.inbox.events.length = 0;
  peer.sendCellChange('0,0', 0, 0, 0);
  const again = await grantOf(peer, '0,0');
  epoch = again.epoch;
  assert.deepEqual(indexes(again), [12, 77], 'the fold carries both (the follower was in the street then)');

  // The follower goes through the door with its player (the holder's ActorCellChange) before the
  // next 5 s snapshot of the street.
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch, ref: FOLLOWER, toCellKey: HOUSE, x: 0, y: 0, z: 0 });
  await new Promise((r) => setTimeout(r, 200));

  // The street empties and is granted again (a friend walking by).
  peer.sendCellChange('40,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityRevoke', (v) => (v as { cellKey: string }).cellKey === '0,0');
  peer.inbox.events.length = 0;
  peer.sendCellChange('0,0', 0, 0, 0);
  const live = await grantOf(peer, '0,0');
  assert.deepEqual(indexes(live), [12], `the street's grant no longer puts the follower back on the street: ${JSON.stringify(live.snapshot)}`);

  // And the copy in the doc, after a restart.
  peer.close();
  await peer.closed;
  await server.close();
  server = await startServer(cfg);
  const peer2 = await TestClient.simPeer(server.port, PEER_PASS, 'Peer2');
  t.after(() => peer2.close());
  peer2.sendCellChange('0,0', 0, 0, 0);
  const restarted = await grantOf(peer2, '0,0');
  assert.deepEqual(indexes(restarted), [12], `nor the street's doc after a restart: ${JSON.stringify(restarted.snapshot)}`);
});
