// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// tools/quest-ends.ts, held to the two dead ends that were found by reading: the six Nords (CO_13a, finding 2587) and the price list
// (EB_TradeSpy, finding 2589). Without the mend it must name them, with it it must not. First on small books written by hand, then on the retail
// masters (skipped without them). A model that finds nothing at all would pass the second half alone, so both halves stand in one test. The other things
// credit hands on (a topic, a script, a death, a thing, an open menu) are held the same way, each on a small book: taken out of the tables, the old fault is named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';
import { condition, inOrder, statements, World, worldOf, type Db, type Dial, type Info, type Reckoned, type Rules } from '../tools/quest-ends';

const told = (r: Reckoned): string[] => r.deadEnds.map((d) => `${d.stage} lacks ${d.lacks.join(', ')}`);
/** The server's tables without finding 2587: nobody is shown past the stage at which their script shows them. */
const without2587 = (t: EffectTables): EffectTables => ({ ...t, gatedEnables: new Map([...t.gatedEnables].map(([q, l]) => [q, l.filter((g) => !(g.selfBase === true && g.when[0]?.cmp === 'gt'))])) });

test('what a command of a script stands under', () => {
  assert.deepEqual(condition('( GetJournalIndex "CO_13a" >= 10 )'), { k: 'stage', id: 'co_13a', cmp: 'ge', v: 10 });
  assert.deepEqual(condition('( player->GetItemCount "a thing" > 0 )'), { k: 'thing', id: 'a thing', cmp: 'gt', v: 0 });
  assert.deepEqual([condition('( OnDeath == 1 )'), condition('( GetDisabled == 0 )'), condition('( doOnce == 0 )')], [{ k: 'died' }, null, { k: 'open' }]);
  const s = statements('begin x\nif ( GetJournalIndex q < 10 )\n  Disable\n  return\nelseif ( GetDeadCount "a man" > 0 ) ; he fell\n  Journal "Q" 20\nelse\n  "The Chest"->AddItem "letter" 1\nendif\nStartScript other\nChoice "Yes 3" 1 "No" 2\nend');
  assert.deepEqual(s.map((x) => [x.op, x.ref, x.args]), [['disable', null, []], ['journal', null, ['q', '20']], ['additem', 'the chest', ['letter', '1']], ['startscript', null, ['other']], ['choice', null, ['1', '2']]]);
  const lt = { k: 'stage', id: 'q', cmp: 'lt', v: 10 }, ge = { ...lt, cmp: 'ge' }, fell = { k: 'dead', id: 'a man', cmp: 'gt', v: 0 };
  assert.deepEqual(s.map((x) => x.asked), [[lt], [ge, fell], [ge, { ...fell, cmp: 'le' }], [ge], [ge]], 'after the return only who is past 10');
});

// ---------------------------------------------------------------- two small books
type C = [type: string, name: string, cmp: string, value: number];
let n = 0;
const line = (actor: string, conds: C[], result = '', text = ''): Info => ({ id: `i${++n}`, file: 0, index: 0, text, result, actor, rank: -1, sex: -1, pcRank: -1,
  conds: conds.map(([type, name, cmp, value]) => ({ type, fn: type === '1' ? '50' : 'JX', cmp, name, value })) });
const dial = (id: string, type: number, ...infos: Info[]): [string, Dial] => [id, { id, type, infos: new Map(infos.map((i) => [i.id, i])) }];
const book = (dials: [string, Dial][], scripts: Record<string, string> = {}, attached: Record<string, string[]> = {}): Db => ({ dials: new Map(dials), scripts: new Map(Object.entries(scripts)), startup: new Set(),
  attached: new Map(Object.entries(attached)), refsById: new Map(), contItems: new Map(), actorItems: new Map(), levItems: new Map(), npcFaction: new Map() });
const J = (cmp: string, value: number, q = 'q'): C => ['4', q, cmp, value];
const [EQ, GT, GE, LT, LE] = ['0', '2', '3', '4', '5'] as const;
/** Every topic is common talk in these books. */
const tools = { topicLinks: () => [] };
const of = (db: Db, effects: unknown, quest: object, refs: unknown, actors: unknown = {}, less = (t: EffectTables): EffectTables => t): World =>
  new World(db, less(buildEffectTables(effects as never, { q: quest } as never)), { q: quest as never }, refs, actors, tools);

const lay = (item: string, target: string) => ({ op: 'additem', cmd: 'additem', args: [item, '1'], source: 'info:talk:1', site: 'info:talk:1:2', target });
const letter = (inPack: boolean): World => of(book([dial('talk', 0,
  line('mevure', [J(GE, 30), J(LE, 40)]),
  line('mevure', [['1', '', EQ, 2]], 'Journal Q 40'),
  line('mevure', [['1', '', EQ, 1]], 'Journal Q 30\n"chest"->AddItem letter 1'),
  line('mevure', [J(LT, 20)], 'Journal Q 20\nChoice "I can help." 1 "No." 2')),
dial('prices', 0, line('mevure', [J(EQ, 0)], 'Journal Q 10'), line('mevure', [J(GE, 30), J(LT, 50), ['5', 'letter', GT, 0]], 'Journal Q 50\nPlayer->RemoveItem letter 1'))]),
{ stages: { 'q:30': [lay('letter', 'chest')] }, writers: { 'q:30': ['info:talk:1'] } }, { stages: [10, 20, 30, 40, 50], branches: [40, 50], choices: [[30, 40]] },
{ hall: { 'c:7:0': { id: 'chest', ops: ['additem'], stages: ['q:30'] } } }, inPack ? { hall: { 'c:7:0': 1 } } : {});

test('the letter in the chest: named without finding 2589, with the way into it, and gone with it', () => {
  const r = letter(false).reckon('Q', { laid: false });
  assert.deepEqual(told(r), ['30 lacks thing:letter']);
  assert.match(r.deadEnds[0]!.way.at(-1)!, /^given 30 by a friend at 20 /);
  assert.equal(r.deadEnds[0]!.way.some((w) => w.includes('-> 50')), false);
  assert.deepEqual(told(letter(false).reckon('q')), []);
  assert.deepEqual(told(letter(true).reckon('q')), ['30 lacks thing:letter'], 'laid into a person\'s pack it is not the friend\'s');
});

test('who came while I was away: named without finding 2587, and gone with it', () => {
  const who = { source: 'script:campman', implicit: true, target: 'toralf', args: [] };
  const nords = (less?: (t: EffectTables) => EffectTables): string[] => told(of(book([dial('drastic', 0, line('carnius', [J(LT, 10)], 'Journal Q 10')),
    dial('equipment', 0, line('toralf', [J(EQ, 10)], 'Journal Q 20'), line('toralf', [J(EQ, 20)], 'Journal Q 30'))],
  { campman: 'begin campman\nif ( GetJournalIndex Q < 10 )\n  if ( GetDisabled == 0 )\n    Disable\n  endif\nelseif ( GetJournalIndex Q == 10 )\n  if ( GameHour > 20 )\n    Enable\n  endif\nendif\nif ( GetJournalIndex Q == 30 )\n  if ( OnDeath == 1 )\n    Journal Q 40\n  endif\nendif\nend' }, { campman: ['toralf'] }),
  { stages: { 'q:10': [{ op: 'enable', cmd: 'enable', site: 'script:campman:8', when: [{ quest: 'q', cmp: 'eq', value: 10 }], also: [{ text: 'gamehour gt 20' }], ...who }] },
    unattributed: [{ op: 'disable', cmd: 'disable', site: 'script:campman:4', when: [{ quest: 'q', cmp: 'lt', value: 10 }], ...who }], writers: { 'q:20': ['info:equipment:1'], 'q:40': ['script:campman'] } },
  { stages: [10, 20, 30, 40], branches: [40] }, { camp: { 'c:8:0': { id: 'toralf', ops: ['disable', 'enable'], stages: ['q:10'] } } }, { camp: { 'c:8:0': 1 } }, less).reckon('q'));
  assert.deepEqual(nords(without2587), ['20 lacks here:toralf']);
  assert.deepEqual(nords(), []);
});

test('a way a player alone can lose as well is not named', () => {
  // `b` may be dead or not: the model does not know who is asked for with "= 0", so the first line may be said and the second one too.
  const w = of(book([dial('talk', 0, line('a', [J(EQ, 0)], 'Journal Q 10'), line('a', [J(EQ, 10), ['6', 'b', EQ, 0]], 'Journal Q 30'), line('a', [J(EQ, 10)], 'Journal Q 20'))]),
    {}, { stages: [10, 20, 30], branches: [30] }, {}).reckon('q');
  assert.deepEqual([told(w), w.gaps, w.states], [[], [], 4]);
  assert.deepEqual([w.judged, w.alone], [true, [20]], 'but it is said that 20 was not judged');
});

test('a quest the model cannot finish for a player alone never counts as clean', () => {
  // The seal is asked for at 10 and handed out at 30 only: a rule is missing somewhere, and nothing can be said about friends.
  const r = of(book([dial('talk', 0, line('a', [J(EQ, 0)], 'Journal Q 10'), line('a', [J(EQ, 10), ['5', 'seal', GE, 1]], 'Journal Q 30'), line('b', [J(EQ, 30)], 'Player->AddItem seal 1'))]),
    {}, { stages: [10, 30], branches: [30] }, {}).reckon('q');
  assert.deepEqual([r.judged, r.alone, told(r)], [false, [0, 10], []]);
});

test('what lies behind a stage a player alone gets stuck at is named as not judged, and hides no dead end beside it', () => {
  // b's road (20) leads nowhere, for anybody. From there a friend is handed 25, without the key; from 10 as well, and that one is a dead end of credit.
  const r = of(book([dial('talk', 0, line('a', [J(EQ, 0)], 'Journal Q 10'), line('b', [J(EQ, 10)], 'Journal Q 20\nPlayer->AddItem stone 1'), line('a', [J(EQ, 10)], 'Journal Q 25\nPlayer->AddItem key 1'),
    line('c', [J(EQ, 25), ['5', 'key', GE, 1], ['5', 'stone', GE, 1]], 'Journal Q 30'), line('a', [J(EQ, 25), ['5', 'key', GE, 1]], 'Journal Q 30'))]),
  {}, { stages: [10, 20, 25, 30], branches: [30], items: { 20: { stone: 1 } } }, {}).reckon('q');
  assert.deepEqual([r.judged, told(r), r.alone, r.gaps], [true, ['25 lacks thing:key'], [20], [25]]);
});

test('a quest that was not reckoned says so', () => {
  const w = of(book([dial('talk', 0, line('a', [J(EQ, 0)], 'Journal Q 10'))]), {}, { stages: [10] }, {});
  assert.deepEqual([w.reckon('q').oneStage, w.reckon('q').judged], [true, false]);
  assert.throws(() => w.reckon('q_misspelt'), /no quest called q_misspelt/);
});

// ---------------------------------------------------------------- what else credit hands on: named when the tables lack it, gone when they have it
const FROM_10 = (result: string, ...more: Info[]): [string, Dial] => dial('talk', 0, line('a', [J(EQ, 0)], 'Journal Q 10'), line('a', [J(EQ, 10)], result), ...more);
const bothWays = (name: string, db: () => Db, row: object, lacks: string, effects: unknown = {}, refs: unknown = {}): void => {
  const at = (more: object): Reckoned => of(db(), effects, { stages: [10, 20, 30], branches: [30], ...more }, refs).reckon('q');
  assert.deepEqual([told(at({})), at({}).judged], [[`20 lacks ${lacks}`], true], `${name}: without it`);
  assert.deepEqual([told(at(row)), at(row).gaps], [[], []], `${name}: with it`);
};

test('a topic, a thing, a script and a death that come with the stage', () => {
  bothWays('topic', () => book([FROM_10('Journal Q 20\nAddTopic delivery'), dial('delivery', 0, line('b', [J(EQ, 20)], 'Journal Q 30'))]), { topics: { 20: ['delivery'] } }, 'topic:delivery');
  bothWays('thing', () => book([FROM_10('Journal Q 20\nPlayer->AddItem ring 1', line('b', [J(EQ, 20), ['5', 'ring', GE, 1]], 'Journal Q 30'))]), { items: { 20: { ring: 1 } } }, 'thing:ring');
  bothWays('script', () => book([FROM_10('Journal Q 20\nStartScript driver')], { driver: 'begin driver\nif ( GetJournalIndex Q == 20 )\n  Journal Q 30\nendif\nend' }), { scripts: { 20: ['driver'] } }, 'runs:driver');
  // The foe is there at 10 only: whoever is past it cannot kill him any more.
  bothWays('death', () => book([dial('talk', 0, line('a', [J(EQ, 0)], 'Journal Q 10'), line('a', [J(EQ, 20), ['6', 'foe', GE, 1]], 'Journal Q 30'))],
    { foescript: 'begin foescript\nif ( GetJournalIndex Q < 10 )\n  Disable\nelseif ( GetJournalIndex Q == 10 )\n  Enable\n  if ( OnDeath == 1 )\n    Journal Q 20\n  endif\nelse\n  Disable\nendif\nend' }, { foescript: ['foe'] }),
  { fell: { 20: { foe: 1 } } }, 'dead:foe');
});

test('somebody a global script shows is there only for who has that script', () => {
  bothWays('shown by a script', () => book([FROM_10('Journal Q 20\nStartScript caller', line('guide', [J(EQ, 20)], 'Journal Q 30'))],
    { guidescript: 'begin guidescript\nif ( GetJournalIndex Q < 20 )\n  Disable\nendif\nend', caller: 'begin caller\nif ( GetJournalIndex Q == 20 )\n  guide->Enable\nendif\nend' }, { guidescript: ['guide'] }),
  { scripts: { 20: ['caller'] } }, 'runs:caller, here:guide',
  { stages: { 'q:20': [{ op: 'enable', cmd: 'enable', args: [], target: 'guide', source: 'script:caller', site: 'script:caller:3', when: [{ quest: 'q', cmp: 'eq', value: 20 }] }] } },
  { camp: { 'c:9:0': { id: 'guide', ops: ['enable'], stages: ['q:20'] } } });
});

test('the menu that was open at the stage: named without finding 436, and gone with it', () => {
  const w = (): World => of(book([dial('talk', 0, line('a', [['1', '', EQ, 1]], 'Journal Q 30'), line('a', [J(EQ, 0)], 'Journal Q 10'), line('a', [J(EQ, 10)], 'Journal Q 20\nChoice "Yes." 1'))]),
    {}, { stages: [10, 20, 30], branches: [30] }, {});
  assert.deepEqual(told(w().reckon('q', { menu: false })), ['20 lacks the open menu']);
  assert.deepEqual(told(w().reckon('q')), []);
});

test('the one rule the tool repeats (finding 2589) is still the server\'s', () => {
  const says = /if \(how === 'credit'\) for \(const r of stageActRefs\(contentTable\.effectTables, refsOf, q, i\)\) if \(r\.op === 'additem' && contentTable\.actorHome\(r\.refKey\) === undefined\) world\.stageAct\(p, r, false\);/;
  assert.equal(says.test(readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8')), true, 'server.ts stageReached has changed: change handed() in tools/quest-ends.ts with it');
});

const MW = process.env.OMW_MWDATA;
const retail = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? {} : { skip: 'no retail masters (OMW_MWDATA)' };
test('the retail masters: both named without the mends, neither with them', retail, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const w = await worldOf(defaultContentList(MW!));
  const at = (q: string, rules?: Rules): string[] => { const r = w.reckon(q, rules); assert.equal(r.tooMany, false, `${q}: ${r.states} states`); assert.equal(r.judged, true, `${q}: no way to the end even alone`); return told(r); };
  const red = at('EB_TradeSpy', { laid: false });
  assert.ok(red.includes('30 lacks thing:bk_letterfromllaalam2'), `without 2589: ${red.join('; ')}`);
  assert.deepEqual(at('EB_TradeSpy'), []);
  assert.deepEqual(at('CO_13a'), []);
  const all = w.tables.gatedEnables, before = without2587(w.tables).gatedEnables;
  w.tables.gatedEnables = before;
  try { const r = at('CO_13a'); assert.ok(r.includes('20 lacks here:toralf'), `without 2587: ${r.join('; ')}`); } finally { w.tables.gatedEnables = all; }
  assert.equal(inOrder(w.quests)[0]!.startsWith('a1_'), true, 'the main quests first');
});
