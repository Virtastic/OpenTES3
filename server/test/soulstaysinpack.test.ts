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

test("finding 1697: Azura's Star used up by its owner is empty: in the record, on the owner's page and on the body", async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Stargazer');
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }] });
  await wait(150);
  // The body traps a soul; the owner's page is told and writes it.
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { [STAR]: [{ n: 1, soul: 'golden saint' }] }, vSeen: 0 }] });
  const told = (await a.waitEvent('SelfItemStates')).value as { seq: number };
  assert.equal(record(server, charId, STAR)?.[0]?.soul, 'golden saint');
  // A declaration made before the page had heard of the soul takes nothing off.
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }, { id: 'iron dagger', n: 1 }], itemStates: { [STAR]: [{ n: 1 }] }, statesSeen: told.seq - 1 });
  await wait(150);
  assert.equal(record(server, charId, STAR)?.[0]?.soul, 'golden saint', 'a page that had not heard of the soul empties nothing');
  // The owner enchants with it: the engine takes the star and gives an empty one.
  peer.inbox.events.length = 0;
  a.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }], itemStates: { [STAR]: [{ n: 1 }] }, statesSeen: told.seq });
  await wait(150);
  assert.equal(record(server, charId, STAR)?.[0]?.soul, undefined, 'the soul was used (old: the record kept it, for ever)');
  const st = (await peer.waitEvent('AvatarState', (v) => ((v as { itemStatesV?: Record<string, number[]> }).itemStatesV?.[STAR]?.[0] ?? 0) > told.seq)).value as { itemStates?: Record<string, St[]> };
  assert.equal(st.itemStates?.[STAR]?.[0]?.soul, undefined, 'and the body is told, as a newer word than its own');
  // The body's report from before it heard that does not fill the star again.
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { [STAR]: [{ n: 1, soul: 'golden saint' }] }, vSeen: told.seq }] });
  const back = (await a.waitEvent('SelfItemStates')).value as { itemStates: Record<string, St[]> };
  assert.equal(back.itemStates[STAR]?.[0]?.soul, undefined, 'the page is not handed the soul back (old: refilled within ten seconds)');
  assert.equal(record(server, charId, STAR)?.[0]?.soul, undefined);
});

test("finding 1697: a report between the use and the page's next declaration does not hand the soul back", async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Stargazer');
  const full = { [STAR]: [{ n: 1, soul: 'golden saint' }] };
  const report = async () => {
    a.inbox.events.length = 0;
    peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: full, vSeen: 0 }] });
    return (await a.waitEvent('SelfItemStates')).value as { itemStates?: Record<string, St[]>; seq: number };
  };
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }] });
  await wait(150);
  const told = await report();
  assert.equal(told.itemStates?.[STAR]?.[0]?.soul, 'golden saint', 'a new soul is told');
  assert.equal((await report()).itemStates?.[STAR]?.[0]?.soul, 'golden saint', 'and told again until the page says it has it');
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }], itemStates: full, statesSeen: told.seq });
  await wait(150);
  // The page recharges with it now; the body does not know, and its next report comes before the page's declaration.
  assert.equal((await report()).itemStates?.[STAR]?.[0]?.soul, undefined, 'the soul the page has named is not written again (old: refilled)');
  assert.equal(record(server, charId, STAR)?.[0]?.soul, 'golden saint', 'the record keeps it until the page declares');
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }], itemStates: { [STAR]: [{ n: 1 }] }, statesSeen: told.seq });
  await wait(150);
  assert.equal(record(server, charId, STAR)?.[0]?.soul, undefined, 'used');
  // The next soul, the same kind, is news again. The body has heard of the use by now.
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: full, vSeen: 1e6 }] });
  const next = (await a.waitEvent('SelfItemStates')).value as { itemStates?: Record<string, St[]> };
  assert.equal(next.itemStates?.[STAR]?.[0]?.soul, 'golden saint', 'a new soul is told');
});

test('finding 1697: a Star that was full at the login is emptied for good too (s2206, 28 December)', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Stargazer');
  const full = { [STAR]: [{ n: 1, soul: 'golden saint' }] }, me = server.roster.get(a.playerId)!;
  const report = async (vSeen: number) => {
    a.inbox.events.length = 0;
    peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: full, vSeen }] });
    return (await a.waitEvent('SelfItemStates')).value as { itemStates?: Record<string, St[]>; seq: number };
  };
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }] });
  await wait(150);
  const told = await report(0);
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }], itemStates: full, statesSeen: told.seq });
  await wait(150);
  me.itemStateStamps = undefined; // a new session: nobody has changed the Star in it
  const seen = (await report(0)).seq;
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: STAR, n: 1 }], itemStates: { [STAR]: [{ n: 1 }] }, statesSeen: seen });
  await peer.waitEvent('AvatarState', (v) => ((v as { itemStatesV?: Record<string, number[]> }).itemStatesV?.[STAR]?.[0] ?? 0) > 0); // old: the body was never told
  assert.equal((await report(0)).itemStates?.[STAR]?.[0]?.soul, undefined, 'the body\'s older word does not reach the page (old: full again within a second)');
  assert.equal(record(server, charId, STAR)?.[0]?.soul, undefined, 'nor the record');
});
