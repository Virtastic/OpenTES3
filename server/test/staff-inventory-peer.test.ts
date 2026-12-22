// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-323: /inventory shows, beside the saved record, the sim peer's last report on the live
// avatar (AvatarItemStatesBatch counts, AvatarStatsBatch bars) with its age. No new peer query.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { Player } from '../src/core/players';

const PEER_PASS = 'peer-secret-inv';

test('/inventory: the peer\'s last avatar report (stateful stack counts that differ, bars) with its age', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Wielder'))['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const owner = { id: -1, name: 'Own', accountKey: 'own', charId: '', rank: 3, inWorld: false, peer: { disconnect: () => {}, sendEvent: () => {} } } as unknown as Player;

  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, { id: 'gold_001', n: 5 }] });
  await new Promise((r) => setTimeout(r, 200));
  // The avatar holds TWO swords (the record says one) and a ring the record lacks.
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: {
    iron_longsword: [{ condition: 30, n: 1 }, { condition: 40, n: 1 }], ring_of_fire: [{ charge: 5, n: 1 }] } }] });
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, hp: { c: 42, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } }] });
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 42);
  await new Promise((r) => setTimeout(r, 100));

  const out = (await server.admin.execRec(owner, 'inventory', ['Wielder'])).message;
  srcMatch(out, /peer bars \d+ s ago: health 42\/100, magicka 50\/50, fatigue 80\/100/);
  srcMatch(out, /peer items \d+ s ago \(stateful stacks only/);
  srcMatch(out, /iron_longsword x1 {2}\(peer: x2\)/, 'a count the peer sees differently is shown beside the record');
  srcMatch(out, /gold_001 x5\n/, 'a plain stack the peer does not report has no peer figure');
  srcMatch(out, /ring_of_fire \(peer only: x1\)/);
});
