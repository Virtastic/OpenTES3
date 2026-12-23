// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 865: a friend's Shield, an enemy's Drain or Paralyze lives on the player's body on the sim peer. The
// peer told the owner's screen and nobody else, so a restarted peer, or the next one across a border, built a
// body without it while the owner's screen still showed it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-world-effects';
const fakeChild = (): ChildProcess => Object.assign(new EventEmitter() as unknown as ChildProcess, { pid: 4245, stdout: null, stderr: null, kill: () => true });
type Op = { key: string; id: string; mags?: number[]; elapsed?: number };
const heard = (c: TestClient, id: number) => c.inbox.events.filter((e) => e.name === 'AvatarActiveSpells')
  .map((e) => e.value as { id: number; add: Op[]; remove: Op[] }).filter((v) => v.id === id)
  .flatMap((v) => [...v.add.map((x) => `+${x.id}`), ...v.remove.map((x) => `-${x.id}`)]).sort();
const opOf = (c: TestClient, rec: string) => c.inbox.events.filter((e) => e.name === 'AvatarActiveSpells')
  .flatMap((e) => (e.value as { add: Op[] }).add).find((o) => o.id === rec);
const put = (peer: TestClient, id: number, rec: string) => peer.sendEvent('AvatarEffectsBatch',
  { entries: [{ id, effectsAdd: [{ id: rec, effects: [0], mags: [20] }] }] });
const ended = (peer: TestClient, id: number, rec: string) => peer.sendEvent('AvatarEffectsBatch',
  { entries: [{ id, effectsRemove: [{ id: rec }] }] });
const until = async (what: string, ok: () => boolean, ms = 5_000) => {
  for (const by = Date.now() + ms; Date.now() < by;) { if (ok()) return; await new Promise((r) => setTimeout(r, 20)); }
  assert.fail(what);
};
const told = (c: TestClient, rec: string, side: 'add' | 'remove') => c.inbox.events.filter((e) => e.name === 'SelfActiveSpells'
  && ((e.value as Record<string, Op[]>)[side] ?? []).some((o) => o.id === rec)).length;

test('on the wire: a new sim peer is told what each player is under, the world\'s and their own, and for how long already', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peerIn = async (name: string) => {
    const p = await TestClient.simPeer(server.port, PASS, name);
    t.after(() => p.close());
    p.sendCellChange('0,0', 0, 0, 0);
    await p.waitEvent('ActorAuthorityGrant');
    return p;
  };
  const old = await peerIn('Peer');
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const id = a.playerId = (await a.joinAsNew('Shielded')).playerId as number;
  await a.waitEvent('JournalSync');
  a.sendCellChange('0,0', 10, 0, 0);
  await until('in the cell', () => server.roster.get(id)?.cellKey === '0,0');
  server.playerStore.getCached(server.roster.get(id)!.charId)!.spells = ['own_levitate'];
  for (const rec of ['friend_shield', 'enemy_drain', 'enemy_poison', 'friend_light']) put(old, id, rec);
  ended(old, id, 'enemy_drain');                                                                   // ran out on the peer
  await until('the owner heard the last of them', () => told(a, 'friend_light', 'add') === 1 && told(a, 'enemy_drain', 'remove') === 1);
  a.sendEvent('PlayerActiveSpells', { add: [{ key: '7', id: 'own_levitate', effects: [0] }],
    remove: [{ key: '3', id: 'enemy_poison' }] });                                                 // the player cured this one
  await old.waitEvent('AvatarActiveSpells', undefined, 3_000);
  await new Promise((r) => setTimeout(r, 1_100));
  old.close();
  await a.waitEvent('ActorAuthorityInfo', (v) => (v as { holderId?: number }).holderId === undefined);

  const fresh = await peerIn('Peer2');
  await until('the new peer hears of them', () => heard(fresh, id).length > 0, 3_000);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(heard(fresh, id), ['+friend_light', '+friend_shield', '+own_levitate']);
  const shield = opOf(fresh, 'friend_shield')!;
  assert.deepEqual(shield.mags, [20], 'the strength it was rolled with');
  assert.ok(shield.elapsed! >= 1 && shield.elapsed! < 20, `it has run for a second already: ${shield.elapsed}`);
  assert.ok(opOf(fresh, 'own_levitate')!.elapsed! >= 1, 'and so has the player\'s own');

  ended(fresh, id, 'friend_shield');
  await until('the owner hears it end from the new peer', () => told(a, 'friend_shield', 'remove') === 1);
  fresh.close();
  await a.waitEvent('ActorAuthorityInfo', (v) => (v as { holderId?: number }).holderId === undefined);
  const third = await peerIn('Peer3');
  await until('the third peer hears of the rest', () => heard(third, id).length > 0, 3_000);
  assert.deepEqual(heard(third, id), ['+friend_light', '+own_levitate']);

  // Findings 2040, 2041: what Dagoth Ur's Wrath does to the attributes is over in a frame (`once`), and somebody dispelled the player's own Levitate (`own`).
  third.sendEvent('AvatarEffectsBatch', { entries: [{ id, effectsAdd: [{ id: 'wrath of dagoth', effects: [2], mags: [5], once: true }],
    effectsRemove: [{ id: 'own_levitate', own: true }, { id: 'friend_light', own: 'yes' }] }] });
  await until('the owner hears of both', () => told(a, 'wrath of dagoth', 'add') === 1 && told(a, 'own_levitate', 'remove') === 1);
  const last = a.inbox.events.filter((e) => e.name === 'SelfActiveSpells').at(-1)!.value as Record<string, { id: string; once?: boolean; own?: boolean; mags?: number[] }[]>;
  assert.equal(last.add![0]!.once, true);
  assert.deepEqual(last.add![0]!.mags, [5]);
  assert.deepEqual(last.remove!.map((o) => o.own), [true, undefined], 'said only of the one that was taken off');
  third.close();
  await a.waitEvent('ActorAuthorityInfo', (v) => (v as { holderId?: number }).holderId === undefined);
  const fourth = await peerIn('Peer4');
  await until('the fourth peer hears of the rest', () => heard(fourth, id).length > 0, 3_000);
  assert.deepEqual(heard(fourth, id), ['+own_levitate'], 'what was over at once is not put on again; the player\'s own ends by their page\'s word');
});

test('on the wire: what the world put on a player goes with them across a border between two peers, once, and ends on both', async (t) => {
  const spawned: string[] = [];
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 },
      simPeer: { regions: [{ id: 'west', rects: [[-100, -100, -1, 100]] }, { id: 'east', rects: [[0, -100, 100, 100]] }] as never, warmSpare: false } },
    simPeerSpawner: (key) => { spawned.push(key); return fakeChild(); } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  const p = await TestClient.connect(server.port);
  t.after(() => p.close());
  const id = p.playerId = (await p.joinAsNew('Crosser')).playerId as number;
  await p.waitEvent('PlayerList');
  p.sendCellChange('-1,0', -100, 10, 0);
  await until('west spawned', () => spawned.includes('west'), 15_000);
  const west = await TestClient.simPeer(server.port, PASS, 'simpeer-west');
  t.after(() => west.close());
  await until('east spawned', () => spawned.includes('east'), 15_000);
  const east = await TestClient.simPeer(server.port, PASS, 'simpeer-east');
  t.after(() => east.close());
  await west.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '-1,0', 15_000);

  // At the border both peers drive a body of the player: a blow on either side meets the same Shield.
  put(west, id, 'friend_shield');
  await until('the peer across the border hears it too', () => heard(east, id).includes('+friend_shield'), 3_000);
  assert.deepEqual(heard(west, id), [], 'the peer that saw it land is not told');

  // Far from east's ground only west knows; east is told when the player comes near.
  p.sendCellChange('-9,0', -70_000, 10, 0);
  await until('far off', () => server.roster.get(id)?.cellKey === '-9,0');
  await new Promise((r) => setTimeout(r, 2_500)); // a pass (2 s)
  put(west, id, 'enemy_drain');
  await until('the owner hears it', () => told(p, 'enemy_drain', 'add') === 1);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!heard(east, id).includes('+enemy_drain'));
  p.sendCellChange('0,0', 100, 10, 0);
  await until('east hears it when the player arrives', () => heard(east, id).includes('+enemy_drain'), 8_000);
  await new Promise((r) => setTimeout(r, 2_500));
  assert.deepEqual(heard(east, id), ['+enemy_drain', '+friend_shield'], 'each of them once');
  assert.deepEqual(heard(west, id), [], 'and west, which has them, nothing');

  ended(east, id, 'friend_shield');
  await until('dispelled on the east side, it ends on the west body too', () => heard(west, id).includes('-friend_shield'), 3_000);
  assert.deepEqual(heard(west, id), ['-friend_shield']);
});
