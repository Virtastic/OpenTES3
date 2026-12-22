// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 049: A COPY AWAY FROM HOME THAT NO CELL STATE FILES IS HOME AGAIN -- except a
// phase's own move. A client now sends home a content actor it has away from home when the state of
// its home cell or of the cell it stands in names no away/visitor row for it (actors.lua
// homeUnlessFiled). An escort's walk is a phase COPY's crossing (OT3-271): its viewers' clients
// carry their one object across, and the server files it as that phase's fact, never as a shared
// row. So the relay of a variant's ActorCellChange says `phased`, and the client never sends that
// copy home on a state's silence; the shared crossing's relay does not say it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { BASE_PHASE } from '../src/phase/peertags';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const FOLLOWER = { __refnum: { index: 77, contentFile: 0 } };
const KEY = 'c:77:0';
const ROOM = "Seyda Neen, Arrille's Tradehouse";

async function setup(t: { after: (fn: () => unknown) => void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } } as never,
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Bob');
  await c.waitEvent('PlayerList');
  c.sendCellChange('-2,-9', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('-2,-9', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '-2,-9')).value as { epoch: number }).epoch;
  peer.sendActorMoveBatch(epoch, [{ ref: { index: 77, contentFile: 0 },
    pose: { x: 10, y: 10, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }]);
  return { server, c, peer, epoch };
}

test('a phase copy\'s crossing reaches its viewers marked phased', async (t) => {
  const { server, c, peer, epoch } = await setup(t);
  // Bob sees the street in the base phase (no tables): a copy in that phase is his.
  assert.equal(server.world.variants.request('-2,-9', KEY, BASE_PHASE).ok, true);
  peer.sendEvent('ActorCellChange', { cellKey: '-2,-9', epoch, ref: FOLLOWER, vphase: BASE_PHASE, toCellKey: ROOM, x: 1, y: 2, z: 3 });
  const got = (await c.waitEvent('ActorCellChange')).value as Record<string, unknown>;
  assert.equal(got['toCellKey'], ROOM);
  assert.equal(got['vphase'], undefined, 'the viewer gets the original, without the variant\'s name');
  assert.equal(got['phased'], true, 'the viewer is told the move is its phase\'s (never sent home on a state\'s silence)');
});

test('a shared crossing\'s relay is not marked phased', async (t) => {
  const { c, peer, epoch } = await setup(t);
  peer.sendEvent('ActorCellChange', { cellKey: '-2,-9', epoch, ref: FOLLOWER, toCellKey: ROOM, x: 1, y: 2, z: 3 });
  const got = (await c.waitEvent('ActorCellChange')).value as Record<string, unknown>;
  assert.equal(got['toCellKey'], ROOM);
  assert.equal(got['phased'], undefined);
});
