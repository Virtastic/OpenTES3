// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 686): an NPC a quest gave an item to (or took one from) could not be fought by that
// character: the fight was refused for the `invDelta` fact and the blow fell nowhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1';
const GIFT = { t: 'invDelta', items: { "therana's skirt": 1 } } as const;
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
const copy = (w: GroupWorld) => w.server.world.variants.get(CELL, X, w.server.forks.all()[0]?.phase ?? '');

/** What the newest cell view the sim peer got says the copy of X carries beyond the NPC's own things. */
const rowInv = (w: GroupWorld) => w.peer.inbox.events.map((e) => (e.value as { variants?: { ref: string; inv?: Record<string, number> }[] } | undefined)?.variants)
  .filter((v) => Array.isArray(v)).at(-1)?.map((v) => v.inv).find((i) => i !== undefined);

test('finding 686: the NPC who was given a quest item can be fought, has the item in the fight, and is dead after it', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  assert.equal(w.server.phaseFacts.set(a.charId, CELL, X, GIFT), true);
  await settle();
  w.peer.sendEvent('ActorForkRequest', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), recordId: 'townsman', playerId: a.id, hp: { c: 70, b: 100 }, token: 7 });
  await until(() => eventsOf(w.peer, 'ActorForkResult').length > 0, 'the peer is answered');
  assert.equal(eventsOf(w.peer, 'ActorForkResult')[0]!['why'], 'forked');
  await until(() => copy(w)?.state === 'live', 'the copy fights');
  assert.equal(tag(w, a), copy(w)!.phase);
  await until(() => rowInv(w) !== undefined, 'the peer is told what the copy carries');
  assert.deepEqual(rowInv(w), GIFT.items);
  w.copyDies(copy(w)!.phase, 50, a);
  await until(() => own(w, a)?.t === 'dead', 'dead for Avis');
});

test('finding 686: the fight is dropped: the NPC is back for the player, with the item', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  assert.equal(w.server.phaseFacts.set(a.charId, CELL, X, GIFT), true);
  await settle();
  w.blow(a, 50);
  await until(() => w.server.forks.size === 1, 'the fight started');
  await settle(300);
  const from = eventsOf(a.c, 'ObjectEnabled').length;
  assert.ok(w.server.forks.staffEnd(w.server.forks.all()[0]!.id, 'test'));
  await until(() => own(w, a)?.t === 'invDelta', 'the quest\'s item is his again');
  assert.deepEqual(own(w, a), GIFT);
  await until(() => eventsOf(a.c, 'ObjectEnabled').length > from, 'he stands up on the player\'s screen (OT3-816)');
});

test('finding 686: two friends who both did the quest fight him together, and both have killed him', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  for (const f of [a, b]) assert.equal(w.server.phaseFacts.set(f.charId, CELL, X, GIFT), true);
  w.party(a, b, c); // Cyra never did it
  await settle();
  w.blow(b, 50);
  await until(() => copy(w)?.state === 'live', 'the copy fights');
  for (const f of [a, b, c]) assert.equal(tag(w, f), copy(w)!.phase, `${f.name} stands in the fight`);
  w.copyDies(copy(w)!.phase, 50, b);
  await until(() => [a, b, c].every((f) => own(w, f)?.t === 'dead'), 'dead for all three');
});
