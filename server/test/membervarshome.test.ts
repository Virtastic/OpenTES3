// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 046: AN ACTOR'S SCRIPT LOCALS GO WITH IT. Its locals are filed under the cell it
// stood in when they were written (the shared row for the peer's writes, the character's own row
// for theirs), and every cell state replays a row onto its ref wherever the actor stands
// (objects.lua WorldCellState.memberVars). A follower whose script state changed after it walked
// indoors kept the street's older row, and the street's next state wound its script back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-046';
const FOLLOWER = { __refnum: { index: 77, contentFile: 0 } };
const KEY = 'c:77:0';
type CellState = { cellKey: string; memberVars?: Record<string, Record<string, number>> };

test('finding 046: a follower that walks into another cell takes its script locals with it, shared and per character', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  const settle = () => new Promise((r) => setTimeout(r, 250));

  const player = await TestClient.connect(server.port);
  t.after(() => player.close());
  await player.joinAsNew('Friend');
  await player.waitEvent('PlayerList');
  player.sendCellChange('0,0', 0, 0, 0);
  await player.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === '0,0');

  // On the street: the follower's own script sets a local (the peer's write, the shared row), and
  // the character's dialogue sets another (their own row).
  peer.sendEvent('MemberVarUpdate', { ref: FOLLOWER as never, cellKey: '0,0', name: 'state', value: 3 });
  player.sendEvent('MemberVarUpdate', { ref: FOLLOWER as never, cellKey: '0,0', name: 'companion', value: 1 });
  await settle();

  // It walks into 1,0 (the holder's ActorCellChange).
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch, ref: FOLLOWER, toCellKey: '1,0', x: 8300, y: 120, z: 5 });
  await settle();

  // The player comes back to the street from afar: the states of both cells.
  player.sendCellChange('40,0', 0, 0, 0);
  await player.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === '40,0');
  player.inbox.events.length = 0;
  player.sendCellChange('0,0', 0, 0, 0);
  const states = new Map<string, CellState>();
  for (const ck of ['0,0', '1,0']) {
    states.set(ck, (await player.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === ck)).value as CellState);
  }
  const street = states.get('0,0')!.memberVars?.[KEY];
  const there = states.get('1,0')!.memberVars?.[KEY];
  assert.equal(street, undefined, `the street no longer replays the follower's locals (it would wind them back): ${JSON.stringify(street)}`);
  assert.deepEqual(there, { state: 3, companion: 1 }, `the cell it walked into replays both, the shared one and the character's own: ${JSON.stringify(there)}`);
});
