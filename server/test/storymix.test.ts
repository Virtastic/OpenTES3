// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: the crowd bench's people (bots/storymix.ts): always the same ones, each at a place of their own in the story, and with the
// world of the ending they played.
import test from 'node:test';
import assert from 'node:assert/strict';
import { factsOf, MIXES, storyOf, type MixPlan } from '../bots/storymix';
import { buildEffectTables } from '../src/phase/effectcheck';

const plan = (id: string, line: string, stages: number[], o: Partial<MixPlan> & { after?: string } = {}): MixPlan => ({ kind: 'quest', id, line, class: 'talk', ...(o.quest ? { quest: o.quest } : {}),
  steps: stages.map((stage, i) => ({ act: 'talk', stage, cell: `${id} house`, seams: i === 0 && o.after ? [{ k: 'journal', quest: o.after, value: 1 }] : [] })) });
const PLANS: MixPlan[] = [...Array.from({ length: 12 }, (_, i) => plan(`a${i + 1}_main`, 'main', [10, 20, 100])),
  plan('fg_a', 'fighters guild', [10, 100], { after: 'fg_z' }), plan('fg_z', 'fighters guild', [10, 100]),
  plan('mercy', 'side', [10, 50]), plan('mercy+100', 'side', [10, 100], { quest: 'mercy' })];

test('a mix is the same people every time, in about the shares asked for, each line played in order', () => {
  const crowd = Array.from({ length: 400 }, (_, i) => storyOf(i, PLANS, MIXES['mixed']!));
  assert.ok(crowd.every((s, i) => JSON.stringify(s) === JSON.stringify(storyOf(i, PLANS, MIXES['mixed']!))));
  const of = (k: string) => crowd.filter((s) => s.stage === k).length / 4;
  assert.ok(Math.abs(of('new') - 40) < 10 && Math.abs(of('middle') - 40) < 10 && Math.abs(of('far') - 20) < 10, `${of('new')}/${of('middle')}/${of('far')}`);
  for (const s of crowd) {
    const main = s.quests.filter((q) => /_main$/.test(q.quest)).map((q) => Number(q.quest.slice(1, q.quest.indexOf('_'))));
    assert.ok(main.every((n, i) => n === i + 1), `the main quest in order, from its beginning: ${main.join(' ')}`);
    const fg = s.quests.map((q) => q.quest).filter((q) => q.startsWith('fg_'));
    assert.ok(fg[0] !== 'fg_a', 'the quest that asks for another comes after it');
    assert.equal(new Set(s.quests.map((q) => q.quest)).size, s.quests.length);
    assert.equal(s.kills.length, 0, 'nobody killed anybody unless it is asked for');
  }
  // Sixteen quests give few ways to differ; whoever is in the middle or far along nearly always does.
  const later = crowd.filter((s) => s.stage !== 'new'), kinds = new Set(later.map((s) => s.quests.map((q) => `${q.quest}:${q.stage}`).join())).size;
  assert.ok(kinds > later.length / 4, `and they are different people: ${kinds} of ${later.length}`);
});

test('who spared a man has him alive, who killed him has him dead, and a victim outside quests is dead for the killer alone', () => {
  const tables = buildEffectTables({ stages: { 'mercy:50': [{ op: 'disable', target: 'the witness' }], 'mercy:100': [{ op: 'kill', target: 'the man' }] } } as never);
  const refs: Record<string, { cellKey: string; refKey: string; stages: string[] }[]> = { 'the man': [{ cellKey: '0,0', refKey: 'c:1:1', stages: ['mercy:100'] }], 'the witness': [{ cellKey: '0,0', refKey: 'c:2:1', stages: ['mercy:50'] }] };
  const facts = (stages: number[], kills: { cellKey: string; refKey: string }[] = []) => factsOf({ stage: 'new', kills, quests: [{ plan: 'mercy', quest: 'mercy', stage: Math.max(...stages), stages }] }, tables, (id) => refs[id] ?? []);
  assert.deepEqual(facts([10, 50]), { '0,0': { 'c:2:1': { t: 'disabled' } } });
  assert.deepEqual(facts([10, 100]), { '0,0': { 'c:1:1': { t: 'dead' } } }, 'stage 50 was never theirs, though it is below 100');
  assert.deepEqual(facts([10], [{ cellKey: '0,0', refKey: 'c:9:1' }]), { '0,0': { 'c:9:1': { t: 'dead' } } });
  const people = [{ cellKey: '0,0', refKey: 'c:9:1' }], killers = Array.from({ length: 300 }, (_, i) => storyOf(i, PLANS, { ...MIXES['mixed']!, killers: 30, victims: 2 }, { people })).filter((s) => s.kills.length).length / 3;
  assert.ok(Math.abs(killers - 30) < 10, `${killers}`);
});
