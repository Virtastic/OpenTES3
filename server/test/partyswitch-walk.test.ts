// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHO LEAVES THE PARTY WHILE SOMEBODY WALKS WITH IT (OT3-2240). A quest NPC follows Avis; a friend who came along leaves the party,
// goes away or joins another one, and may come back. Whose is the NPC then?
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '20,20', ROAD = '0,1', LATER = '0,3';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: ['pilgrimage:10', 'pilgrimage:20'] } } };
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const tag = (w: GroupWorld, f: Friend, cell = f.me.cellKey!) => w.server.world.avatarPhaseKey(f.me, cell);
const onQuest = (w: GroupWorld, f: Friend) => w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
/** The peer saw the pilgrim walk on with Avis. */
const crosses = (w: GroupWorld, from: string, to: string, phase: string) => {
  const [x, y] = to.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number];
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: w.server.world['authority'].currentEpoch(from), ref: contentRef(50), vphase: phase, toCellKey: to, x, y, z: 0, rotZ: 0 });
};
async function setOut(t: TestContext, friendToo: boolean) {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  onQuest(w, a);
  if (friendToo) onQuest(w, b);
  w.party(a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  assert.equal(own(w, b)?.t, 'forked', 'they set out together');
  return { w, a, b, c };
}

for (const how of ['goes home', 'joins somebody else']) {
  test(`a friend who only walked along leaves the party and ${how}: the NPC is at home in their world while Avis walks on`, async (t) => {
    const { w, a, b, c } = await setOut(t, false);
    w.server.social.partyLeave(b.me.accountKey);
    if (how !== 'goes home') w.party(c, b);
    await w.walk(b, FAR);
    const K = live(w, CELL)[0]!.phase;
    await w.walk(a, ROAD);
    crosses(w, CELL, ROAD, K);
    await until(() => own(w, a)?.t === 'moved', 'Avis is on the road with him');
    await until(() => own(w, b) === undefined, 'he is not on the road in Brannoc\'s world', 12_000);
    await w.walk(b, CELL);
    await settle(2500);
    assert.equal(own(w, b), undefined, 'Brannoc finds him at home');
    assert.equal(live(w, ROAD).length, 1, 'Avis still walks with him');
  });
}

test('a friend who only walked along leaves the party but stays beside them: no copy goes from the screen, and he is home once they part', async (t) => {
  const { w, a, b } = await setOut(t, false);
  w.server.social.partyLeave(b.me.accountKey);
  await settle(4500);
  assert.equal(live(w, CELL).length, 1);
  assert.equal(tag(w, a), live(w, CELL)[0]!.phase, 'Avis stands with him');
  assert.ok(tag(w, b) === live(w, CELL)[0]!.phase || own(w, b) === undefined, 'Brannoc sees the walk, or the man at home; never nobody');
  await w.walk(b, FAR);
  await until(() => own(w, b) === undefined, 'home in Brannoc\'s world', 12_000);
  assert.equal(live(w, CELL).length, 1, 'Avis still has him');
});

test('two friends on the quest walk him; one leaves the party and goes: he is not led about by the other in their world', async (t) => {
  const { w, a, b } = await setOut(t, true);
  await settle(300);
  w.server.social.partyLeave(b.me.accountKey);
  await w.walk(b, FAR);
  const K = live(w, CELL)[0]!.phase;
  await w.walk(a, ROAD);
  crosses(w, CELL, ROAD, K);
  await until(() => own(w, a)?.t === 'moved', 'Avis is on the road with him');
  await settle(4500);
  await until(() => own(w, b) === undefined, 'he waits where the two parted', 12_000);
  assert.ok(w.server.playerStore.getCached(b.charId)?.escortWaits?.[X], 'and he still follows Brannoc');
  assert.equal(own(w, a)?.t, 'moved', 'Avis walks on with him');
  await w.walk(b, CELL);
  await until(() => live(w, CELL).some((v) => v.follow === b.id && v.phase === tag(w, b)), 'he goes with Brannoc from there', 20_000);
  assert.equal(live(w, ROAD).length, 1, 'Avis still has theirs');
});

test('the same on the road: he waits where they parted, not at home', async (t) => {
  const { w, a, b } = await setOut(t, true);
  const K = live(w, CELL)[0]!.phase;
  await w.walk(a, ROAD);
  await w.walk(b, ROAD);
  crosses(w, CELL, ROAD, K);
  await until(() => own(w, b)?.t === 'moved', 'both are on the road');
  await settle(2500);
  w.server.social.partyLeave(b.me.accountKey);
  await w.walk(b, FAR);
  await settle(2500);
  await w.walk(a, LATER);
  w.peer.sendCellChange(ROAD, 4096, 12288, 0);
  await until(() => w.server.world.holderOf(ROAD) !== undefined, 'the peer holds the road');
  crosses(w, ROAD, LATER, live(w, ROAD)[0]!.phase);
  await until(() => { const f = own(w, b); return f?.t === 'moved' && f.cell === ROAD && f.id === undefined; }, 'he waits on the road for Brannoc', 14_000);
  const f = own(w, a);
  assert.equal(f?.t === 'moved' ? f.cell : f?.t, LATER, 'Avis went on');
});

test('who leads the walk leaves the party and goes: the friend who only came along does not walk on with somebody else\'s pilgrim', async (t) => {
  const { w, a, b } = await setOut(t, false);
  w.server.social.partyLeave(a.me.accountKey);
  await w.walk(a, FAR);
  await until(() => own(w, a) === undefined && live(w, CELL).length === 0, 'the walk is over', 14_000);
  await until(() => own(w, b) === undefined, 'he is at home for Brannoc', 6_000);
  await w.walk(a, CELL);
  await until(() => live(w, CELL).some((v) => v.follow === a.id), 'and goes on with Avis when they come back', 20_000);
});

test('the party is not left: a friend who fell behind keeps the walk', async (t) => {
  const { w, a, b } = await setOut(t, true);
  const K = live(w, CELL)[0]!.phase;
  await w.walk(b, FAR);
  await w.walk(a, ROAD);
  crosses(w, CELL, ROAD, K);
  await until(() => own(w, b)?.t === 'moved', 'on the road');
  await settle(11_000);
  const f = own(w, b);
  assert.ok(f?.t === 'moved' && f.id !== undefined, 'still the one walk');
});
