// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 863: with one sim peer, a restarted one was told who follows whom but not who was fighting or
// chasing whom. An NPC a player had provoked stood down in the middle of the fight, and hitting it back was
// a fresh assault. The server knows both, and says them again to an engine that did not report them itself.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-fights';
const ref = (index: number) => ({ __refnum: { index, contentFile: 0 } });
type Claim = { ref: { __refnum: { index: number } }; combat?: number; pursue?: boolean; crime?: boolean; again?: boolean };

async function world(t: { after: (fn: () => unknown) => void }) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peerIn = async (name: string) => {
    const p = await TestClient.simPeer(server.port, PASS, name);
    t.after(() => p.close());
    p.sendCellChange('0,0', 0, 0, 0);
    const epoch = ((await p.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
    return { p, epoch };
  };
  const join = async (name: string, cell: string, x: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendCellChange(cell, x, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === cell);
    return c;
  };
  return { server, peerIn, join };
}
const fence = async (from: TestClient, to: TestClient, text: string) => {
  from.sendEvent('ChatSend', { text, channel: 'global' });
  await to.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
};
const claims = (p: TestClient) => p.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as Claim)
  .filter((c) => typeof c.combat === 'number')
  .map((c) => `${c.ref.__refnum.index}:${c.pursue === true ? 'chase' : 'fight'}:${c.crime === true ? 'crime' : '-'}:${c.combat}`).sort();

test('on the wire: a new sim peer is told the fights and chases of the dead one, for the players who are near', async (t) => {
  const { server, peerIn, join } = await world(t);
  const old = await peerIn('Peer');
  const near = await join('Near', '0,0', 0);
  const thief = await join('Thief', '0,0', 100);
  const gone = await join('Gone', '40,40', 40 * 8192 + 100);
  const say = (body: Record<string, unknown>) => old.p.sendEvent('ActorAI', { cellKey: '0,0', epoch: old.epoch, ...body });
  const pack = (index: number, ap: { t: number; ch?: number }) => old.p.sendEvent('ActorDisposition', { cellKey: '0,0', epoch: old.epoch, ref: ref(index), ap });
  server.roster.get(thief.playerId!)!.bounty = 25;
  say({ ref: ref(1), combat: near.playerId });  // fights
  say({ ref: ref(2), combat: near.playerId });  // fought, and calmed down
  say({ ref: ref(2), combat: false });
  say({ ref: ref(3), combat: gone.playerId });  // its foe ran far away
  say({ ref: ref(4), combat: thief.playerId }); // fights somebody who owes a fine
  pack(5, { t: 0, ch: thief.playerId });        // a guard on its way to arrest
  pack(6, { t: 0, ch: thief.playerId });        // one that gave up
  pack(6, { t: 0 });
  pack(7, { t: 0, ch: near.playerId });         // the fine has been paid since
  old.p.sendEvent('ActorSnapshot', { cellKey: '0,0', epoch: old.epoch, actors: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ ref: ref(i), x: i, y: 0, z: 0, rotZ: 0, hp: { c: 9, b: 9 } })) });
  await fence(old.p, near, 'before');
  old.p.close();
  await near.waitEvent('ActorAuthorityInfo', (v) => (v as { cellKey: string; holderId?: number }).cellKey === '0,0'
    && (v as { holderId?: number }).holderId === undefined);

  const fresh = await peerIn('Peer2');
  await fence(near, fresh.p, 'after');
  assert.deepEqual(claims(fresh.p), [`1:fight:-:${near.playerId}`, `4:fight:crime:${thief.playerId}`, `5:chase:crime:${thief.playerId}`]);
});

// Finding 2004: the word that a fine is paid goes to the simulators that are up. Paid while none was, the next one was told to go on
// with the fight, and that no fine is about it: nothing the player could do would end it.
test('on the wire: a fine paid while no simulator is up ends the fight for the next one too', async (t) => {
  const { server, peerIn, join } = await world(t);
  const old = await peerIn('Peer');
  const near = await join('Near', '0,0', 0);
  const thief = await join('Thief', '0,0', 100);
  const debtor = await join('Debtor', '0,0', 200);
  const at = (c: TestClient) => server.roster.get(c.playerId!)!;
  at(thief).bounty = 25;
  at(debtor).bounty = 40;
  const say = (index: number, combat: number) => old.p.sendEvent('ActorAI', { cellKey: '0,0', epoch: old.epoch, ref: ref(index), combat });
  say(1, near.playerId!);   // nothing to do with a fine
  say(2, thief.playerId!);  // a witness; the fine is paid below
  say(3, thief.playerId!);  // a quest's script set this one on them
  say(4, debtor.playerId!); // still owes
  say(5, thief.playerId!);  // a witness whom a quest's script had set on somebody else
  old.p.sendEvent('ActorSnapshot', { cellKey: '0,0', epoch: old.epoch, actors: [1, 2, 3, 4, 5].map((i) => ({ ref: ref(i), x: i, y: 0, z: 0, rotZ: 0, hp: { c: 9, b: 9 } })) });
  await fence(old.p, near, 'before');
  const quest = { cell: '0,0', script: 'x', stages: {} };
  server.playerStore.update(at(thief).charId, (doc) => { doc.calledOut = { 'c:3:0': quest, 'c:5:0': { ...quest, foe: 'somebody' } }; });
  old.p.close();
  await near.waitEvent('ActorAuthorityInfo', (v) => (v as { cellKey: string; holderId?: number }).cellKey === '0,0'
    && (v as { holderId?: number }).holderId === undefined);

  at(thief).lastDialogueAt = Date.now(); // the guard they paid
  thief.sendEvent('CrimeUpdate', { bounty: 0, base: 25 });
  await fence(thief, near, 'paid');
  assert.equal(at(thief).bounty, 0);

  const fresh = await peerIn('Peer2');
  await fence(near, fresh.p, 'after');
  assert.deepEqual(claims(fresh.p), [`1:fight:-:${near.playerId}`, `3:fight:-:${thief.playerId}`, `4:fight:crime:${debtor.playerId}`]);
});

test('on the wire: an engine that reported the fight itself is not told it again when the cell wakes up', async (t) => {
  const { server, peerIn, join } = await world(t);
  const { p, epoch } = await peerIn('Peer');
  const near = await join('Near', '0,0', 0);
  p.sendEvent('ActorAI', { cellKey: '0,0', epoch, ref: ref(1), combat: near.playerId });
  p.sendEvent('ActorSnapshot', { cellKey: '0,0', epoch, actors: [{ ref: ref(1), x: 1, y: 0, z: 0, rotZ: 0 }] });
  await fence(p, near, 'before');
  server.world.authorityLeave(p.playerId!, '0,0', true);
  server.world.authorityEnter(server.roster.get(p.playerId!)!, '0,0');
  await p.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string; epoch: number }).cellKey === '0,0' && (v as { epoch: number }).epoch > epoch);
  await fence(near, p, 'after');
  assert.deepEqual(claims(p), []);
});

// Finding 866: whoever was talking or trading when the peer went down: the NPC was parked for them by the old engine.
test('on the wire: a new sim peer is told which NPCs are in a conversation, and with whom', async (t) => {
  const { peerIn, join } = await world(t);
  const old = await peerIn('Peer');
  const talker = await join('Talker', '0,0', 0);
  const other = await join('Other', '0,0', 50);
  const talk = async (c: TestClient, index: number, want: boolean) => {
    c.sendEvent('DialogueLock', { cellKey: '0,0', ref: ref(index), want });
    if (want) await c.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean; ref: { __refnum: { index: number } } }).granted
      && (v as { ref: { __refnum: { index: number } } }).ref.__refnum.index === index);
  };
  await talk(talker, 11, true);
  await talk(other, 12, true);
  await talk(other, 12, false); // said goodbye
  await fence(other, old.p, 'before');
  old.p.close();
  await talker.waitEvent('ActorAuthorityInfo', (v) => (v as { holderId?: number }).holderId === undefined);
  const fresh = await peerIn('Peer2');
  await fence(talker, fresh.p, 'after');
  const holds = fresh.p.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as { ref: { __refnum: { index: number } }; hold?: boolean; by?: number })
    .filter((c) => c.hold !== undefined).map((c) => `${c.ref.__refnum.index}:${c.hold}:${c.by}`);
  assert.deepEqual(holds, [`11:true:${talker.playerId}`]);
});
