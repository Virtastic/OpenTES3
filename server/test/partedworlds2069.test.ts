// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2069: a quest NPC walks with a party, and one of them has once killed somebody here, so their worlds are not the
// same. The party ends while they stand beside him. Everybody sees their own world again, and the walk's copy stands in one of them:
// for the others he was nowhere, for as long as they stayed there.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', T = 'c:60:1', ROOM = 'Old Shrine', Q = 'pilgrimage';
const REFS = {
  [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] }, 'c:60:0': { id: 'townsman' } },
  [ROOM]: { 'c:61:0': { id: 'keeper' } },
};
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const seen = (w: GroupWorld, f: Friend) => live(w, f.me.cellKey!).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, f.me.cellKey!));
const fact = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];

async function setOut(t: TestContext, killed: 'leader' | 'friend', friendToo: boolean) {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  for (const f of friendToo ? [a, b] : [a]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  const who = killed === 'leader' ? a : b;
  assert.ok(w.server.phaseFacts.set(who.charId, CELL, T, { t: 'dead' }));
  assert.ok(w.server.phaseFacts.set(who.charId, ROOM, 'c:61:1', { t: 'dead' }));
  w.party(a, b, c);
  await settle(400);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  assert.equal(seen(w, a)?.follow, a.id);
  assert.equal(seen(w, b)?.follow, a.id, 'one world while they are together');
  return { w, a, b, c };
}

for (const killed of ['leader', 'friend'] as const) for (const goes of ['leader', 'friend'] as const) {
  test(`finding 2069: the ${killed} has killed somebody here, the ${goes} leaves the party: he walks with each of them`, async (t) => {
    const { w, a, b } = await setOut(t, killed, true);
    w.server.social.partyLeave((goes === 'leader' ? a : b).me.accountKey);
    await until(() => seen(w, a)?.follow === a.id && seen(w, b)?.follow === b.id, 'each has him on the screen, and he follows them', 12_000);
    assert.equal(live(w, CELL).length, 2);
  });
  test(`finding 2069: the same in a room on the way (killed: ${killed}, leaves: ${goes})`, async (t) => {
    const { w, a, b } = await setOut(t, killed, true);
    const phase = live(w, CELL)[0]!.phase;
    for (const f of [a, b]) await w.walk(f, ROOM);
    w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: phase, toCellKey: ROOM, x: 64, y: 0, z: 0, rotZ: 0 });
    await until(() => live(w, ROOM).length === 1 && seen(w, b) !== undefined, 'he came along');
    w.server.social.partyLeave((goes === 'leader' ? a : b).me.accountKey);
    await until(() => seen(w, a)?.follow === a.id && seen(w, b)?.follow === b.id, 'each has him on the screen, and he follows them', 12_000);
  });
}

test('finding 2069: the friend only came along: he stands at his place in their world at once, and walks on with the other', async (t) => {
  const { w, a, b, c } = await setOut(t, 'friend', false);
  w.server.social.partyLeave(b.me.accountKey);
  await until(() => fact(w, b) === undefined, 'at home for the friend', 12_000);
  assert.equal(w.server.world.refPresentFor(b.me, CELL, X), true);
  await settle(2_500);
  assert.equal(seen(w, a)?.follow, a.id);
  assert.equal(seen(w, c)?.follow, a.id, 'who stayed in the party still goes along');
});
