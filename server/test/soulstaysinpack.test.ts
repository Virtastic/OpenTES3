// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1475 (s1030 leg 2 round 2 on 27d39a14): A held a filled and an empty petty gem, put the
// empty one in a barrel and took it back; the record ended {n:2} with BOTH gems empty while A's
// engine held one filled. A soul never leaves a gem that stays in the pack (recharging or
// enchanting consumes the gem; only Azura's Star is emptied in place), yet two writers could
// empty one: the peer's avatar report (the soul is the peer's outright) and a stale-mode
// declaration ("a soul gone stands"). Both now keep the record's soul on a gem the pack keeps,
// and the body is told again (a client stamp and an AvatarState).

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { judgeStaleStates, soulStaysInPack } from '../src/core/stalestates';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GEM = 'misc_soulgem_petty';
const STAR = 'misc_soulgem_azura';
type St = { n?: number; soul?: string };
const NO_CAUSES = { repairs: 0, recharges: 0, naturalCharge: 0 };

test('judgeStaleStates: a claim that empties a gem the pack keeps leaves the record\'s soul on it', () => {
  assert.equal(soulStaysInPack(GEM), true);
  assert.equal(soulStaysInPack('Misc_SoulGem_Azura'), false);
  const r = judgeStaleStates({
    claim: { [GEM]: [{ n: 1 }, { n: 1 }] }, record: { [GEM]: [{ n: 1, soul: 'mudcrab' }, { n: 1 }] },
    countNow: new Map([[GEM, 2]]), causes: NO_CAUSES,
  });
  assert.equal(r.states[GEM]!.filter((s) => s.soul === 'mudcrab').length, 1, `the soul is kept (old: a soul gone stood): ${JSON.stringify(r.states[GEM])}`);
  assert.deepEqual(r.unbelieved, [], 'nothing gained by it: not an unbelieved claim');
  // A gem used up (the count fell) still leaves with its soul: the remaining one is the empty one.
  const used = judgeStaleStates({
    claim: { [GEM]: [{ n: 1 }] }, record: { [GEM]: [{ n: 1, soul: 'mudcrab' }, { n: 1 }] },
    countNow: new Map([[GEM, 1]]), causes: NO_CAUSES,
  });
  assert.deepEqual(used.states[GEM], [{ n: 1 }]);
  // Azura's Star is emptied in place by a recharge: that claim stands.
  const star = judgeStaleStates({
    claim: { [STAR]: [{ n: 1 }] }, record: { [STAR]: [{ n: 1, soul: 'golden saint' }] },
    countNow: new Map([[STAR, 1]]), causes: NO_CAUSES,
  });
  assert.deepEqual(star.states[STAR], [{ n: 1 }]);
});

async function boot(t: { after(fn: () => unknown): void }): Promise<RunningServer> {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 }, metrics: { enabled: true, token: 'tok' } },
  });
  t.after(() => server.close());
  return server;
}

async function enter(server: RunningServer, t: { after(fn: () => unknown): void }, name: string) {
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew(name)).playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  return { peer, a, charId: server.roster.get(a.playerId)!.charId };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const record = (server: RunningServer, charId: string, id: string): St[] | undefined => server.playerStore.getCached(charId)?.itemStates?.[id];

test('an avatar report that reads the filled gem empty keeps the soul, and the body is told again', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Gemkeeper');
  a.sendEvent('PlayerInventory', { items: [{ id: GEM, n: 2 }] });
  await wait(150);
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { [GEM]: [{ n: 1, soul: 'mudcrab' }, { n: 1 }] } }] });
  await a.waitEvent('SelfItemStates');
  assert.equal(record(server, charId, GEM)?.filter((s) => s.soul === 'mudcrab').length, 1);
  // The body lost track of the filled gem: it reports both empty (one stack of two).
  peer.inbox.events.length = 0;
  a.inbox.events.length = 0;
  const seen = server.roster.get(a.playerId)!.itemStateSeq ?? 0; // the body has applied every stamp so far
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { [GEM]: [{ n: 2 }] }, vSeen: seen }] });
  await a.waitEvent('SelfItemStates');
  const r = record(server, charId, GEM) ?? [];
  assert.equal(r.reduce((s, st) => s + (st.n ?? 1), 0), 2);
  assert.equal(r.filter((s) => s.soul === 'mudcrab').length, 1, `the record keeps the soul (old: emptied): ${JSON.stringify(r)}`);
  // The peer is sent the doc again with that stack stamped, so its body writes the soul back.
  const st = (await peer.waitEvent('AvatarState')).value as { itemStates?: Record<string, St[]>; itemStatesV?: Record<string, number[]> };
  const bucket = st.itemStates?.[GEM] ?? [];
  const i = bucket.findIndex((s) => s.soul === 'mudcrab');
  assert.ok(i >= 0, 'the AvatarState holds the soul');
  assert.ok((st.itemStatesV?.[GEM]?.[i] ?? 0) > seen, `the soul's stack is stamped newer than the body has seen: ${JSON.stringify(st.itemStatesV)}`);
});
