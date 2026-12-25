// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2271: A FRIEND WHO IS PAST THE QUEST KILLS THE ONE YOU STILL HAVE TO TALK TO. Both have the quest in their journal, so they
// counted as friends on one quest and the death was shared: the giver was gone for good for whoever had not finished. Whoever is past
// every line he had there is no longer on it with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, until, contentRef, eventsOf, settle, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const FAR = '40,40', KEY = 'c:50:1';
const TABLES = { 'story-talk.json': { spymaster: [['orders', 5, 13]] } };
type T = Parameters<typeof groupWorld>[0];
const fact = (w: GroupWorld, f: Friend) => w.server.world.viewerFacts?.(f.charId, CELL)?.[KEY]?.t;
const kills = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.kills?.['spymaster'] ?? 0;
const quest = async (w: GroupWorld, f: Friend, index: number): Promise<void> => {
  f.c.sendEvent('JournalEntry', { questId: 'orders', index });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.['orders'] === index, `${f.name} at ${index}`);
};
/** The first of `who` begins the private fight in which he falls; all of them land a blow. */
const strike = async (w: GroupWorld, who: Friend[]): Promise<void> => {
  for (const f of who) w.awake(f);
  w.blow(who[0]!, 50, 'spymaster');
  await until(() => w.server.forks.size === 1, 'the private fight');
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: 1,
    killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id, killedRecordId: 'spymaster', hitters: who.map((h) => h.id) });
  await until(() => w.server.forks.size === 0, 'he fell');
  await settle(200);
};
const pair = async (t: T, doneAt: number, leads: 'killer' | 'other') => {
  const w = await groupWorld(t, {}, {}, TABLES), done = await w.join('Done'), mid = await w.join('Mid');
  if (leads === 'killer') w.party(done, mid); else w.party(mid, done);
  await quest(w, done, doneAt); await quest(w, mid, 5);
  return { w, done, mid };
};

for (const leads of ['killer', 'other'] as const) test(`finding 2271: somebody past his last line kills him: he lives on for the friend in the middle of the quest (the ${leads} leads)`, async (t) => {
  const { w, done, mid } = await pair(t, 90, leads), stranger = await w.join('Stranger');
  stranger.c.inbox.events.length = 0;
  await strike(w, [done]);
  assert.deepEqual([fact(w, mid), kills(w, mid)], ['dead', 0], 'the body lies there while they stay, and is not their kill');
  assert.deepEqual([fact(w, stranger), kills(w, stranger)], [undefined, 0], 'a stranger has nothing to do with it');
  assert.deepEqual(eventsOf(stranger.c, 'ObjectEnabled'), []);
  await w.walk(mid, FAR);
  await until(() => fact(w, mid) === undefined, 'he stands again in the friend\'s own story');
  await w.walk(mid, CELL);
  await settle(2500);
  assert.deepEqual([fact(w, done), kills(w, done)], ['dead', 1], 'the killer meant it: he stays dead for them, once');
  w.server.social.partyLeave(mid.me.accountKey);
  await settle(2500);
  assert.deepEqual([fact(w, mid), fact(w, done)], [undefined, 'dead'], 'and so it is when the party parts');
  assert.equal(w.server.playerStore.getCached(mid.charId)?.journal?.['orders'], 5);
});

test('finding 2271: two who are both still within his lines share the death as before', async (t) => {
  const { w, done, mid } = await pair(t, 13, 'other');
  await strike(w, [done]);
  await w.walk(mid, FAR);
  await settle(5000);
  assert.deepEqual([fact(w, mid), fact(w, done)], ['dead', 'dead']);
});

test('finding 2271: whoever strikes a blow themselves has killed him, whatever they still needed', async (t) => {
  const { w, done, mid } = await pair(t, 90, 'other');
  await strike(w, [done, mid]);
  await w.walk(mid, FAR);
  await settle(5000);
  assert.deepEqual([fact(w, mid), kills(w, mid), fact(w, done), kills(w, done)], ['dead', 1, 'dead', 1]);
});
