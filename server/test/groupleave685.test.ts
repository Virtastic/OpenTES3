// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 685): THE PARTY CHANGES IN THE MIDDLE OF A PRIVATE FIGHT (phase/fork.ts). A
// friend who no longer stands in the world the copies are in is out of the fight, with what it left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', Y = 'c:52:1', OLD = 'c:90:1', FAR = '40,40';
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
const fact = (w: GroupWorld, f: Friend, ref: string) => w.server.phaseFacts && w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[ref];
const live = (w: GroupWorld, ref: string) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === ref && v.state === 'live');
const inFight = (w: GroupWorld, f: Friend, ref: string) => live(w, ref).some((v) => v.phase === tag(w, f));

test('finding 685: kicked from the party mid-fight: the opponent is not gone from their world', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  assert.equal(w.server.phaseFacts.set(c.charId, CELL, OLD, { t: 'dead' }), true); // her story differs here
  w.party(a, b, c);
  await settle();
  w.blow(b, 50);
  await settle(300);
  for (const p of [a, b, c]) assert.ok(inFight(w, p, X), `${p.name} fights`);
  assert.equal(w.server.social.partyKick(a.me, c.me.accountKey), 'ok');
  await until(() => fact(w, c, X) === undefined, 'he stands in Cyra\'s own world again', 8000);
  for (const p of [a, b]) assert.ok(inFight(w, p, X), `${p.name} still fights`);
  // They can fight him on their own, and the two fights are two.
  w.blow(c, 50);
  await until(() => inFight(w, c, X), 'Cyra\'s own fight', 4000);
  assert.equal(live(w, X).length, 2);
  w.copyDies(tag(w, a)!, 50, b);
  await settle(400);
  for (const p of [a, b]) assert.deepEqual(fact(w, p, X), { t: 'dead' }, p.name);
  assert.equal(fact(w, c, X)?.t, 'forked', 'Cyra\'s goes on');
});

test('finding 685: the leader\'s connection drops: whoever does not stand with the others gets the opponent back', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  assert.equal(w.server.phaseFacts.set(c.charId, CELL, OLD, { t: 'dead' }), true);
  w.party(a, b, c);
  await settle();
  w.blow(c, 50);
  await settle(300);
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'Avis is gone');
  await until(() => [b, c].filter((p) => inFight(w, p, X)).length === 1, 'they no longer share a world', 8000);
  const out = [b, c].find((p) => !inFight(w, p, X))!;
  await until(() => fact(w, out, X) === undefined, 'nobody is left without him', 8000);
  assert.equal([b, c].filter((p) => inFight(w, p, X)).length, 1, 'the fight goes on for the other');
  // One blow, and he fights them too.
  w.blow(out, 50);
  await until(() => [b, c].every((p) => inFight(w, p, X)), 'both fight him, each their own copy', 4000);
});

test('finding 685: who helped kill the first of two and left before the second fell keeps the kill', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b, c);
  await w.walk(c, FAR);
  await settle(1800);
  w.blow(a, 50);
  await settle(200);
  w.blow(b, 52, 'townswoman');
  await settle(300);
  await w.walk(c, CELL); // Cyra comes to help
  await until(() => fact(w, c, X)?.t === 'forked' && fact(w, c, Y)?.t === 'forked', 'Cyra is in the fight');
  w.copyDies(tag(w, a)!, 50, c);
  await settle(300);
  await w.walk(c, FAR);
  await until(() => fact(w, c, Y) === undefined, 'and out of it');
  assert.deepEqual(fact(w, c, X), { t: 'dead' }, 'the one Cyra killed stays dead');
  assert.equal(w.server.playerStore.getCached(c.charId)?.kills?.['townsman'], 1);
  assert.equal(live(w, Y).length, 1, 'the others fight on');
});

test('finding 685: the leader was away from the keyboard at the first blow and leaves: the kill is not theirs', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b, c);
  w.awake(a, false);
  await settle();
  w.blow(c, 50);
  await settle(300);
  assert.equal(fact(w, a, X)?.t, 'forked', 'the fight stands in Avis\'s world');
  await w.walk(a, FAR);
  await until(() => fact(w, a, X) === undefined, 'Avis is out of it', 8000);
  for (const p of [b, c]) assert.ok(inFight(w, p, X), `${p.name} still fights`);
  w.copyDies(tag(w, b)!, 50, b);
  await settle(400);
  for (const p of [b, c]) assert.deepEqual(fact(w, p, X), { t: 'dead' }, p.name);
  assert.equal(fact(w, a, X), undefined, 'he lives in Avis\'s world');
});
