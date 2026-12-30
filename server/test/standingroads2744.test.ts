// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2744: TWO REDORAN FRIENDS BROUGHT VARVUR SARETHI HOME, AND ONLY THE ONE WHO REPORTED WAS PROMOTED. A stage may be written by
// several lines that give different thanks, and credit handed on the least of them. The rule alone, through the server's own credit code, and over
// the retail files: there also every stage a line of which gives reputation or rank, so that the next one shows by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';
import { isRoad, roadGift, type Hearer, type Road } from '../src/core/roadgifts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const HR = 'hr_rescuesarethi', OLD = 'hr_oldflame';
/** The six lines of HR_RescueSarethi 100, in the order of the files. */
const ATHYN: Road[] = [
  ...([{ house: 'redoran', rank: 1 }, {}] as Partial<Road>[]).flatMap((who): Road[] => [[], ['1 50 0 2']].map((answer) => ({
    topic: 'redoran hortator', ...who, at: [[HR, 3, 70], ['a2_6_incarnate', 3, 50]], maybe: [...answer, 'who athyn sarethi'], with: [['b5_sarethihort', 50]] }))),
  { topic: 'varvur sarethi', house: 'redoran', rank: 1, at: [[HR, 3, 70]], maybe: ['who athyn sarethi'], rep: { redoran: 5 }, raise: ['redoran'] },
  { topic: 'varvur sarethi', stranger: 'redoran', at: [[HR, 3, 70]], maybe: ['who athyn sarethi'] },
];
/** The two of HR_OldFlame 110: nothing for whoever had their 10 at 100. */
const HLAREN: Road[] = [
  { topic: 'nalvyna sarinith', at: [[OLD, 3, 100]], maybe: ['1 50 0 1', 'who hlaren ramoran'] },
  { topic: 'nalvyna sarinith', maybe: ['1 50 0 1', 'who hlaren ramoran'], rep: { redoran: 10 } },
];
const who = (at: Record<string, number>, ranks: Record<string, number> = { redoran: 3 }, num: Record<string, number> = {}): Hearer =>
  ({ rank: (f) => ranks[f] ?? 0, at: (q) => at[q] ?? 0, num: (g) => num[g] });

test('finding 2744: the friend gets what the reporter\'s own line gave, if they could have heard it', () => {
  const both = who({ [HR]: 70 }), paid = { rep: { redoran: 5 }, raise: ['redoran'], raises: {} };
  assert.deepEqual(roadGift(ATHYN, both, both), paid);
  assert.deepEqual(roadGift(ATHYN, both, who({ [HR]: 70, a2_6_incarnate: 50 })), paid, 'the friend is far in the main quest: the reporter did not speak of the Hortator');
  assert.equal(roadGift(ATHYN, who({ [HR]: 70, a2_6_incarnate: 50, b5_sarethihort: 50 }), both), undefined, 'the reporter told it as the Hortator, and had nothing for it');
  assert.equal(roadGift(ATHYN, both, who({ [HR]: 70 }, {})), undefined, 'the friend is not of the House');
  assert.deepEqual(roadGift(ATHYN, who({ [HR]: 70 }, {}), both), paid, 'the reporter is not of the House and was thanked as a stranger: the friend is');
  assert.equal(roadGift(ATHYN, who({ [HR]: 70 }, {}), who({ [HR]: 70 }, {})), undefined, 'neither is');
  assert.equal(roadGift(ATHYN, who({ [HR]: 70, a2_6_incarnate: 50, b5_sarethihort: 50 }, {}), both), undefined, 'a stranger who told it as the Hortator');
  assert.deepEqual(roadGift(HLAREN, who({ [OLD]: 50 }), who({ [OLD]: 50 })), { rep: { redoran: 10 }, raise: [], raises: {} });
  assert.equal(roadGift(HLAREN, who({ [OLD]: 50 }), who({ [OLD]: 100 })), undefined, 'the friend had the 10 at 100');
  assert.equal(roadGift(HLAREN, who({ [OLD]: 50 }), who({ [OLD]: 50 }, {})), undefined, 'the thanks of the House are for its own');
});

test('finding 2744: a line asks for a rank or a number, and two answers to one question give the least', () => {
  const high: Road[] = [{ topic: 't', house: 'redoran', rank: 5, raise: ['redoran'] }, { topic: 't' }];
  assert.equal(roadGift(high, who({}, { redoran: 5 }), who({}, { redoran: 4 })), undefined, 'the line would not be said to the friend');
  assert.deepEqual(roadGift(high, who({}, { redoran: 5 }), who({}, { redoran: 5 }))?.raise, ['redoran']);
  assert.deepEqual([4, 5].map((rank) => roadGift(high, who({}, {}), who({}, { redoran: rank }))?.raise), [undefined, ['redoran']], 'beside a reporter who is not of the House as well');
  const votes: Road[] = [{ topic: 't', num: [['votes', 2, 5]], raises: { reputation: 4 } }, { topic: 't' }];
  assert.deepEqual(roadGift(votes, who({}, {}, { votes: 6 }), who({}, {}, { votes: 6 }))?.raises, { reputation: 4 });
  assert.equal(roadGift(votes, who({}, {}, { votes: 6 }), who({}, {}, { votes: 5 })), undefined);
  assert.equal(roadGift(votes, who({}, {}, { votes: 6 }), who({})), undefined, 'a number nobody told us is no yes');
  const answers: Road[] = [{ topic: 't', maybe: ['1 50 0 1'], rep: { redoran: 5 } }, { topic: 't', maybe: ['1 50 0 2'], rep: { redoran: 2 } }];
  assert.deepEqual(roadGift(answers, who({}), who({}))?.rep, { redoran: 2 });
  assert.equal([...ATHYN, ...HLAREN, ...high, ...votes].every(isRoad), true);
  for (const bad of [null, [], {}, { topic: 't', at: [['q', '3', 1]] }, { topic: 't', rep: { redoran: -5 } }, { topic: 't', raise: 'redoran' }]) assert.equal(isRoad(bad), false, JSON.stringify(bad));
});

const tables = (): EffectTables => buildEffectTables({}, {
  [HR]: { stages: [10, 50, 70, 100], branches: [100], thanks: { 100: ATHYN } } as never, [OLD]: { stages: [10, 30, 40, 50, 110], branches: [110], thanks: { 110: HLAREN } } as never,
});
const REDORAN = { redoran: { rank: 3, reputation: 20 } };

test('finding 2744: through the server\'s credit: both have the same, once', () => {
  const s = creditServer(['a', 'b', 'c'], tables());
  const of = (l: string) => s.docOf(l).factions;
  for (const l of ['a', 'b', 'c']) { s.setJournal(l, 'HR_RescueSarethi', 70); s.setJournal(l, 'HR_OldFlame', 50); if (l !== 'c') Object.assign(of(l), structuredClone(REDORAN)); }
  s.write('a', 'HR_RescueSarethi', 100);
  assert.equal(s.stageOf('b', 'HR_RescueSarethi'), 100);
  assert.deepEqual(of('b')['redoran'], { rank: 4, reputation: 25 });
  assert.deepEqual(of('a')['redoran'], REDORAN.redoran, 'the reporter has it from their own page');
  assert.deepEqual([s.stageOf('c', 'HR_RescueSarethi'), of('c')], [100, {}], 'who is not of the House has the stage alone');
  s.write('b', 'HR_RescueSarethi', 100); // their own report arrives as well
  s.setJournal('b', 'HR_RescueSarethi', 70); s.setJournal('a', 'HR_RescueSarethi', 70); // and a journal that went back is credited anew
  s.write('a', 'HR_RescueSarethi', 100);
  assert.deepEqual(of('b')['redoran'], { rank: 4, reputation: 25 }, 'once per character');
  s.write('a', 'HR_OldFlame', 110);
  assert.deepEqual([of('b')['redoran'], of('c')], [{ rank: 4, reputation: 35 }, {}]);
});

test('finding 2744: who has reported themselves gets nothing from the friend\'s report', () => {
  const s = creditServer(['a', 'b'], tables());
  for (const l of ['a', 'b']) { s.setJournal(l, 'HR_RescueSarethi', 70); Object.assign(s.docOf(l).factions, structuredClone(REDORAN)); }
  s.write('b', 'HR_RescueSarethi', 100);
  const paid = structuredClone(s.docOf('a').factions);
  s.write('a', 'HR_RescueSarethi', 100);
  assert.deepEqual(s.docOf('b').factions, REDORAN);
  assert.deepEqual(s.docOf('a').factions, paid);
});

test('finding 2744: a stranger reports, and the friend of the House has their thanks, once', () => {
  const s = creditServer(['a', 'b', 'c'], tables());
  for (const l of ['a', 'b', 'c']) { s.setJournal(l, 'HR_RescueSarethi', 70); s.setJournal(l, 'HR_OldFlame', 50); }
  Object.assign(s.docOf('b').factions, structuredClone(REDORAN));
  s.write('a', 'HR_RescueSarethi', 100);
  assert.deepEqual(['a', 'b', 'c'].map((l) => s.docOf(l).factions), [{}, { redoran: { rank: 4, reputation: 25 } }, {}]);
  s.setJournal('a', 'HR_RescueSarethi', 70); s.setJournal('b', 'HR_RescueSarethi', 70);
  s.write('a', 'HR_RescueSarethi', 100);
  assert.deepEqual(s.docOf('b').factions['redoran'], { rank: 4, reputation: 25 }, 'once per character');
  s.write('a', 'HR_OldFlame', 110);
  assert.deepEqual(s.docOf('b').factions['redoran'], { rank: 4, reputation: 35 });
});

/** Where the friend still gets less than one line gives, and why that is right. A stage that comes up here without a reason is the next finding. */
const ANSWERS: Record<string, string> = {
  'bm_moonsugar:30': 'two answers to Severia', 'town_aldruhn:45': 'two answers to Ienas', 'co_11:60': 'how many guards', 'co_11:70': 'how many guards', 'ic25_jonhawker:50': 'three answers to Lalatia',
  'mg_killnecro2:100': 'an answer, or Tashpi\'s death', 'hh_berosupport:100': 'told to Bero or to Curio', 'hh_theexterminator:100': 'how many rats were cured',
};

test('finding 2744: over the retail files, every line that gives reputation or rank is handed on, or has a reason', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { loadDialogue } = await import('../tools/dialogue-filter.mjs' as string) as any;
  const { scan, parseScript } = await import('../tools/scan-quests.mjs' as string) as any;
  const files = defaultContentList(MW!), t = scan(files), T = buildEffectTables(t.refEffects as never, t.quests as never), roads = T.stageThanks!;
  const sum = (o: object | undefined): number => Object.values(o ?? {}).reduce((a: number, n) => a + (n as number), 0);
  // 1. No line is forgotten by the table.
  const forgotten: string[] = [];
  for (const d of loadDialogue(files).dials.values()) for (const i of d.infos.values()) {
    if (!i.result) continue;
    const p = parseScript(i.result);
    for (const st of p.standing) {
      const key = `${st.quest}:${st.index}`, own = (i.conds ?? []).filter((c: any) => c.type === '4' && c.name === st.quest);
      const holds = (c: any, n: number): boolean => [n === c.value, n !== c.value, n > c.value, n >= c.value, n < c.value, n <= c.value][Number(c.cmp)]!;
      if (roads.has(key) || !T.questStages.has(st.quest) || (own.length > 0 && !(T.questStages.get(st.quest) ?? []).some((n) => n > 0 && n < st.index && own.every((c: any) => holds(c, n))))) continue;
      const has = T.stageStanding?.get(key), rep = st.rep.reduce((a: number, [, n]: [string, number]) => a + Math.max(n, 0), 0);
      const mine = (p.raiseGives.find((r: any) => r.quest === st.quest && r.index === st.index)?.raises ?? {}) as Record<string, number>;
      if (rep > sum(has?.rep) || st.raise.length > (has?.raise.length ?? 0) || sum(mine) > sum(T.stageRaises?.get(key))) forgotten.push(`${key} ${i.id}`);
    }
  }
  assert.deepEqual(forgotten, []);
  // 2. Two friends who stand at the same place: the other has what the reporter's line gave.
  const less = new Set<string>();
  for (const [key, list] of roads) {
    const cut = key.lastIndexOf(':'), q = key.slice(0, cut), idx = Number(key.slice(cut + 1));
    const from = (T.questStages.get(q) ?? []).filter((n) => n > 0 && n < idx);
    const credited = from.filter((n) => { const s = creditServer(['a', 'b'], T); s.setJournal('a', q, n); s.setJournal('b', q, n); return s.write('a', q, idx)['b']!.stage === idx; });
    for (const r of list) for (const n of credited) {
      const fits = (have: number, cmp: number, v: number): boolean => [have === v, have !== v, have > v, have >= v, have < v, have <= v][cmp]!;
      if (!(r.at ?? []).every(([k, cmp, v]) => k !== q || fits(n, cmp, v))) continue;
      const pick = (cmp: number, v: number): number => [v, v + 1, v + 1, v, v - 1, v][cmp]!;
      const at: Record<string, number> = { ...Object.fromEntries((r.at ?? []).map(([k, cmp, v]) => [k, pick(cmp, v)])), ...Object.fromEntries((r.with ?? [])), [q]: n };
      const num = Object.fromEntries((r.num ?? []).map(([k, cmp, v]) => [k, pick(cmp, v)]));
      const ranks = Object.fromEntries([...Object.keys(r.rep ?? {}), ...(r.raise ?? []), ...(r.house ? [r.house] : [])].filter((f) => f !== r.stranger).map((f) => [f, r.rank ?? 1]));
      const h = who(at, ranks, num), g = roadGift(list, h, h), st = T.stageStanding?.get(key), ra = T.stageRaises?.get(key);
      const short = Object.entries(r.rep ?? {}).some(([f, v]) => v > Math.max(g?.rep[f] ?? 0, st?.rep[f] ?? 0))
        || (r.raise ?? []).length > Math.max(g?.raise.length ?? 0, st?.raise.length ?? 0) || Object.entries(r.raises ?? {}).some(([k, v]) => v > Math.max(g?.raises[k] ?? 0, ra?.[k] ?? 0));
      if (short) less.add(key);
    }
  }
  assert.deepEqual([...less].filter((k) => ANSWERS[k] === undefined), [], 'a friend is credited here and gets less than the reporter');
  assert.deepEqual(Object.keys(ANSWERS).filter((k) => !roads.has(k)), [], 'the list names no stage that is gone');
  // 3. No line that raises a rank asks for something the server does not judge and the game would (a skill, a rank by name).
  const ranks = [...roads].flatMap(([k, l]) => l.filter((r) => r.raise && (r.maybe ?? []).some((m) => m.startsWith('1 ') && !m.startsWith('1 50 '))).map(() => k));
  assert.deepEqual(ranks, []);
  // 4. The three of the finding, and Odirniran, through the credit code. Two are each friend's own to take since finding 2684 (`pick`): nothing is credited, and
  // the friend hears the line that is theirs.
  const pay = (q: string, from: number, to: number, house: string, more: Record<string, number> = {}, stranger = false): unknown => {
    const s = creditServer(['a', 'b'], T);
    for (const l of ['a', 'b']) { s.setJournal(l, q, from); if (!stranger || l === 'b') s.docOf(l).factions[house] = { rank: 3, reputation: 0 }; for (const [k, v] of Object.entries(more)) s.setJournal(l, k, v); }
    s.write('a', q, to);
    return s.docOf('b').factions[house];
  };
  assert.deepEqual([T.pickStages?.get('hr_rescuesarethi')?.has(100), T.pickStages?.get('hr_oldflame')?.has(110)], [true, true]);
  assert.deepEqual([pay(HR, 70, 100, 'redoran'), pay(OLD, 50, 110, 'redoran')], [{ rank: 3, reputation: 0 }, { rank: 3, reputation: 0 }], 'still to be had from Athyn Sarethi and Hlaren Ramoran');
  assert.deepEqual(pay('hh_odirniran', 70, 100, 'hlaalu', {}, true), { rank: 3, reputation: 10 }, 'the reporter is not of the House');
  assert.deepEqual(pay('hh_odirniran', 70, 100, 'hlaalu'), { rank: 3, reputation: 10 }, 'Vedelea was saved by both');
  assert.deepEqual(pay('hh_odirniran', 10, 100, 'hlaalu'), { rank: 3, reputation: 5 });
  const aryon = (votes: number): unknown => { const h = who({ b7_telvannihort: 50 }, {}, { hortatorvotes: votes }); return roadGift(roads.get('b7_telvannihort:70')!, h, h)?.raises; };
  assert.deepEqual([aryon(6), aryon(5)], [{ reputation: 4 }, undefined], 'Aryon to whoever comes with the votes and without his own');
});
