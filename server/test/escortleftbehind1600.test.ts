// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2756: whose arrival counts. Two friends on one quest walk its NPC (GetDistance, GetAIPackageDone in the NPC's own script write the
// end where they arrive). One is gone before the end; the other arrives. 18 retail escorts are ordered by a line that is said once,
// so the one who comes back must have the NPC again, on the road, by themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', ROAD = '0,1', END = '0,3', Q = 'pilgrimage';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const wait = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.escortWaits?.[X];
const at = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.journal?.[Q];
const sees = (w: GroupWorld, f: Friend, cell: string) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const crosses = async (w: GroupWorld, from: string, to: string): Promise<void> => {
  const [x, y] = to.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number];
  if (from !== CELL) { w.peer.sendCellChange(from, 4096, 12288, 0); await until(() => w.server.world.holderOf(from) !== undefined, 'the peer holds the road'); }
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: w.server.world['authority'].currentEpoch(from), ref: contentRef(50), vphase: live(w, from)[0]!.phase, toCellKey: to, x, y, z: 0, rotZ: 0 });
  await until(() => live(w, to).length > 0, `the pilgrim is in ${to}`);
};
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

for (const [who, gone] of [['the friend', 'Brannoc'], ['who gave the order', 'Avis']] as const) for (const left of [CELL, ROAD]) {
  test(`${who} drops ${left === CELL ? 'where they set out' : 'on the road'}, the other arrives: whoever was gone has the NPC again and is not at the end`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
    w.party(a, b);
    await settle(300);
    assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
    await settle(300);
    const out = gone === 'Avis' ? a : b, stays = gone === 'Avis' ? b : a;
    if (left === ROAD) { for (const f of [a, b]) await w.walk(f, ROAD); await crosses(w, CELL, ROAD); await settle(300); }
    out.c.ws.terminate();
    await until(() => !w.server.roster.inWorld().some((p) => p.charId === out.charId), `${out.name} is gone`);
    await settle(2600);
    if (left === CELL) { await w.walk(stays, ROAD); await crosses(w, CELL, ROAD); }
    await w.walk(stays, END); await crosses(w, ROAD, END);
    // The script: Journal 70, AiWander.
    stays.c.sendEvent('JournalEntry', { questId: Q, index: 70 });
    await until(() => at(w, stays) === 70, 'the end is written for who is there');
    assert.equal(w.server.world.onEscortOrderEnd?.(stays.me, X), true);
    await settle(500);
    stays.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.charId === stays.charId), `${stays.name} is gone`);
    await back(t, w, out, left);
    assert.equal(at(w, out), 10, `${out.name} was not there: their quest stands where it stood`);
    await settle(4600);
    const where = [CELL, ROAD, END].filter((c) => sees(w, out, c));
    assert.ok(wait(w, out), `the NPC still follows ${out.name}: ${JSON.stringify(own(w, out))}, seen in ${where}`);
    assert.equal(sees(w, out, left)?.follow, out.id, `and walks with them again from ${left}, seen in ${where}`);
  });
}

// Nobody is gone: one fell behind, still in the party. They were not there when the other arrived, so the end was not written for them.
// Pemenie (MV_TraderAbandoned) has no second line to be told to follow, and her script writes the end only while she follows.
test('told to wait there, no quest moved on: he waits for the friend who fell behind too', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await w.walk(a, ROAD); await crosses(w, CELL, ROAD);
  await w.walk(a, END); await crosses(w, ROAD, END);
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X), true);
  await settle(300);
  for (const f of [a, b]) assert.equal(wait(w, f), undefined, `${f.name}: he was told to stay`);
});

for (const orderFirst of [false, true]) test(`a friend on the quest who fell behind comes after the leader has arrived (the script ${orderFirst ? 'stops him, then writes the line' : 'writes the line, then stops him'}): the NPC goes on with them`, async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await w.walk(a, ROAD); await crosses(w, CELL, ROAD);
  await w.walk(a, END); await crosses(w, ROAD, END);
  if (orderFirst) assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X), true);
  a.c.sendEvent('JournalEntry', { questId: Q, index: 70 });
  await until(() => at(w, a) === 70, 'Avis has brought him home');
  if (!orderFirst) assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X), true);
  await settle(2600);
  assert.equal(at(w, b), 10, 'Brannoc was not there');
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'Avis is gone');
  await w.walk(b, ROAD); await w.walk(b, END);
  w.peer.sendCellChange(END, 4096, 28672, 0);
  await until(() => w.server.world.holderOf(END) !== undefined, 'the peer holds the end');
  await until(() => sees(w, b, END)?.follow === b.id, `he follows Brannoc again from where he stands: ${JSON.stringify([own(w, b), wait(w, b)])}`, 40_000);
  const where = [CELL, ROAD, END].filter((c) => sees(w, b, c));
  assert.ok(wait(w, b), `he still follows Brannoc: ${JSON.stringify(own(w, b))}, seen in ${where}`);
  assert.equal(sees(w, b, END)?.follow, b.id, `and does so where he stands, seen in ${where}`);
});

// Finding 1603: the friend stands right beside the leader at the end, but has not touched a key for a while: no credit. Their quest is open
// as ever, so the walk is not over for them. Awake, they are credited and the walk is over for both.
for (const awake of [false, true]) for (const orderFirst of [false, true]) test(`a friend beside the leader at the end, ${awake ? 'awake' : 'away from the keyboard'} (the script ${orderFirst ? 'stops him first' : 'writes the line first'}): ${awake ? 'the walk is over' : 'the NPC goes on with them'}`, async (t) => {
  const w = await groupWorld(t, {}, REFS, {
    'phase-ref-effects.json': { stages: { [`${Q}:10`]: [{ op: 'aifollow', target: 'lost pilgrim', source: 'info:x:1', args: ['player'] }] }, unattributed: [], writers: {} },
    'phase-quests.json': { [Q]: { stages: [10, 70], branches: [70] } },
  });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  for (const f of [a, b]) await w.walk(f, ROAD);
  await crosses(w, CELL, ROAD);
  for (const f of [a, b]) await w.walk(f, END);
  await crosses(w, ROAD, END);
  w.awake(b, awake);
  if (orderFirst) assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X), true);
  a.c.sendEvent('JournalEntry', { questId: Q, index: 70 });
  await until(() => at(w, a) === 70, 'Avis has brought him home');
  if (!orderFirst) assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X), true);
  await settle(2600);
  assert.equal(at(w, b), awake ? 70 : 10);
  if (awake) { assert.equal(wait(w, b), undefined, 'home: he follows nobody'); return; }
  await until(() => sees(w, b, END)?.follow === b.id, `he follows Brannoc: ${JSON.stringify([own(w, b), wait(w, b)])}`, 20_000);
  // They touch a key again: he follows them and stands at the end, so their own page writes it.
  w.awake(b);
  b.c.sendEvent('JournalEntry', { questId: Q, index: 70 });
  await until(() => at(w, b) === 70, 'Brannoc has brought him home too');
  assert.equal(w.server.world.onEscortOrderEnd?.(b.me, X), true);
  await settle(2600);
  for (const f of [a, b]) assert.equal(wait(w, f), undefined, `${f.name}: the walk is over`);
});

// The review's two: the quest that went on has to be the walk's own, and still open for whoever fell behind.
for (const [what, stands, ends] of [
  ['his other quest is further on for the leader (Apronia, whom six quests name)', { [Q]: 10, errand: 10 }, { errand: 40 }],
  ['the friend\'s own quest has ended another way, at a lower stage (Tul: 50 to 110)', { [Q]: 60 }, { [Q]: 70 }],
] as const) test(`told to wait, or brought home: ${what}: he does not follow the friend who fell behind`, async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`, 'errand:40'] } } }, {
    'phase-ref-effects.json': { stages: { [`${Q}:10`]: [{ op: 'aifollow', target: 'lost pilgrim', source: 'info:x:1', args: ['player'] }] }, unattributed: [], writers: {} },
    'phase-quests.json': { [Q]: { stages: [10, 60, 70], branches: [60, 70] }, errand: { stages: [10, 40], branches: [] } },
  });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  assert.ok(wait(w, b), 'control: the walk is the friend\'s too');
  await w.walk(a, ROAD); await crosses(w, CELL, ROAD);
  await w.walk(a, END); await crosses(w, ROAD, END);
  w.server.playerStore.update(b.charId, (d) => { Object.assign(d.journal!, stands); }, 'soon');
  w.server.playerStore.update(a.charId, (d) => { Object.assign(d.journal!, ends); }, 'soon');
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X), true);
  await settle(2600);
  assert.equal(wait(w, b), undefined);
});

test('the review: which quest says that the walk went on', async () => {
  const { buildEffectTables, EffectCheck } = await import('../src/phase/effectcheck');
  const walk = (index: number) => ({ [`${Q}:${index}`]: [{ op: 'aifollow', target: 'lost pilgrim', source: 'info:x:1', args: ['player'] }] });
  const ahead = (stages: object, a: Record<string, number>, b: Record<string, number>): boolean => {
    const tables = buildEffectTables({ stages, unattributed: [], writers: {} } as never, { [Q]: { stages: [10], branches: [] }, safe: { stages: [30, 50], branches: [50] } } as never);
    return new EffectCheck({ mode: 'observe', allow: [], tables: () => tables, refId: () => 'Lost Pilgrim', journal: (c) => (c === 'a' ? a : b) }).aheadOnWalk('0,0', X, 'a', 'b', [Q, 'safe']);
  };
  assert.equal(ahead(walk(10), { [Q]: 10, safe: 50 }, { [Q]: 10, safe: 30 }), true, 'Sinnammu Mirpal: the walk is the last stage of its quest, the arrival is another quest\'s');
  assert.equal(ahead(walk(10), { [Q]: 10, safe: 50 }, { [Q]: 10 }), false, 'the friend has not begun that one');
  assert.equal(ahead({ ...walk(5) }, { [Q]: 5, safe: 50 }, { [Q]: 5, safe: 30 }), false, 'the walk\'s own quest goes on, and stands where it stood');
  assert.equal(ahead({}, { [Q]: 10, SAFE: 50 }, { [Q]: 10, Safe: 30 }), true, 'a walk no stage orders (Eleedal-Lei): any quest that names him');
});
