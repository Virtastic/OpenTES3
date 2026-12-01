// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 044: A FOLLOWER'S INVENTORY ROW GOES WITH IT. A live actor's inventory (the
// companion share, a merchant's stock) is a container row filed in the doc of the cell the window
// was opened in. Only a runtime actor's row moved with it (OT3-1163 rehomeNet), so a content
// follower handed potions on the street kept that row on the street when it followed its player
// indoors, the next share indoors seeded a second row, and every later state of either cell
// rewrote the follower (the client resolves a row by its ref wherever the actor stands): back on
// the street, after a relog or not, it carried the street's old list again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-044';
const FOLLOWER = { __refnum: { index: 77, contentFile: 0 } };
const KEY = 'c:77:0';
type Row = { items?: { id: string; n: number }[] };
type CellState = { cellKey: string; containers?: Record<string, Row> };

test('finding 044: a content follower that walks into another cell takes its inventory row with it', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  const settle = () => new Promise((r) => setTimeout(r, 200));

  // An older row for the follower in 1,0 (a share there before this fix), then its current row in
  // 0,0: the potions its player handed it on the street.
  peer.sendEvent('ContainerOpen', { ref: FOLLOWER as never, cellKey: '1,0', contents: [{ id: 'p_old_list', n: 9 }], gold: 0 });
  await settle();
  peer.sendEvent('ContainerOpen', { ref: FOLLOWER as never, cellKey: '0,0', contents: [{ id: 'p_restore_health_s', n: 5 }], gold: 0 });
  await settle();

  // It follows its player into 1,0 (the holder's ActorCellChange).
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch, ref: FOLLOWER, toCellKey: '1,0', x: 8300, y: 120, z: 5 });
  await settle();

  const viewer = await TestClient.connect(server.port);
  t.after(() => viewer.close());
  await viewer.joinAsNew('Viewer');
  await viewer.waitEvent('PlayerList');
  viewer.inbox.events.length = 0;
  viewer.sendCellChange('0,0', 0, 0, 0);
  const states = new Map<string, CellState>();
  for (const ck of ['0,0', '1,0']) {
    states.set(ck, (await viewer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === ck)).value as CellState);
  }
  const street = states.get('0,0')!.containers?.[KEY];
  const there = states.get('1,0')!.containers?.[KEY];
  assert.equal(street, undefined, `the street no longer holds a row for the follower (it would rewrite it there): ${JSON.stringify(street)}`);
  assert.deepEqual(there?.items?.map((i) => `${i.id}x${i.n}`), ['p_restore_health_sx5'],
    `the cell it walked into holds its current inventory, not the older list: ${JSON.stringify(there)}`);
});
