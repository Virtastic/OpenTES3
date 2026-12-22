// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 048: A CONTENT ACTOR AWAY FROM ITS HOME CELL IS WHERE THE WORLD FILED IT. Every
// engine loads a content actor at its placement. A companion its player took indoors was known only
// to the house's snapshot, which the peer applied only while the companion's home street was
// loaded there; after a peer restart (every deploy) it stood on its spot at home, alive if it had
// died indoors, and a friend's client that was not there when it crossed never heard at all. Now
// the home doc names where it went (awayActors), the house's doc where it came from (visitors),
// both reach the cell states, and each grant entry of an actor away from home names its home.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { snapshotWithHomes } from '../src/core/authority';
import { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-048';
const FOLLOWER = { __refnum: { index: 77, contentFile: 0 } };
const GUARD = { __refnum: { index: 12, contentFile: 0 } };
const HOUSE = "seyda neen, arrille's tradehouse";
const HOMES: Record<string, string> = { 'c:77:0': '0,0', 'c:12:0': '0,0' };
type Entry = { ref?: { __refnum: { index: number } }; home?: string; dead?: boolean };
type Grant = { cellKey: string; epoch: number; snapshot: { actors?: Entry[] } };
type Row = { x: number; y: number; z: number; rotZ: number };
type State = { cellKey: string; away?: Record<string, Row & { cell: string }>; visitors?: Record<string, Row & { from: string }> };

test('finding 048: snapshotWithHomes names the home of each content entry away from it, and only those', () => {
  const snap = { actors: [{ ref: GUARD, x: 1, y: 1, z: 1 }, { ref: FOLLOWER, x: 2, y: 2, z: 2 }, { net: 5, x: 3, y: 3, z: 3 }] };
  const homeOf = (k: string) => (k === 'c:77:0' ? '0,0' : k === 'c:12:0' ? HOUSE.toUpperCase() : undefined);
  const out = snapshotWithHomes(snap, HOUSE, homeOf) as { actors: Entry[] };
  assert.equal(out.actors[0]!.home, undefined, 'at home (any case): no home');
  assert.equal(out.actors[1]!.home, '0,0');
  assert.equal((out.actors[2] as { home?: string }).home, undefined, 'a runtime actor has no content home');
  assert.equal(snapshotWithHomes(snap, '0,0', () => '0,0'), snap, 'none away: the same object');
  assert.equal(snapshotWithHomes(snap, '0,0', undefined), snap, 'no content table: untouched');
});

test('finding 048: a companion away from home is filed under both cells, reaches the grant and the cell states, and survives a restart', async (t) => {
  const dataDir = tmpDataDir();
  const cfg = { requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } } };
  let server = await startServer(cfg);
  server.world.contentActorCell = (k) => HOMES[k];
  t.after(() => server.close());
  let peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  const grantOf = async (p: TestClient, ck: string) =>
    (await p.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === ck)).value as Grant;
  const stateOf = async (p: TestClient, ck: string) => {
    p.inbox.events.length = 0;
    p.sendEvent('ResyncRequest', { cellKey: ck });
    return (await p.waitEvent('WorldCellState', (v) => (v as State).cellKey === ck)).value as State;
  };

  peer.sendCellChange('0,0', 0, 0, 0);
  const street = await grantOf(peer, '0,0');
  assert.equal((await stateOf(peer, '0,0')).away, undefined, 'nobody away: the street\'s state has no `away`');
  // The companion goes through the door with its player.
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch: street.epoch, ref: FOLLOWER, toCellKey: HOUSE, x: 10, y: 20, z: 30 });
  await new Promise((r) => setTimeout(r, 200));
  peer.sendCellChange(HOUSE, 0, 0, 0);
  const house = await grantOf(peer, HOUSE);
  // It dies indoors; the house's snapshot has its body.
  peer.sendEvent('ActorSnapshot', { cellKey: HOUSE, epoch: house.epoch, actors: [{ ref: FOLLOWER, x: 15, y: 25, z: 30, dead: true, hp: 0 }] });
  await new Promise((r) => setTimeout(r, 200));

  const inHouse = await stateOf(peer, HOUSE);
  assert.deepEqual(inHouse.visitors?.['c:77:0'], { from: '0,0', x: 10, y: 20, z: 30, rotZ: 0 }, `the house names its visitor: ${JSON.stringify(inHouse.visitors)}`);
  assert.equal(inHouse.away, undefined);

  // A restart (a deploy). The fresh peer is granted the house first: the entry says where home is.
  peer.close();
  await peer.closed;
  await server.close();
  server = await startServer(cfg);
  server.world.contentActorCell = (k) => HOMES[k];
  peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer2');
  t.after(() => peer.close());
  peer.sendCellChange(HOUSE, 0, 0, 0);
  const again = await grantOf(peer, HOUSE);
  const entry = (again.snapshot.actors ?? []).find((a) => a.ref?.__refnum.index === 77);
  assert.equal(entry?.home, '0,0', `the house's grant names the companion's home: ${JSON.stringify(again.snapshot)}`);
  assert.equal(entry?.dead, true, '...and its death');
  assert.ok((await stateOf(peer, HOUSE)).visitors?.['c:77:0'], 'the visitor row is on disk');
  // Then the street: its state names who is away and where.
  peer.sendCellChange('0,0', 0, 0, 0);
  const street2 = await grantOf(peer, '0,0');
  assert.deepEqual((await stateOf(peer, '0,0')).away?.['c:77:0'], { cell: HOUSE, x: 10, y: 20, z: 30, rotZ: 0 }, 'the street names it away, in the house');

  // It comes home (stood up and walked out with its player): both rows go.
  peer.inbox.events.length = 0;
  peer.sendCellChange(HOUSE, 0, 0, 0);
  const back = await grantOf(peer, HOUSE);
  peer.sendEvent('ActorCellChange', { cellKey: HOUSE, epoch: back.epoch, ref: FOLLOWER, toCellKey: '0,0', x: 4000, y: 4000, z: 10 });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await stateOf(peer, '0,0')).away, undefined, 'home again: the street names nobody away');
  assert.equal((await stateOf(peer, HOUSE)).visitors, undefined, '...and the house no visitor');
  void street2;
});

test('finding 048: an operator reset keeps where the cell\'s actors are (awayActors, visitors)', async () => {
  const cells = new CellStore(tmpDataDir());
  const doc = await cells.get('0,0');
  doc.awayActors = { 'c:77:0': { cell: HOUSE, x: 1, y: 2, z: 3, rotZ: 0 } };
  doc.visitors = { 'c:9:0': { from: '1,0', x: 4, y: 5, z: 6, rotZ: 0 } };
  cells.markDirty('0,0');
  const after = await cells.resetCell('0,0');
  assert.deepEqual(after.awayActors, { 'c:77:0': { cell: HOUSE, x: 1, y: 2, z: 3, rotZ: 0 } });
  assert.deepEqual(after.visitors, { 'c:9:0': { from: '1,0', x: 4, y: 5, z: 6, rotZ: 0 } });
});

test('finding 048: a companion away from home from before the rows existed is filed at the first grant of the cell it is in', async (t) => {
  const dataDir = tmpDataDir();
  const old = new CellStore(dataDir);
  const doc = await old.get(HOUSE);
  doc.actorOverrides = { actors: [{ ref: FOLLOWER, x: 7, y: 8, z: 9, rotZ: 0.5, dead: false }] };
  old.markDirty(HOUSE);
  await old.close();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } } });
  server.world.contentActorCell = (k) => HOMES[k];
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange(HOUSE, 0, 0, 0);
  const g = (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === HOUSE)).value as Grant;
  assert.equal(g.snapshot.actors?.[0]?.home, '0,0');
  await new Promise((r) => setTimeout(r, 200));
  const cells = (server.world as unknown as { cells: CellStore }).cells;
  assert.deepEqual((await cells.get(HOUSE)).visitors?.['c:77:0'], { from: '0,0', x: 7, y: 8, z: 9, rotZ: 0.5 });
  assert.deepEqual((await cells.get('0,0')).awayActors?.['c:77:0'], { cell: HOUSE, x: 7, y: 8, z: 9, rotZ: 0.5 });
});

// OT3-1063 (finding 048, release 7's proof run): the server above was handed a home for an NPC
// through contentRefCell, which in production is ref-positions.json: interactables only, actors left
// out on purpose (scan-quests.mjs INTERACTABLE). So no companion was ever filed away, no grant named
// a home, and s1337/s1338 failed on the real images. The home now comes from actor-homes.json, read by
// the real loader as the image ships it.
test('finding 048: the home of a placed NPC comes from actor-homes.json through the real loader, not ref-positions.json', async (t) => {
  const tables = tmpDataDir();
  const { writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  // The scanner keys Morrowind.esm as file 0; the world (builtin.omwscripts first) as file 1.
  writeFileSync(join(tables, 'actor-homes.json'), JSON.stringify({ '0,0': { 'c:77:0': 1 } }));
  writeFileSync(join(tables, 'ref-positions.json'), JSON.stringify({ '0,0': { 'c:5:0': [1, 2, 3] } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } } });
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  const companion = { __refnum: { index: 77, contentFile: 1 } };
  peer.sendCellChange('0,0', 0, 0, 0);
  const street = (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === '0,0')).value as Grant;
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch: street.epoch, ref: companion, toCellKey: HOUSE, x: 10, y: 20, z: 30 });
  await new Promise((r) => setTimeout(r, 300));
  const cells = (server.world as unknown as { cells: CellStore }).cells;
  assert.deepEqual((await cells.get(HOUSE)).visitors?.['c:77:1'], { from: '0,0', x: 10, y: 20, z: 30, rotZ: 0 },
    'the house names the companion its visitor');
  assert.deepEqual((await cells.get('0,0')).awayActors?.['c:77:1'], { cell: HOUSE, x: 10, y: 20, z: 30, rotZ: 0 },
    'the street names it away, in the house');
  assert.equal(server.world.contentActorCell?.('c:77:1'), '0,0');
  assert.equal(server.world.contentRefCell?.('c:77:1'), undefined, 'ref-positions.json still knows no actor (the reach check is unchanged)');
});

test('finding 048 scan: actor-homes.json lists every placed NPC and creature by the cell the content files load it in', async () => {
  const { actorHomes } = await import('../tools/scan-quests.mjs' as string) as {
    actorHomes: (placed: Map<string, { id: string; cell?: string }>, actorIds: Set<string>) => Record<string, Record<string, number>>;
  };
  const placed = new Map([
    ['c:270748:0', { id: 'darvame hleran', cell: '-2,-9' }],
    ['c:9:0', { id: 'mudcrab', cell: '-3,-9' }],
    ['c:10:0', { id: 'chest_small_01', cell: '-2,-9' }],
    ['c:11:0', { id: 'fargoth', cell: undefined }],
  ]);
  assert.deepEqual(actorHomes(placed, new Set(['darvame hleran', 'mudcrab', 'fargoth'])), {
    '-2,-9': { 'c:270748:0': 1 },
    '-3,-9': { 'c:9:0': 1 },
  });
});
