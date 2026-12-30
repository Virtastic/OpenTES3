// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1700: a repair or a recharge is made on the page and declared up to two seconds later. The simulator's report
// that landed in between was answered with every item's figure from the record, and the page wrote the old one back: the
// smith was paid (the hammer or the soul gem used) and the sword was worn again.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { pageHas } from '../src/core/stalestates';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1700';
const SWORD = 'iron_longsword', RING = 'ring_keley';
type St = { n?: number; condition?: number; charge?: number; soul?: string };
type Told = { itemStates: Record<string, St[]>; seq: number };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('pageHas: only what the last declaration does not already say is news', () => {
  assert.equal(pageHas([{ n: 1, condition: 50 }], [{ n: 1, condition: 50 }]), true);
  assert.equal(pageHas([{ n: 1, condition: 50 }], [{ n: 1, condition: 48 }]), false, 'wear is news');
  assert.equal(pageHas([{ n: 1, charge: 10.4 }], [{ n: 1, charge: 10.1 }]), true, 'both sides recharge by themselves');
  assert.equal(pageHas([{ n: 1, charge: 10 }], [{ n: 1, charge: 5 }]), false, 'a cast on strike is news');
  assert.equal(pageHas([{ n: 1 }, { n: 1, soul: 'Scamp' }], [{ n: 1, soul: 'scamp' }, { n: 1 }]), true, 'whatever the order');
  assert.equal(pageHas([{ n: 1, soul: 'scamp' }, { n: 1 }], [{ n: 2, soul: 'scamp' }]), false, 'a second soul is news');
  assert.equal(pageHas(undefined, [{ n: 1, condition: 50 }]), false);
});

test("finding 1700: a report between a repair and its declaration does not undo it; wear and a refused claim are still told", async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Mender')).playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  await wait(150);
  const items = [{ id: SWORD, n: 1 }, { id: RING, n: 1 }];
  const declare = async (itemStates: Record<string, St[]>, statesSeen: number) => {
    a.sendEvent('PlayerInventory', { items, itemStates, statesSeen });
    await wait(150);
  };
  const report = async (itemStates: Record<string, St[]>) => {
    a.inbox.events.length = 0;
    peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates, vSeen: 1e6 }] });
    return (await a.waitEvent('SelfItemStates')).value as Told;
  };
  await declare({ [SWORD]: [{ n: 1, condition: 50 }], [RING]: [{ n: 1, charge: 5 }] }, 0);
  const worn = await report({ [SWORD]: [{ n: 1, condition: 40 }], [RING]: [{ n: 1, charge: 5 }] });
  assert.equal(worn.itemStates[SWORD]?.[0]?.condition, 40, 'the wear of a fight is told');
  await declare({ [SWORD]: [{ n: 1, condition: 40 }], [RING]: [{ n: 1, charge: 5 }] }, worn.seq);
  // The smith is paid, or a hammer used, and the ring filled with a soul gem, on the page. Its declaration is up to 2 s away.
  const stamp = server.roster.get(a.playerId)!.itemStateSeq;
  const early = await report({ [SWORD]: [{ n: 1, condition: 40 }], [RING]: [{ n: 1, charge: 4.85 }] }); // (from a fifth of a point on the body is told the figure: finding 2502)
  assert.equal(early.seq, stamp, 'a body a hair behind is no newer word on the ring');
  assert.deepEqual([early.itemStates[SWORD], early.itemStates[RING]], [undefined, undefined],
    'nothing new: nothing is written onto the page (old: the worn sword and the empty ring came back)');
  // A raise with no cause is still put right.
  await declare({ [SWORD]: [{ n: 1, condition: 400 }], [RING]: [{ n: 1, charge: 5 }] }, early.seq);
  const refused = await report({ [SWORD]: [{ n: 1, condition: 40 }], [RING]: [{ n: 1, charge: 5 }] });
  assert.equal(refused.itemStates[SWORD]?.[0]?.condition, 40, 'a repair nobody saw a cause for goes back');
});
