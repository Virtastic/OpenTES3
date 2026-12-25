// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 1875): THE PACKS OF TWO HUNDRED PLAYERS IN ONE REPORT. After a hitch the simulator has the wear and
// charge of many packs to tell in one frame. More than 256 KB closed its connection, and with it the world stood still;
// more than 65,536 values were thrown away. The bound stays for everybody else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { metrics } from '../src/metrics';
import { jsToL, lserEncode, lserNodeCount, LSER_MAX_NODES } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1875';
const until = async (what: string, ok: () => boolean, ms = 5_000) => {
  for (const by = Date.now() + ms; Date.now() < by;) { if (ok()) return; await new Promise((r) => setTimeout(r, 20)); }
  assert.fail(what);
};
const pack = (stacks: number) => Object.fromEntries(Array.from({ length: stacks }, (_x, i) => [`iron_gauntlet_left_${i}`, [{ n: 1, condition: 97.5, charge: 40.25 }]]));

test('a report over 256 KB and 65,536 values is heard, and the simulator stays; a player with as much is shown out', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const id = a.playerId = (await a.joinAsNew('Packed')).playerId as number;
  await a.waitEvent('JournalSync');
  a.sendCellChange('0,0', 10, 0, 0);
  await until('in the cell', () => server.roster.get(id)?.cellKey === '0,0');
  const p = server.roster.get(id)!;

  // 199 others first (ids of nobody: skipped one by one), the one we watch last.
  const report = { entries: [...Array.from({ length: 199 }, (_x, i) => i + 1_000), id].map((who) => ({ id: who, itemStates: pack(100), vSeen: 0 })) };
  assert.ok(lserEncode(jsToL(report)).length > 262_144);
  assert.ok(lserNodeCount(report) > LSER_MAX_NODES);
  const bad = metrics.protocolErrors.get({ kind: 'bad_lser' }) ?? 0;
  let gone = false;
  void peer.closed.then(() => { gone = true; });
  p.lastInputAt = Date.now() + 5_000; // at the keys
  p.peerItemStatesAt = undefined;
  peer.sendEvent('AvatarItemStatesBatch', report);
  await until('the last of the 200 is read', () => gone || p.peerItemStatesAt !== undefined || (metrics.protocolErrors.get({ kind: 'bad_lser' }) ?? 0) > bad);
  assert.equal(gone, false, 'the simulator was disconnected');
  assert.equal((metrics.protocolErrors.get({ kind: 'bad_lser' }) ?? 0) - bad, 0, 'thrown away');
  assert.ok(p.peerItemStatesAt !== undefined);

  a.sendEvent('AvatarItemStatesBatch', report);
  await Promise.race([a.closed, new Promise((_r, no) => setTimeout(() => no(new Error('a player may send as much')), 5_000))]);
  assert.equal(gone, false);
});
