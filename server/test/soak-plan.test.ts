// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-281: the pure planning half of bots/soak.ts -- --mixed shape assignment, --quests stage
// assignment, and the cross-character leak detector the quest read-back is judged by.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLeaks, inBatches, isHubBot, liveLeak, mixedShape, parseFraction, questPlan, SOAK_QUEST_IDS } from '../bots/soak-plan';

const HUB = ['-3,-2', '-2,-2', '-3,-3', '-2,-3'];
const SPREAD = ['a', 'b', 'c', 'd', 'e'];

test('mixed: every prefix holds floor(n*f) hub bots, and placement is stable', () => {
  for (const f of [0.25, 0.5, 0.3, 0.9]) {
    let hub = 0;
    for (let n = 1; n <= 100; n++) {
      if (isHubBot(n - 1, f)) hub++;
      assert.equal(hub, Math.floor(n * f), `f=${f} n=${n}`);
    }
  }
  const a = Array.from({ length: 40 }, (_, i) => mixedShape(i, 0.5, HUB, SPREAD));
  const b = Array.from({ length: 40 }, (_, i) => mixedShape(i, 0.5, HUB, SPREAD));
  assert.deepEqual(a, b);
  assert.equal(a.filter((s) => s.group === 'hub').length, 20);
  for (const s of a) assert.ok((s.group === 'hub' ? HUB : SPREAD).includes(s.cellKey));
  // Group-local round robin: the spread group fills its cells evenly.
  const spreadCells = a.filter((s) => s.group === 'spread').map((s) => s.cellKey);
  for (const k of SPREAD) assert.equal(spreadCells.filter((c) => c === k).length, 4);
});

test('mixed: the fraction must be strictly between 0 and 1', () => {
  assert.equal(parseFraction('0.4'), 0.4);
  for (const bad of [undefined, '0', '1', '-0.2', 'x', '--quests']) assert.throws(() => parseFraction(bad));
});

test('quests: bots on the same quest own distinct stages', () => {
  const plans = Array.from({ length: 30 }, (_, i) => questPlan(i));
  for (const q of SOAK_QUEST_IDS) {
    const targets = plans.filter((p) => p.questId === q).map((p) => p.target);
    assert.equal(new Set(targets).size, targets.length, `${q}: ${targets.join(',')}`);
  }
  for (const p of plans) {
    assert.equal(p.stages[p.stages.length - 1], p.target);
    for (let k = 1; k < p.stages.length; k++) assert.ok(p.stages[k]! > p.stages[k - 1]!);
  }
  assert.deepEqual(questPlan(4), questPlan(4));
});

test('leak detector: exact own state is clean', () => {
  const plans = Array.from({ length: 6 }, (_, i) => questPlan(i));
  const me = plans[4]!;
  const r = detectLeaks(4, plans, { journal: { [me.questId]: me.target, other_quest: 3 }, globals: { [me.globalName]: me.globalValue, weather: 2 }, member: me.memberValue });
  assert.deepEqual(r, { leaks: [], mismatches: [] });
});

test("leak detector: another character's stage, global or NPC local is a leak, attributed", () => {
  const plans = Array.from({ length: 6 }, (_, i) => questPlan(i));
  // bots 1 and 4 share soakq_b (targets 10 and 20).
  const me = plans[4]!;
  const other = plans[1]!;
  assert.equal(me.questId, other.questId);
  const r = detectLeaks(4, plans, { journal: { [me.questId]: other.target }, globals: { [me.globalName]: other.globalValue }, member: other.memberValue });
  assert.equal(r.leaks.length, 3, r.leaks.join('\n'));
  for (const l of r.leaks) assert.match(l, /bot 1/);
  // A quest this bot never touched showing up at all is a leak.
  const r2 = detectLeaks(4, plans, { journal: { [me.questId]: me.target, [plans[0]!.questId]: plans[0]!.target }, globals: { [me.globalName]: me.globalValue }, member: me.memberValue });
  assert.equal(r2.leaks.length, 1);
  assert.match(r2.leaks[0]!, /bot 0/);
});

test('leak detector: lost or unattributable values are mismatches, world globals are excluded', () => {
  const plans = Array.from({ length: 3 }, (_, i) => questPlan(i));
  const me = plans[0]!;
  const r = detectLeaks(0, plans, { journal: {}, globals: {}, member: undefined });
  assert.equal(r.leaks.length, 0);
  assert.equal(r.mismatches.length, 3);
  const r2 = detectLeaks(0, plans, { journal: { [me.questId]: 7 }, globals: { [me.globalName]: 99 }, member: me.memberValue }, []);
  assert.equal(r2.leaks.length, 0);
  assert.equal(r2.mismatches.length, 2);
  // Declared world-shared: neither a leak nor a missing value.
  const r3 = detectLeaks(0, plans, { journal: { [me.questId]: me.target }, globals: { [me.globalName]: 12345 }, member: me.memberValue }, [me.globalName.toUpperCase()]);
  assert.deepEqual(r3, { leaks: [], mismatches: [] });
});

test('live leak: only foreign soak quest state counts', () => {
  const me = questPlan(0);
  assert.equal(liveLeak('JournalEntry', { questId: me.questId, index: me.target }, me), null);
  assert.equal(liveLeak('JournalEntry', { questId: 'unrelated', index: 3 }, me), null);
  assert.ok(liveLeak('JournalEntry', { questId: questPlan(1).questId, index: 10 }, me));
  assert.ok(liveLeak('GlobalVarUpdate', { name: me.globalName, value: me.globalValue + 10 }, me));
  assert.equal(liveLeak('GlobalVarUpdate', { name: 'weather', value: 3 }, me), null);
  assert.ok(liveLeak('MemberVarUpdate', { name: 'soakq_state', value: me.memberValue + 10 }, me));
});

test('inBatches keeps index order and bounds concurrency', async () => {
  let live = 0;
  let peak = 0;
  const out = await inBatches(10, 3, async (i) => {
    live++; peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, (10 - i) * 2));
    live--;
    return i;
  }, 2);
  assert.deepEqual(out, [2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(peak <= 3);
});
