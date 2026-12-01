// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 finding 068: A COMPANION CARRIED OUT OF A CELL ITS HOLDER JUST LEFT. The sim peer's avatar
// walks out of a house and the house is revoked at once (nobody else inside); the companion crosses
// on the avatar's landing, a frame later, so its ActorCellChange names the house under the epoch the
// peer no longer holds. It was dropped (actor.dropped): the world kept the companion filed in the
// house, every client kept its copy there and dropped its street poses (s1337, s1338). The cell's
// last holder may say an actor left it for DEPART_GRACE_MS after the revoke, while nobody holds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { Authority, type AuthoritySenders } from '../src/core/authority';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-068';
const FOLLOWER = { __refnum: { index: 77, contentFile: 0 } };
const HOUSE = 'seyda neen, census and excise warehouse';
const HOMES: Record<string, string> = { 'c:77:0': '0,0' };
type Grant = { cellKey: string; epoch: number };
type Row = { x: number; y: number; z: number; rotZ: number };
type State = { cellKey: string; away?: Record<string, Row & { cell: string }>; visitors?: Record<string, Row & { from: string }> };

test('finding 068: Authority.recentlyHeld is the last holder, its epoch, within the grace, while nobody holds the cell', async () => {
  let now = 1_000;
  const sent: string[] = [];
  const a = new Authority({
    grant: (id: number, ck: string, epoch: number) => { sent.push(`grant ${id} ${ck} ${epoch}`); },
    info: () => {}, revoke: (id: number, ck: string) => { sent.push(`revoke ${id} ${ck}`); },
    foldOverrides: async () => {}, loadOverrides: async () => ({ actors: [] }),
  } satisfies AuthoritySenders, { now: () => now, review: false });
  await a.onEnter(1, HOUSE);
  const epoch = a.currentEpoch(HOUSE)!;
  assert.equal(a.recentlyHeld(HOUSE, 1, epoch, 3000), false, 'still held: the ordinary check covers it');
  await a.onLeave(1, HOUSE, true);
  assert.equal(a.holderOf(HOUSE), undefined);
  assert.equal(a.recentlyHeld(HOUSE, 1, epoch, 3000), true, 'just revoked');
  assert.equal(a.recentlyHeld(HOUSE, 2, epoch, 3000), false, 'another connection');
  assert.equal(a.recentlyHeld(HOUSE, 1, epoch - 1, 3000), false, 'an older epoch');
  now += 3001;
  assert.equal(a.recentlyHeld(HOUSE, 1, epoch, 3000), false, 'past the grace');
  now -= 3001;
  await a.onEnter(1, HOUSE);
  assert.equal(a.recentlyHeld(HOUSE, 1, epoch, 3000), false, 're-granted (a new epoch): the old one is stale');
  a.stop();
});

test('finding 068: the companion the peer carries out of the house it just left is filed home', async (t) => {
  const { onLog } = await import('../src/log');
  const late: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'actor.cellchange_after_revoke') late.push(e as never); }));
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } } });
  server.world.contentRefCell = (k) => HOMES[k];
  server.world.contentActorCell = (k) => HOMES[k]; // c5bd1c0c3: an actor's home comes from actor-homes.json
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  const grantOf = async (ck: string) => (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === ck)).value as Grant;
  const stateOf = async (ck: string) => {
    peer.inbox.events.length = 0;
    peer.sendEvent('ResyncRequest', { cellKey: ck });
    return (await peer.waitEvent('WorldCellState', (v) => (v as State).cellKey === ck)).value as State;
  };
  const settle = () => new Promise((r) => setTimeout(r, 200));

  peer.sendCellChange('0,0', 0, 0, 0);
  const street = await grantOf('0,0');
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch: street.epoch, ref: FOLLOWER, toCellKey: HOUSE, x: 10, y: 20, z: 30 });
  await settle();
  peer.inbox.events.length = 0;
  peer.sendCellChange(HOUSE, 0, 0, 0);
  const house = await grantOf(HOUSE);
  assert.ok((await stateOf(HOUSE)).visitors?.['c:77:0'], 'indoors: the house names its visitor');

  // The avatar walks out first: the house is revoked. The companion lands a frame later.
  peer.inbox.events.length = 0;
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityRevoke', (v) => (v as { cellKey: string }).cellKey === HOUSE);
  peer.sendEvent('ActorCellChange', { cellKey: HOUSE, epoch: house.epoch, ref: FOLLOWER, toCellKey: '0,0', x: 4000, y: 4000, z: 10 });
  await settle();
  assert.equal(late.length, 1, 'taken from the house\'s last holder');
  assert.equal((await stateOf(HOUSE)).visitors, undefined, 'the house names no visitor');
  assert.equal((await stateOf('0,0')).away, undefined, '...and the street nobody away');

  // An epoch the house never had is dropped as before (the grace is Authority's unit test above).
  const dropped: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'actor.dropped') dropped.push(e as never); }));
  peer.sendEvent('ActorCellChange', { cellKey: HOUSE, epoch: house.epoch + 1000, ref: FOLLOWER, toCellKey: '0,0', x: 1, y: 1, z: 1 });
  await settle();
  assert.equal(late.length, 1, 'not taken');
  assert.equal(dropped.length, 1, JSON.stringify(dropped));
});
