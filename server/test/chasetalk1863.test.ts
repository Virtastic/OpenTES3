// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1863: a guard on the way to arrest one player was parked for another one who greeted him. The hold stands on top of
// the pursuit (AiSequence::stack: the same priority, the newer first), so he stood still for as long as they talked.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-chase';
const ref = (index: number) => ({ __refnum: { index, contentFile: 0 } });
type Hold = { ref: { __refnum: { index: number } }; hold?: boolean };

async function town(t: { after: (fn: () => unknown) => void }) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
  const join = async (name: string, x: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendCellChange('0,0', x, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
    return c;
  };
  const fence = async (from: TestClient, to: TestClient, text: string) => {
    from.sendEvent('ChatSend', { text, channel: 'global' });
    await to.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
  };
  const chase = async (index: number, whom: number | undefined, seenBy: TestClient, text: string) => {
    peer.sendEvent('ActorDisposition', { cellKey: '0,0', epoch, ref: ref(index), ap: { t: 0, ...(whom !== undefined ? { ch: whom } : {}) } });
    await fence(peer, seenBy, text);
  };
  const talk = async (c: TestClient, index: number) => {
    c.sendEvent('DialogueLock', { cellKey: '0,0', ref: ref(index), want: true });
    const r = await c.waitEvent('DialogueLockResult', (v) => (v as Hold).ref.__refnum.index === index);
    return (r.value as { granted: boolean }).granted;
  };
  const holds = async (index: number, by: TestClient, text: string) => {
    await fence(by, peer, text);
    return peer.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as Hold)
      .filter((v) => v.ref.__refnum.index === index && v.hold !== undefined).map((v) => v.hold);
  };
  return { server, join, chase, talk, holds };
}

test('finding 1863: a guard on the way to an arrest answers a bystander walking, and stops for the one he is after', async (t) => {
  const { server, join, chase, talk, holds } = await town(t);
  const thief = await join('Thief', 0), friend = await join('Friend', 50);
  server.roster.get(thief.playerId!)!.bounty = 25;
  await chase(1, thief.playerId, friend, 'he sets out');
  assert.equal(await talk(friend, 1), true, 'he does answer');
  assert.deepEqual(await holds(1, friend, 'a'), [], 'but he is not parked: the arrest goes on');
  assert.equal(await talk(thief, 1), true);
  assert.deepEqual(await holds(1, thief, 'b'), [true], 'the thief talks to him: he stands');
  server.roster.get(thief.playerId!)!.bounty = 0;
  assert.equal(await talk(friend, 1), true);
  assert.deepEqual(await holds(1, friend, 'paid'), [true, true], 'nothing is owed any more: he stands for anybody');
  assert.equal(await talk(friend, 2), true);
  assert.deepEqual(await holds(2, friend, 'c'), [true], 'a guard who is after nobody stands, as before');
});

test('finding 1863: a guard in a talk who sees somebody wanted is let go, and the talk goes on', async (t) => {
  const { server, join, chase, talk, holds } = await town(t);
  const thief = await join('Thief', 0), friend = await join('Friend', 50);
  server.roster.get(thief.playerId!)!.bounty = 25;
  assert.equal(await talk(friend, 1), true);
  assert.deepEqual(await holds(1, friend, 'a'), [true]);
  await chase(1, thief.playerId, friend, 'he sets out');
  server.quests.expireIdleDialogue();
  assert.deepEqual(await holds(1, friend, 'b'), [true, false]);
  assert.equal(server.quests.isDialogueHolder('c:1:0', friend.playerId!), true, 'still in the talk');
});
