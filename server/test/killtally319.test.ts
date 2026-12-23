// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-319, end to end: a peer-held NPC's death names the peer (the holder), so the kill tally
// goes to who FOUGHT it (ActorAI combat target, relayed hits) under [sharing] killEffectCheck.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const REF = { __refnum: { index: 42, contentFile: 0 } };

async function scene(t: { after(fn: () => unknown): void }, mode: 'observe' | 'enforce' | 'off') {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, sharing: { killEffectCheck: mode } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('PlayerCellChange');
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
  const join = async (name: string, cellKey: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendCellChange(cellKey, 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === cellKey);
    return c;
  };
  return { peer, epoch, killer: await join('Killer', '0,0'), watcher: await join('Watcher', '0,0'), far: await join('Far', '30,30') };
}

const tallies = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'WorldKillCount'
  && (e.value as { refId?: string }).refId === 'smuggler').length;

async function fight(s: Awaited<ReturnType<typeof scene>>) {
  s.peer.sendEvent('ActorAI', { cellKey: '0,0', epoch: s.epoch, ref: REF, combat: s.killer.playerId });
  s.peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: s.epoch, ref: REF, killerPlayerId: s.peer.playerId, deathNo: 1, killedRecordId: 'smuggler' });
  s.peer.sendEvent('ChatSend', { text: 'fence', channel: 'global' });
  for (const c of [s.killer, s.watcher, s.far]) await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence');
}

test('enforce: the NPC\'s combat target gets the tally, a witness who never fought does not, far away nothing', async (t) => {
  const s = await scene(t, 'enforce');
  await fight(s);
  assert.equal(tallies(s.killer), 1);
  assert.equal(tallies(s.watcher), 0);
  assert.equal(tallies(s.far), 0);
  // Finding 1465: every engine that plays the fall is told whether its number holds this death already.
  const named = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name && (e.value as { ref?: unknown }).ref !== undefined).map((e) => (e.value as { ref: unknown }).ref);
  assert.deepEqual([named(s.killer, 'WorldKillCount'), named(s.watcher, 'KillNotCounted')], [[REF], [REF]]);
  assert.deepEqual([named(s.killer, 'KillNotCounted'), named(s.watcher, 'WorldKillCount'), named(s.far, 'KillNotCounted')], [[], [], []]);
  assert.deepEqual(named(s.peer, 'WorldKillCount'), [REF], 'and the simulator, whose engine counts the fall too');
});

test('observe (default): the witness is not counted either (OT3-1452: the tally is the server\'s own delivery)', async (t) => {
  const s = await scene(t, 'observe');
  await fight(s);
  assert.equal(tallies(s.killer), 1);
  assert.equal(tallies(s.watcher), 0);
  assert.equal(tallies(s.far), 0);
});

// Combat fix: melee never reaches the server, so the PEER names who landed blows (avatar,
// summon, follower) with the death. A co-fighter the NPC never targeted is a fighter, not a
// bystander; a human holder's list is not believed.
test('enforce: a melee co-fighter the peer names in `hitters` gets the tally', async (t) => {
  const s = await scene(t, 'enforce');
  s.peer.sendEvent('ActorAI', { cellKey: '0,0', epoch: s.epoch, ref: REF, combat: s.killer.playerId });
  s.peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: s.epoch, ref: REF, killerPlayerId: s.peer.playerId, deathNo: 1,
    killedRecordId: 'smuggler', hitters: [s.killer.playerId, s.watcher.playerId] });
  s.peer.sendEvent('ChatSend', { text: 'fence', channel: 'global' });
  for (const c of [s.killer, s.watcher, s.far]) await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence');
  assert.equal(tallies(s.killer), 1);
  assert.equal(tallies(s.watcher), 1, 'the co-fighter the NPC never targeted');
  assert.equal(tallies(s.far), 0);
});

// OT3-616 (s430): the NPC attacked the watcher, but only the killer's blows landed. Being
// attacked is not fighting: the watcher gets no tally under enforce.
test('enforce: a witness the NPC attacked gets no tally when the killer\'s blows are known', async (t) => {
  const s = await scene(t, 'enforce');
  s.peer.sendEvent('ActorAI', { cellKey: '0,0', epoch: s.epoch, ref: REF, combat: s.watcher.playerId });
  s.peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: s.epoch, ref: REF, killerPlayerId: s.peer.playerId, deathNo: 1,
    killedRecordId: 'smuggler', hitters: [s.killer.playerId] });
  s.peer.sendEvent('ChatSend', { text: 'fence', channel: 'global' });
  for (const c of [s.killer, s.watcher, s.far]) await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence');
  assert.equal(tallies(s.killer), 1);
  assert.equal(tallies(s.watcher), 0, 'attacked, never landed a blow: a bystander');
});

// OT3-672: under enforce a bystander's engine must not read the death's OnDeath at all (its
// journal entry, item, topic and message stayed local until relog). The relay marks the
// bystander's ActorDeath `mute` (actors.lua MP_ActorDeath mutes instead of lifting); the owner's
// is unmarked. Observe and a death no human fought mute nobody.
const deathsOf = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ActorDeath').map((e) => e.value as { mute?: boolean });
test('OT3-672 enforce: the bystander\'s ActorDeath carries mute, the killer\'s does not', async (t) => {
  const s = await scene(t, 'enforce');
  await fight(s);
  assert.equal(deathsOf(s.killer).length, 1);
  assert.equal(deathsOf(s.killer)[0]!.mute, undefined, 'the killer\'s engine runs OnDeath');
  assert.equal(deathsOf(s.watcher).length, 1);
  assert.equal(deathsOf(s.watcher)[0]!.mute, true, 'the bystander\'s engine reads OnDeath 0');
  assert.equal(deathsOf(s.far).length, 0);
});

test('OT3-672 observe: nobody is muted', async (t) => {
  const s = await scene(t, 'observe');
  await fight(s);
  assert.equal(deathsOf(s.watcher).length, 1);
  assert.equal(deathsOf(s.watcher)[0]!.mute, undefined);
});

test('OT3-672 enforce: a death no human fought (a guard, a fall) is every witness\'s: nobody muted', async (t) => {
  const s = await scene(t, 'enforce');
  s.peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: s.epoch, ref: REF, killerPlayerId: s.peer.playerId, deathNo: 1, killedRecordId: 'smuggler' });
  s.peer.sendEvent('ChatSend', { text: 'fence', channel: 'global' });
  for (const c of [s.killer, s.watcher]) await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence');
  assert.equal(deathsOf(s.killer)[0]!.mute, undefined);
  assert.equal(deathsOf(s.watcher)[0]!.mute, undefined);
});
