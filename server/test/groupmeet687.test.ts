// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 687): friends who are each in a private fight of their own, with the same opponent,
// when they meet (the leader arrives, or they become a party): one fight, and nobody's blows are lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE_PHASE } from '../src/phase/peertags';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', Z = 'c:51:1', FAR = '6,6';
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
const own = (w: GroupWorld, f: Friend, ref = X) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[ref];
const live = (w: GroupWorld, ref = X) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === ref && v.state === 'live');
const wound = (w: GroupWorld, phase: string, c: number, index = 50) => w.peer.sendEvent('ActorStatsDynamic',
  { ref: contentRef(index), cellKey: CELL, epoch: w.epoch, vphase: phase, hp: { c, b: 100 }, mp: { c: 0, b: 0 }, ft: { c: 1, b: 1 } });
const hp = (w: GroupWorld, phase: string, ref = X) => w.server.world.variants.get(CELL, ref, phase)?.stats?.hp?.c;

/** Brannoc and Cyra, who do not share a world, each strike the same townsman; `bHp` and `cHp` is what is left of each copy. */
async function twoFights(w: GroupWorld, b: Friend, c: Friend, bHp: number, cHp: number): Promise<{ kb: string; kc: string }> {
  w.blow(b, 50);
  await until(() => live(w).length === 1, 'Brannoc\'s fight');
  const kb = tag(w, b)!;
  w.blow(c, 50);
  await until(() => live(w).length === 2, 'and Cyra\'s own');
  const kc = tag(w, c)!;
  assert.notEqual(kb, kc);
  wound(w, kb, bHp); wound(w, kc, cHp);
  await until(() => hp(w, kb) === bHp && hp(w, kc) === cHp, 'the wounds are known');
  await settle(2200); // a sweep has seen them
  return { kb, kc };
}

/** All of them stand in one world with one living X, who has `left` health; no fight is left over beside it. */
async function oneFight(w: GroupWorld, who: Friend[], left: number): Promise<string> {
  await settle(2500); // the 2 s sweep
  assert.equal(live(w).length, 1, 'one opponent');
  const k = live(w)[0]!.phase;
  for (const p of who) assert.equal(tag(w, p), k, `${p.name} stands in the fight`);
  assert.equal(hp(w, k), left, 'the wounds of the copy that was worse off');
  assert.equal(w.server.forks.all().length, 1, 'one fight');
  return k;
}

for (const [bHp, cHp] of [[80, 15], [15, 80]] as const) {
  test(`finding 687: two friends each in their own fight with him when the leader arrives (${bHp} and ${cHp} left)`, async (t) => {
    const w = await groupWorld(t);
    const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
    assert.equal(w.server.phaseFacts.set(c.charId, CELL, 'c:91:1', { t: 'dead' }), true); // their stories differ here (finding 684)
    w.party(a, b, c);
    await until(() => tag(w, c) === BASE_PHASE, 'Cyra follows Avis');
    await w.walk(a, FAR);
    await until(() => tag(w, c) !== BASE_PHASE, 'and stands in their own story again');
    await twoFights(w, b, c, bHp, cHp);
    await w.walk(a, CELL);
    const k = await oneFight(w, [a, b, c], 15);
    w.copyDies(k, 50, c);
    await until(() => [a, b, c].every((f) => own(w, f)?.t === 'dead'), 'killed together');
  });
}

test('finding 687: two who each fight him become a party in the middle of it', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await twoFights(w, a, b, 90, 10);
  w.party(a, b);
  const k = await oneFight(w, [a, b], 10);
  w.copyDies(k, 50, a);
  await until(() => [a, b].every((f) => own(w, f)?.t === 'dead'), 'killed together');
});

for (const second of ['Avis', 'Brannoc'] as const) test(`finding 687: ${second} also fights his friend: the second opponent is there for both`, async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const { kb: ka, kc: kb } = await twoFights(w, a, b, 90, 10);
  const [who, theirs] = second === 'Avis' ? [a, ka] : [b, kb];
  w.blow(who, 51);
  await until(() => live(w, Z).length === 1 && live(w, Z)[0]!.phase === theirs, `${second} fights both`);
  wound(w, theirs, 40, 51);
  await settle(2200);
  w.party(a, b);
  const k = await oneFight(w, [a, b], 10);
  assert.deepEqual(live(w, Z).map((v) => [v.phase, v.stats?.hp?.c]), [[k, 40]], 'and Z, with his wounds');
  w.copyDies(k, 50, a);
  await settle(300);
  w.copyDies(k, 51, b);
  await until(() => [a, b].every((f) => own(w, f)?.t === 'dead' && own(w, f, Z)?.t === 'dead'), 'both dead for both');
  assert.equal(w.server.forks.size, 0);
});
