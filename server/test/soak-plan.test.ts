// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-281: the pure planning half of bots/soak.ts -- --mixed shape assignment, --quests stage
// assignment, and the cross-character leak detector the quest read-back is judged by.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { assignGroups, cellDistance, detectLeaks, GROUP_PRESETS, inBatches, isHubBot, liveLeak, mixedShape, parseFraction, parseGroups,
  peerRegions, questPlan, SOAK_QUEST_IDS } from '../bots/soak-plan';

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
  for (const l of r.leaks) srcMatch(l, /bot 1/);
  // A quest this bot never touched showing up at all is a leak.
  const r2 = detectLeaks(4, plans, { journal: { [me.questId]: me.target, [plans[0]!.questId]: plans[0]!.target }, globals: { [me.globalName]: me.globalValue }, member: me.memberValue });
  assert.equal(r2.leaks.length, 1);
  srcMatch(r2.leaks[0]!, /bot 0/);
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

// ---------------------------------------------------------------- OT3-699: --groups and per-slot samples

test('groups: the spec names presets with counts; typos, duplicates and zero counts are refused', () => {
  const g = parseGroups('seyda:40,balmora:35,vivecfq:25');
  assert.deepEqual(g.map((x) => `${x.name}:${x.count}:${x.keys.join(';')}`), ['seyda:40:-2,-9', 'balmora:35:-3,-2', 'vivecfq:25:3,-10']);
  assert.equal(parseGroups('spread25:40')[0]!.keys.length, 25);
  assert.throws(() => parseGroups('seyda:40,balmroa:35'), /unknown placement "balmroa"/);
  assert.throws(() => parseGroups('seyda:40,seyda:2'), /named twice/);
  assert.throws(() => parseGroups('seyda:0'), /at least 1/);
  assert.throws(() => parseGroups('seyda=40'), /not name:count/);
  assert.throws(() => parseGroups('constructor:1'), /unknown placement/);
});

test('groups: exact totals, every prefix in proportion, stable, group-local round robin', () => {
  for (const spec of ['seyda:40,balmora:35,vivecfq:25', 'seyda:24,balmora:21,vivecfq:15,spread25:40']) {
    const g = parseGroups(spec);
    const a = assignGroups(g);
    assert.equal(a.length, 100);
    assert.deepEqual(assignGroups(g), a, 'deterministic');
    for (let k = 0; k < g.length; k++) {
      const mine = a.filter((x) => x.group === k);
      assert.equal(mine.length, g[k]!.count, `${spec}: ${g[k]!.name}`);
      assert.deepEqual(mine.map((x) => x.groupIndex), [...Array(g[k]!.count).keys()], 'indexes 0..count-1 in join order');
    }
    // Any prefix (a join batch boundary) is within one bot of each group's share.
    for (let n = 1; n <= 100; n++) {
      for (let k = 0; k < g.length; k++) {
        const have = a.slice(0, n).filter((x) => x.group === k).length;
        assert.ok(Math.abs(have - (g[k]!.count * n) / 100) <= 1, `${spec}: prefix ${n}, ${g[k]!.name} has ${have}`);
      }
    }
  }
  // spread25 with 40 bots: 15 areas get 2, 10 get 1.
  const g = parseGroups('spread25:40');
  const per = new Map<string, number>();
  for (const x of assignGroups(g)) { const k = g[0]!.keys[x.groupIndex % 25]!; per.set(k, (per.get(k) ?? 0) + 1); }
  assert.equal(per.size, 25);
  assert.deepEqual([...per.values()].sort(), [...Array(10).fill(1), ...Array(15).fill(2)]);
});

test('placement presets: real exterior keys, 25 spread areas, every area a separate 3x3 grid from every other and from the towns', () => {
  const { questcells, spread25, storycells, ...towns } = GROUP_PRESETS;
  // storycells goes with the towns only: its two outdoor places are also in the other two lists.
  const outdoors = storycells!.filter((k) => /^-?\d+,-?\d+$/.test(k));
  assert.equal(outdoors.length, 2);
  assert.equal(new Set(spread25).size, 25);
  // questcells overlaps spread25 (the quest refs decide it), so the two are not used together.
  for (const all of [[...Object.values(towns).flat(), ...spread25!], [...Object.values(towns).flat(), ...questcells!], [...Object.values(towns).flat(), ...outdoors]]) {
    for (const k of all) srcMatch(k, /^-?\d+,-?\d+$/);
    assert.equal(new Set(all).size, all.length, 'no key twice');
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) assert.ok(cellDistance(all[i]!, all[j]!) >= 3, `${all[i]!} and ${all[j]!} share grid cells`);
    }
  }
  assert.equal(cellDistance('-2,-9', '0,-7'), 2); // Pelagiad would overlap Seyda Neen's grid: why it is not in spread25
});

test('peer regions: per-slot sim/real, frame p99, held cells, up, and the loop p99 from a scrape', () => {
  const r = peerRegions([
    '# HELP omwmp_peer_sim_real_ratio x',
    'omwmp_peer_sim_real_ratio{region="c0"} 0.97',
    'omwmp_peer_sim_real_ratio{region="c1"} 0.71',
    'omwmp_peer_frame_interval_ms{region="c0",quantile="0.5"} 50',
    'omwmp_peer_frame_interval_ms{region="c0",quantile="0.99"} 88.5',
    'omwmp_peer_held_cells{region="c0"} 27',
    'omwmp_peer_up{region="c0"} 1',
    'omwmp_peer_up{region="c1"} 1',
    'omwmp_event_loop_delay_p99_seconds 0.034',
    'omwmp_peer_sim_real_ratio NaN-without-labels 1',
    'omwmp_sessions_in_world 100',
  ].join('\n'));
  assert.deepEqual(r.regions, { c0: { simReal: 0.97, frameP99: 88.5, held: 27, up: 1 }, c1: { simReal: 0.71, up: 1 } });
  assert.equal(Math.round(r.loopP99Ms), 34);
  assert.ok(Number.isNaN(peerRegions('').loopP99Ms));
});
