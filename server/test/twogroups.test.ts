// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (rooms lane): TWO PARTIES IN ONE QUEST ROOM AT ONCE. Every other group test plays one party. Two
// pairs strike the same quest opponent, one pair wins and walks out, a stranger looks on: whose copy is
// where, who can finish it, and what the pair that stays sees when the other leaves and comes back.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', Y = 'c:52:1', AWAY = '9,9';
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
const fact = (w: GroupWorld, f: Friend, ref = X) => w.server.world.viewerFacts?.(f.charId, CELL)?.[ref];
const forkOf = (w: GroupWorld, f: Friend) => w.server.forks.all().find((x) => x.members.includes(f.charId));
const live = (w: GroupWorld, phase: string, ref = X) => w.server.world.variants.get(CELL, ref, phase)?.state;
/** What `f`'s screen was told about the opponent since the last look. */
const told = (f: Friend, index = 50): string[] => {
  const out = f.c.inbox.events.filter((e) => {
    const v = e.value as { ref?: { __refnum?: { index?: number } }; vphase?: string };
    return ['ObjectEnabled', 'ActorDeath', 'CellSnapshotReplace'].includes(e.name) && (e.name === 'CellSnapshotReplace' || v.ref?.__refnum?.index === index);
  }).map((e) => `${e.name} ${JSON.stringify((e.value as { enabled?: boolean }).enabled ?? '')}`);
  f.c.inbox.events.length = 0;
  return out;
};

async function room(t: TestContext) {
  const w = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 32, loginPerMinPerIp: 60 } });
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas'), e = await w.join('Edwin');
  w.party(a, b);
  w.party(c, d);
  await settle();
  w.blow(a, 50);
  await until(() => forkOf(w, a) !== undefined, 'the first pair fights');
  w.blow(c, 50);
  await until(() => forkOf(w, c) !== undefined, 'the second pair fights');
  await settle(300);
  return { w, a, b, c, d, e };
}

test('two pairs strike the same opponent: a copy each, the stranger has the one everybody meets', async (t) => {
  const { w, a, b, c, d, e } = await room(t);
  const one = forkOf(w, a)!, two = forkOf(w, c)!;
  assert.equal(w.server.forks.size, 2);
  assert.notEqual(one.phase, two.phase);
  assert.deepEqual([...one.members].sort(), [a.charId, b.charId].sort());
  assert.deepEqual([...two.members].sort(), [c.charId, d.charId].sort());
  for (const p of [a, b]) assert.equal(tag(w, p), one.phase, p.name);
  for (const p of [c, d]) assert.equal(tag(w, p), two.phase, p.name);
  assert.notEqual(tag(w, e), one.phase);
  assert.notEqual(tag(w, e), two.phase);
  assert.equal(live(w, one.phase), 'live');
  assert.equal(live(w, two.phase), 'live');
  // A second opponent joins the one fight it was struck in.
  w.blow(d, 52);
  await settle(300);
  assert.equal(w.server.forks.size, 2);
  assert.equal(live(w, two.phase, Y), 'live');
  assert.equal(live(w, one.phase, Y), undefined, 'not in the other pair\'s');
});

test('one pair wins and walks out: the other pair\'s fight, copy and screens are as they were', async (t) => {
  const { w, a, b, c, d, e } = await room(t);
  const one = forkOf(w, a)!, two = forkOf(w, c)!;
  for (const f of [a, c, d, e]) told(f);
  w.copyDies(one.phase, 50, b);
  await settle(400);
  assert.ok(told(a).some((x) => x.startsWith('ActorDeath')), 'the winners see him fall');
  for (const p of [a, b]) assert.deepEqual(fact(w, p), { t: 'dead' }, `${p.name} won`);
  for (const p of [c, d]) assert.equal(fact(w, p)?.t, 'forked', `${p.name} still fights`);
  assert.equal(fact(w, e), undefined);
  await w.walk(a, AWAY);
  await w.walk(b, AWAY);
  await settle(4500); // two of the sweeps that retire copies
  assert.equal(live(w, two.phase), 'live');
  for (const p of [c, d]) assert.equal(tag(w, p), two.phase, p.name);
  for (const f of [c, d, e]) assert.deepEqual(told(f), [], `${f.name}'s screen was not touched`);

  // The winners come back to look on: their own world, where he is dead.
  await w.walk(a, CELL);
  await settle(300);
  assert.deepEqual(fact(w, a), { t: 'dead' });
  assert.notEqual(tag(w, a), two.phase);
  assert.deepEqual(told(c), []);

  // One of the second pair goes for help; the other finishes it: both have it.
  await w.walk(c, AWAY);
  await settle(300);
  assert.equal(live(w, two.phase), 'live', 'Dralas fights on');
  w.copyDies(two.phase, 50, d);
  await settle(400);
  assert.deepEqual(fact(w, d), { t: 'dead' });
  assert.equal(fact(w, e), undefined);
  assert.deepEqual(told(e), [], 'the stranger saw nothing of it');
});

test('the pairs become one party in mid-fight: one opponent for the four of them', async (t) => {
  const { w, a, b, c, d } = await room(t);
  w.server.social.partyLeave(c.me.accountKey);
  w.server.social.partyLeave(d.me.accountKey);
  w.party(a, c, d);
  await settle(2500);
  const tags = new Set([a, b, c, d].map((p) => tag(w, p)));
  assert.equal(tags.size, 1, `they stand in ${tags.size} worlds`);
  assert.equal(w.server.forks.size, 1);
  w.copyDies(forkOf(w, a)!.phase, 50, d);
  await settle(400);
  for (const p of [a, b, c, d]) assert.deepEqual(fact(w, p), { t: 'dead' }, p.name);
});
