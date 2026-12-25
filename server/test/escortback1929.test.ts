// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1929: two of a party walk one quest NPC, stop for the evening in the middle of it, and come back one after the
// other. It is one walk again, whoever is first: one NPC on the road, and the end of the quest is the end of it for both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', ROAD = '0,1', Q = 'pilgrimage';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId);
const sees = (w: GroupWorld, f: Friend, cell: string) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const online = (w: GroupWorld, f: Friend) => w.server.roster.inWorld().some((p) => p.charId === f.charId);

async function back(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend, cell: string): Promise<void> {
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  const [x, y] = cell.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number];
  c.sendCellChange(cell, x, y, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === cell), `${f.name} is back`);
  f.c = c; f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!; f.id = f.me.id;
  w.awake(f);
}
/** Both walk it to `left` and go; nobody has it any more. */
async function stopped(t: Parameters<typeof groupWorld>[0], left: string, quest: 'both' | 'friend' = 'both'): Promise<{ w: GroupWorld; a: Friend; b: Friend }> {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of quest === 'both' ? [a, b] : [b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.((quest === 'both' ? a : b).me, CELL, CELL, X), 'forked');
  await settle(300);
  if (left !== CELL) {
    for (const f of [a, b]) await w.walk(f, left);
    w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: live(w, CELL)[0]!.phase, toCellKey: left, x: 4096, y: 12288, z: 0, rotZ: 0 });
    await until(() => live(w, left).length > 0, 'he is on the road');
    await settle(300);
  }
  for (const f of [a, b]) f.c.close();
  await until(() => !online(w, a) && !online(w, b) && live(w, left).length === 0, 'everybody is gone', 20_000);
  return { w, a, b };
}

for (const left of [CELL, ROAD]) for (const first of ['leader', 'friend'] as const) {
  test(`finding 1929: stopped ${left === CELL ? 'where they set out' : 'on the road'}, the ${first} of the party is back first: one walk again, and its end is the end for both`, async (t) => {
    const { w, a, b } = await stopped(t, left);
    const [one, two] = first === 'leader' ? [a, b] : [b, a];
    await back(t, w, one, left);
    await until(() => live(w, left)[0]?.follow === one.id, 'he follows who is back first', 10_000);
    await back(t, w, two, left);
    await settle(5_000);
    assert.equal(live(w, left).length, 1, 'one NPC for the two of them');
    for (const f of [a, b]) {
      assert.ok(sees(w, f, left), `${f.name} sees him`);
      assert.deepEqual([doc(w, f)?.escortWaits?.[X]?.home, doc(w, f)?.escortWaits?.[X]?.aside], [CELL, undefined], `he walks with ${f.name}`);
    }
    // The script at the end of the road: Journal 70, AiWander.
    one.c.sendEvent('JournalEntry', { questId: Q, index: 70 });
    await until(() => [a, b].every((f) => doc(w, f)?.journal?.[Q] === 70), 'the end is written for both');
    assert.equal(w.server.world.onEscortOrderEnd?.(one.me, X), true);
    await settle(500);
    two.c.sendCellChange('6,6', 6 * 8192 + 4096, 6 * 8192 + 4096, 0); // on their way, alone
    await settle(4_600);
    assert.deepEqual([a, b].map((f) => doc(w, f)?.escortWaits?.[X]), [undefined, undefined], 'and he waits for nobody any more');
    assert.deepEqual(w.server.world.variants.inCell('6,6').filter((v) => v.refKey === X), []);
  });
}

test('finding 1929: no longer in one party: each has their own', async (t) => {
  const { w, a, b } = await stopped(t, ROAD);
  await back(t, w, a, ROAD);
  await until(() => live(w, ROAD)[0]?.follow === a.id, 'he follows Avis', 10_000);
  w.server.social.partyLeave(a.me.accountKey);
  await back(t, w, b, ROAD);
  await until(() => live(w, ROAD).length === 2, 'and Brannoc has one too', 10_000);
  assert.deepEqual(live(w, ROAD).map((v) => v.follow).sort(), [a.id, b.id].sort());
});

for (const first of ['leader', 'friend'] as const) test(`finding 1929: only the friend has the quest, the leader of the party came along; the ${first} is back first: both see him walk, and he is home for the leader afterwards`, async (t) => {
  const { w, a, b } = await stopped(t, ROAD, 'friend');
  const [one, two] = first === 'leader' ? [a, b] : [b, a];
  await back(t, w, one, ROAD);
  await settle(2_600);
  await back(t, w, two, ROAD);
  await until(() => live(w, ROAD).some((v) => v.follow === b.id), 'he follows whose quest it is', 10_000);
  await settle(4_600);
  for (const f of [a, b]) assert.equal(sees(w, f, ROAD)?.follow, b.id, `${f.name} sees him walk`);
  b.c.sendEvent('JournalEntry', { questId: Q, index: 70 });
  await until(() => doc(w, b)?.journal?.[Q] === 70, 'the end is written');
  w.server.world.onEscortOrderEnd?.(b.me, X);
  await w.walk(a, '6,6');
  await until(() => doc(w, a)?.facts?.[CELL]?.[X] === undefined, 'home again for the leader', 10_000);
});

test('finding 1929: he died beside a friend who only came along; one who was away then walks him: he does not rise for the first', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cael');
  for (const f of [b, c]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  w.party(c, a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
  await settle(300);
  for (const f of [a, b, c]) await w.walk(f, ROAD);
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: live(w, CELL)[0]!.phase, toCellKey: ROAD, x: 4096, y: 12288, z: 0, rotZ: 0 });
  await until(() => live(w, ROAD).length > 0, 'he is on the road');
  c.c.close();
  await until(() => !online(w, c), 'Cael is gone');
  await settle(2_600);
  w.peer.sendCellChange(ROAD, 4096, 12288, 0);
  await until(() => w.server.world.holderOf(ROAD) !== undefined, 'the peer holds the road');
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: ROAD, epoch: w.server.world['authority'].currentEpoch(ROAD), vphase: live(w, ROAD)[0]!.phase, deathNo: 1, killedRecordId: 'lost pilgrim' });
  const at = (f: Friend) => doc(w, f)?.facts?.[CELL]?.[X]?.t;
  await until(() => at(a) === 'dead' && at(b) === 'dead', 'dead for both');
  await back(t, w, c, ROAD);
  await settle(6_600);
  t.diagnostic(JSON.stringify([at(a), at(b), at(c), doc(w, a)?.escortGuests, doc(w, c)?.escortWaits, live(w, ROAD).map((v) => v.follow)]));
  assert.deepEqual([at(a), at(b)], ['dead', 'dead']);
});
