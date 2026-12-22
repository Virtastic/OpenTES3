// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 682): a party that splits and meets again while one of them is in a private
// fight: the fight's copy goes with its people into the world they stand in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', OLD = 'c:90:1', FAR = '6,6';
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
const fact = (w: GroupWorld, f: Friend, ref: string) => w.server.world.viewerFacts?.(f.charId, CELL)?.[ref];
const live = (w: GroupWorld, ref: string) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === ref && v.state === 'live');

test('finding 682: the leader walks in on a friend\'s private fight: they all fight the one copy', async (t) => {
  const w = await groupWorld(t);
  const b = await w.join('Brannoc'), a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, b, c);
  await w.walk(a, FAR); await w.walk(c, FAR);
  await settle(1800); // past the grace: Brannoc is alone in their own world
  w.blow(b, 50);
  await settle(300);
  assert.equal(live(w, X).length, 1);
  await w.walk(a, CELL); await w.walk(c, CELL);
  await settle(2500); // the 2 s sweep has run
  const copies = live(w, X);
  assert.equal(copies.length, 1, 'the fight goes on');
  for (const p of [a, b, c]) assert.equal(tag(w, p), copies[0]!.phase, `${p.name} stands in it`);
  w.copyDies(copies[0]!.phase, 50, c);
  await settle(400);
  for (const p of [a, b, c]) assert.deepEqual(fact(w, p, X), { t: 'dead' }, `${p.name}: killed together`);
});

test('finding 682: the leader leaves in the middle of the fight: the others fight on', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  assert.equal(w.server.phaseFacts.set(a.charId, CELL, OLD, { t: 'dead' }), true); // Avis's world differs here
  w.party(a, b, c);
  await settle();
  w.blow(a, 50);
  await settle(300);
  assert.equal(live(w, X).length, 1);
  await w.walk(a, FAR);
  await settle(4500); // the grace, then the sweep
  const copies = live(w, X);
  assert.equal(copies.length, 1, 'the fight goes on');
  for (const p of [b, c]) assert.equal(tag(w, p), copies[0]!.phase, `${p.name} stands in it`);
});

test('finding 682: the party syncs to another member in the middle of the fight, who once had other business here', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
  assert.equal(w.server.phaseFacts.set(b.charId, CELL, OLD, { t: 'dead' }), true);
  w.party(a, b, c, d);
  await settle();
  w.blow(d, 50);
  await settle(300);
  const before = live(w, X)[0]!.phase;
  w.peer.inbox.events.length = 0;
  assert.equal(w.server.social.partySync(a.me, b.me.accountKey), 'ok');
  await settle(2500);
  const copies = live(w, X);
  assert.equal(copies.length, 1, 'the fight goes on');
  assert.notEqual(copies[0]!.phase, before, 'in Brannoc\'s world');
  for (const p of [a, b, c, d]) assert.equal(tag(w, p), copies[0]!.phase, `${p.name} stands in it`);
  // The peer moves the body it has: told the new phase before any cell state that leaves the copy
  // out (it would take the body away and stand a new one up at the opponent's old place).
  const seen = w.peer.inbox.events.filter((e) => e.name === 'VariantRehome' || (e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === CELL));
  assert.equal(seen[0]?.name, 'VariantRehome', seen.map((e) => e.name).join(','));
  for (const e of seen.filter((x) => x.name === 'WorldCellState')) {
    assert.deepEqual(((e.value as Body)['variants'] as Body[] | undefined)?.map((v) => [v['ref'], v['phase']]), [[X, copies[0]!.phase]]);
  }
});

test('finding 682: a friend who only looked in on the fight is out of it when they walk away', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const c = await w.join('Cyra');
  w.party(a, b, c);
  await w.walk(c, FAR);
  await settle(1800);
  w.blow(a, 50);
  await settle(300);
  await w.walk(c, CELL);
  await settle(2200);
  assert.equal(fact(w, c, X)?.t, 'forked', 'Cyra is in the fight');
  await w.walk(c, FAR);
  await settle(4500);
  assert.equal(fact(w, c, X), undefined, 'and out of it');
  assert.equal(live(w, X).length, 1, 'the others fight on');
  w.copyDies(live(w, X)[0]!.phase, 50, b);
  await settle(400);
  assert.deepEqual(fact(w, a, X), { t: 'dead' });
  assert.equal(fact(w, c, X), undefined, 'he is alive in Cyra\'s world');
});
