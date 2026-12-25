// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 410: A GRACEFUL RESTART KEEPS WHERE THE NPCs STAND NOW. The sim peer snapshots
// each held cell every 5 s, and close() SIGKILLed it (simPeers.stopAll) before anything asked for
// a fresh one, so every deploy folded a snapshot up to 5 s old: an NPC that had walked, fled or
// been knocked across the room since stood back where it was. close() now asks every sim peer for
// a fresh snapshot of the cells it holds (SimFreeze, the handover's request, actors.lua
// MP_SimFreeze) and waits for them under a short deadline before the peer is stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-410';
const GUARD = { __refnum: { index: 12, contentFile: 0 } };
type Grant = { cellKey: string; epoch: number; snapshot: { actors?: { x?: number }[] } };

test('finding 410: close() asks the sim peer for a fresh snapshot before stopping it', async (t) => {
  const dataDir = tmpDataDir();
  const cfg = { requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } } };
  let server = await startServer(cfg);
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  const grantOf = async (p: TestClient, ck: string) =>
    (await p.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === ck)).value as Grant;

  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = (await grantOf(peer, '0,0')).epoch;
  // The last periodic snapshot: the guard at x=100.
  peer.sendEvent('ActorSnapshot', { cellKey: '0,0', epoch, actors: [{ ref: GUARD, x: 100, y: 100, z: 0, dead: false }] });
  await new Promise((r) => setTimeout(r, 200));
  // He walks to x=900; the peer answers a SimFreeze with where he stands now.
  const answered = peer.waitEvent('SimFreeze', (v) => {
    const cells = (v as { cells?: string[] }).cells ?? [];
    return cells.includes('0,0');
  }, 3000).then(() => {
    peer.sendEvent('ActorSnapshot', { cellKey: '0,0', epoch, actors: [{ ref: GUARD, x: 900, y: 100, z: 0, dead: false }] });
    return true;
  }, () => false);
  await server.close();
  const asked = await answered;
  peer.close();
  assert.equal(asked, true, 'close() sent SimFreeze for the held cell');

  server = await startServer(cfg);
  t.after(() => server.close());
  const peer2 = await TestClient.simPeer(server.port, PEER_PASS, 'Peer2');
  t.after(() => peer2.close());
  peer2.sendCellChange('0,0', 0, 0, 0);
  const g = await grantOf(peer2, '0,0');
  assert.equal(g.snapshot.actors?.[0]?.x, 900, `the restart folds the fresh pose: ${JSON.stringify(g.snapshot)}`);
});

test('finding 410: a peer that never answers costs at most the deadline', async () => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } } });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === '0,0');
  const t0 = Date.now();
  await server.close();
  peer.close();
  assert.ok(Date.now() - t0 < 5000, `close took ${Date.now() - t0} ms`);
});
