// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 774: THE ASSASSIN STANDS THERE AND SOMEBODY JOINS OR LEAVES THE PARTY. What a character's script places
// beside them (PlaceAtPC: the Dark Brotherhood's assassins, a rest ambush, a quest's hunters) is private to the world they
// saw at that moment. A party changes whose world that is; the one who is attacked must not lose the attacker by it, and
// who walks with them must see what they fight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, evs, questWorld, settle, type Body } from './questmpworld';

type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const ASSASSIN = 'db_assassin1';
let temp = 0;

/** The character's script places an assassin; the simulator makes it and names it. `meanwhile`: before it has a name. */
async function ambush(w: World, p: Who, meanwhile?: () => Promise<void>): Promise<number> {
  const at = { recordId: ASSASSIN, cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true };
  p.c.sendEvent('ObjectSpawnRequest', { ...at, tempId: ++temp });
  await w.peer.waitUntil(() => evs(w.peer, 'QuestSpawn').some((v) => v['forId'] === p.id), 'the ask');
  await meanwhile?.();
  const tempId = 1000 + ++temp;
  w.peer.sendEvent('ObjectSpawnRequest', { ...at, tempId, forId: p.id });
  const netId = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
  await settle(200);
  return netId;
}
/** Whether it stands on this player's screen, by the events in order. */
const shows = (p: Who, net: number): boolean => {
  let on = false;
  for (const e of p.c.inbox.events) {
    const v = e.value as Body;
    if (e.name === 'ObjectPlace' && v['netId'] === net) on = true;
    if (e.name === 'ObjectDelete' && v['net'] === net) on = false;
    if (e.name === 'WorldCellState' && v['cellKey'] === CELL) on = ((v['placed'] as Body[] | undefined) ?? []).some((o) => o['netId'] === net);
  }
  return on;
};
/** Whether the player's body on the simulator meets it: it carries the key the assassin stands under. */
const meets = (w: World, p: Who, owner: Who): boolean =>
  [evs(w.peer, 'AvatarOwn').filter((v) => v['id'] === p.id).at(-1)?.['own'] ?? []].flat().includes(`own:${owner.charId}`);
const can = (w: World, p: Who, net: number): boolean => w.server.world.refPresentFor(w.server.roster.get(p.id)!, CELL, `n:${net}`);
const all = (w: World, p: Who, owner: Who, net: number): boolean[] => [shows(p, net), can(w, p, net), meets(w, p, owner)];
const YES = [true, true, true], NO = [false, false, false];

test('finding 774: attacked, they join a friend: the assassin is still there for them, and for the friend; not for a stranger', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo'), c = await w.join('Cy');
  const net = await ambush(w, b);
  assert.deepEqual(all(w, b, b, net), YES);
  assert.deepEqual(all(w, a, b, net), NO);
  await w.party(a, b);
  await settle(300);
  assert.deepEqual(all(w, b, b, net), YES, 'whom it was sent for');
  assert.deepEqual(all(w, a, b, net), YES, 'the friend beside them');
  assert.deepEqual(all(w, c, b, net), NO, 'a stranger');
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  await settle(400);
  assert.deepEqual(all(w, b, b, net), YES, 'after they have parted');
  assert.deepEqual(all(w, a, b, net), NO, 'the friend, after they have parted');
});

test('finding 774: a friend joins the one who is attacked: they see the assassin, and no longer once they leave', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  const net = await ambush(w, a);
  await w.party(a, b);
  await settle(300);
  assert.deepEqual(all(w, b, a, net), YES);
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  await settle(400);
  assert.deepEqual(all(w, b, a, net), NO);
  assert.deepEqual(all(w, a, a, net), YES);
});

test('finding 774: placed while they walked together, for the friend: both keep seeing it as long as they are together', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await settle(300);
  const net = await ambush(w, b);
  assert.equal(shows(a, net) && shows(b, net), true);
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  await settle(400);
  assert.equal(shows(b, net) && can(w, b, net), true, 'it was sent for them');
});

test('finding 774: a dead one is shown as a body to the friend who joins', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  const net = await ambush(w, a);
  w.peer.sendEvent('ActorDeath', { net, cellKey: CELL, epoch: w.epoch, deathNo: 1, killerPlayerId: a.id, killedRecordId: ASSASSIN });
  await a.c.waitEvent('ActorDeath');
  await settle(100);
  b.c.inbox.events.length = 0;
  await w.party(a, b);
  await settle(300);
  const names = b.c.inbox.events.filter((e) => ['ObjectPlace', 'ActorDeath'].includes(e.name) && [(e.value as Body)['netId'], (e.value as Body)['net']].includes(net)).map((e) => e.name);
  assert.deepEqual(names, ['ObjectPlace', 'ActorDeath']);
});

test('finding 774: the party forms, or the leader walks in, before the assassin has a name', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo'), c = await w.join('Cy');
  const net = await ambush(w, b, async () => { await w.party(a, b); await settle(200); });
  assert.deepEqual([all(w, b, b, net), all(w, a, b, net), all(w, c, b, net)], [YES, YES, NO]);
});

test('the connection of the one it is sent for drops before it has a name: it is theirs when they are back, or nobody\'s', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  let again: Who | undefined;
  const net = await ambush(w, b, async () => { b.c.close(); await settle(200); again = await w.join('Bo', true); });
  await settle(2500);
  const there = shows(again!, net);
  assert.equal(can(w, again!, net), there, 'what stands on their screen can be fought');
  assert.deepEqual([shows(a, net), can(w, a, net)], [false, false], 'nobody else has it');
  assert.equal(there, true);
});
