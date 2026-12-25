// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 680, 681): a private fight (phase/fork.ts) started or joined by a party whose
// members differ: whose world the copy stands in, and who is in the fight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, eventsOf, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', Y = 'c:52:1', OLD = 'c:90:1';
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
const fact = (w: GroupWorld, f: Friend, ref: string) => w.server.world.viewerFacts?.(f.charId, CELL)?.[ref];

test('finding 680: three friends, the leader has a story of their own here: a follower\'s first blow starts the fight', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  // Avis killed somebody in this town before (their own world); Brannoc and Cyra did not.
  assert.equal(w.server.phaseFacts.set(a.charId, CELL, OLD, { t: 'dead' }), true);
  w.party(a, b, c);
  await settle();
  assert.equal(tag(w, b), tag(w, a), 'everybody stands in Avis\'s world');
  w.blow(b, 50);
  await settle(300);
  assert.equal(w.server.forks.size, 1, 'the fight started');
  const f = w.server.forks.all()[0]!;
  for (const p of [a, b, c]) assert.equal(tag(w, p), f.phase, `${p.name} stands in the phase the copy fights in`);
  assert.equal(w.server.world.variants.get(CELL, X, f.phase)?.state, 'live');
  assert.equal(eventsOf(b.c, 'ChatMessage').filter((m) => m['key'] === 'srv.fork.refused').length, 0, 'not told that too many stories unfold here');
  w.copyDies(f.phase, 50, b);
  await settle(400);
  for (const p of [a, b, c]) assert.deepEqual(fact(w, p, X), { t: 'dead' }, `${p.name}: killed together`);
  assert.equal(new Set([a, b, c].map((p) => tag(w, p))).size, 1, 'and they still share one world');
});

test('finding 680: the leader is away from the keyboard: a friend beside them can still start the fight', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b, c);
  w.awake(a, false);
  await settle();
  w.blow(c, 50);
  await settle(300);
  assert.equal(w.server.forks.size, 1, 'the fight started');
  const f = w.server.forks.all()[0]!;
  for (const p of [a, b, c]) assert.equal(tag(w, p), f.phase, `${p.name} stands in the phase the copy fights in`);
});

test('finding 680: a friend who killed him in their own story long ago opens the fight for the others', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  assert.equal(w.server.phaseFacts.set(b.charId, CELL, X, { t: 'dead' }), true);
  w.party(a, b, c);
  await settle();
  w.blow(b, 50);
  await settle(300);
  assert.equal(w.server.forks.size, 1, 'Brannoc\'s blow opens the fight in Avis\'s world');
  const f = w.server.forks.all()[0]!;
  assert.deepEqual([...f.members].sort(), [a.charId, c.charId].sort(), 'whose fight it is');
  for (const p of [a, b, c]) assert.equal(tag(w, p), f.phase);
  w.copyDies(f.phase, 50, b);
  await settle(400);
  for (const p of [a, b, c]) assert.deepEqual(fact(w, p, X), { t: 'dead' }, p.name);
});

test('finding 681: a friend who came after the first blow strikes a second opponent: one fight, the first copy stays', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  w.blow(a, 50);
  await settle(300);
  const f = w.server.forks.all()[0]!;
  const c = await w.join('Cyra'); // walks in on the fight
  w.party(a, c);
  await settle();
  assert.equal(tag(w, c), f.phase, 'Cyra stands in the fight');
  w.blow(c, 52);
  await settle(300);
  assert.deepEqual(w.server.forks.all().map((x) => x.id), [f.id], 'no second fight');
  assert.deepEqual([...f.actors.keys()].sort(), [X, Y].sort());
  for (const p of [a, b, c]) assert.equal(tag(w, p), f.phase, `${p.name}: the phase did not move`);
  assert.equal(w.server.world.variants.get(CELL, X, f.phase)?.state, 'live', 'the first copy still fights');
  await settle(2300); // the 2 s sweep
  assert.equal(w.server.world.variants.get(CELL, X, f.phase)?.state, 'live', 'and is not swept');
});

test('finding 681: the friend who came after the first blow loots the body with the others; one who had it before does not', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  w.blow(a, 50);
  await settle(300);
  const f = w.server.forks.all()[0]!;
  const c = await w.join('Cyra'), d = await w.join('Dralas');
  assert.equal(w.server.phaseFacts.set(d.charId, CELL, X, { t: 'dead' }), true); // Dralas killed him long ago
  w.party(a, c, d);
  await settle();
  w.peer.inbox.events.length = 0;
  w.copyDies(f.phase, 50, c);
  const ask = await w.peer.waitEvent('ContainerSeedAsk');
  assert.equal((ask.value as Body)['vphase'], f.phase);
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, vphase: f.phase, contents: [{ id: 'iron dagger', n: 1 }] });
  await settle(400);
  const body = async (who: Friend): Promise<string[]> => {
    who.c.inbox.events.length = 0;
    who.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
    await settle(300);
    return ((eventsOf(who.c, 'ContainerState').pop()?.['items'] ?? []) as { id: string }[]).map((i) => i.id);
  };
  assert.deepEqual(await body(a), ['iron dagger'], 'Avis struck first');
  assert.deepEqual(await body(c), ['iron dagger'], 'Cyra came later, and struck last');
  assert.deepEqual(await body(d), [], 'Dralas had his loot when he killed him');
  assert.deepEqual(fact(w, c, X), { t: 'dead' });
});
