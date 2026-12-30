// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 786: A SECOND GOLDBRAND. Boethiah's shrine (DaedraBoethiah2) hands over Goldbrand, writes DA_Boethiah
// 70 and sets its own `state` to 10. It asks for the quest at 60 or later, so only `state` stops it from paying again.
// The friend beside the finisher is credited 70 and Goldbrand, but kept `state` 0: their own click on the shrine paid
// them a second one. phase-quests.json creditLocals now names that local, and party credit hands it on (096's path).
// Finding 787: `companion` is what puts "Companion Share" in an actor's talk. The wounded bear of BM_Beasts sets it on
// the client that writes 30; the friend credited 30 could not take the arrow out of the bear.
// Finding 789: a traitor of House Hlaalu pays for Odral's land deed (HH_ReplaceDocs 50, 55) and sets their own local, and
// the line above asks for that local. Finding 096 credited such a local only where the paying line itself asks for it, so a
// friend credited with the stage and the reward handed over their own deed and was paid again.
// Finding 2124: each of the six Skaal stones writes its ritual's 10 with its own `doOnce` 1, and takes the finished errand only from who has it.
// Finding 2210: the wolf door of Hrothmund's Barrow opens for whoever's own `controlvar` is 2, and hears no answer once BM_Airship_a is 20.
// Retail part skips without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
import { STONE_OF } from '../src/core/stuckrepair';
import { frame, newWorld, parse } from './scriptplay';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const shrine = (asks: string, gives = 'Player->AddItem "katana" 1'): string => `Begin Shrine
short talk
short state
if ( OnActivate == 1 )
\tset talk to 1
endif
if ( talk == 1 )
\tif ( GetJournalIndex "DA_X" ${asks} )
\t\tif ( State == 0 )
\t\t\t${gives}
\t\t\tJournal "DA_X" 70
\t\t\tset state to 10
\t\tendif
\tendif
endif
End`;
const rowsOf = (text: string, run = 'client', refs = 1): unknown => (sq.scriptCreditLocals as (...a: unknown[]) => unknown)(new Map([['shrine', text]]),
  { shrine: { run, attachedTo: ['stone'] } }, new Map(Array.from({ length: refs }, (_, i) => [`c:${i + 1}:0`, { id: 'Stone', cell: 'x' }])));

test('786: the local that is all that keeps a script from paying twice is credited with the stage', () => {
  assert.equal(typeof sq.scriptCreditLocals, 'function', 'scan-quests.mjs exports scriptCreditLocals');
  assert.deepEqual(rowsOf(shrine('>= 60')), { da_x: { 70: ['state@c:1:0'] } });
  assert.deepEqual(rowsOf(shrine('== 60')), {}, 'the stage itself closes this one');
  assert.deepEqual(rowsOf(shrine('< 70')), {}, 'and this one');
  assert.deepEqual(rowsOf(shrine('>= 60', 'MessageBox "Well done."')), {}, 'nothing is handed over');
  assert.deepEqual(rowsOf(shrine('>= 60'), 'world'), {}, 'the peer runs it: no own copy');
  assert.deepEqual(rowsOf(shrine('>= 60'), 'client', 9), {}, 'one object, not every one of a kind');
});

test('787: the local that opens or closes an actor\'s pack to the player is credited with the stage', () => {
  const bear = (name: string): string => `Begin Bear
short ${name}
if ( riekkilled >= 5 )
\tif ( GetJournalIndex DA_X < 30 )
\t\tJournal DA_X 30
\t\tset ${name} to 1
\tendif
endif
End`;
  assert.deepEqual(rowsOf(bear('companion')), { da_x: { 30: ['companion@c:1:0'] } });
  assert.deepEqual(rowsOf(bear('doonce')), {}, 'any other local that pays nothing');
});

test('2124: the local a script asks for before its next stage, and gives nobody any more, is credited with the stage', () => {
  const stone = (first: string, then = 'doOnce == 1', more = ''): string => `Begin Stone
short doOnce
if ( OnActivate == 1 )
\tif ( GetJournalIndex DA_X ${first} )
\t\tif ( doOnce == 0 )
\t\t\tset doOnce to 1
\t\t\tJournal DA_X 10
\t\tendif
\telseif ( GetJournalIndex DA_X = 50 )
\t\tif ( ${then} )
\t\t\tset doOnce to 2
\t\t\tJournal DA_X 100
\t\tendif
\tendif
endif
${more}
End`;
  assert.deepEqual(rowsOf(stone('< 10')), { da_x: { 10: ['doonce@c:1:0'] } });
  assert.deepEqual(rowsOf(stone('< 60')), {}, 'they can still get it themselves');
  assert.deepEqual(rowsOf(stone('< 10', 'doOnce < 2')), {}, 'who has nothing is served too');
  assert.deepEqual(rowsOf(stone('< 10', 'doOnce == 1', 'if ( GetDistance Player < 100 )\n\tset doOnce to 1\nendif')), {}, 'another way to it');
  assert.deepEqual(rowsOf(stone('< 10').replace('Journal DA_X 10', 'Journal DA_X 10\n\t\t\tMessageBox "Will you?" "Yes" "No"')), {}, 'a question that is open on the writer\'s page alone');
});

test('2210: the local a door asks for before it lets anybody through is credited with the stage', () => {
  const door = (opens: string, box = ''): string => `Begin Door
short said
if ( OnActivate == 1 )
\tif ( said == 0 )
\t\tset said to 1
\telseif ${opens}
\t\tactivate
\tendif
endif
if ( GetJournalIndex DA_X >= 20 )
\treturn
endif
if ( said == 1 )
\tif ( GetButtonPressed == 2 )
\t\tMessageBox "You may pass."${box}
\t\tset said to 2
\t\tJournal DA_X 20
\telse
\t\tset said to -1
\t\tJournal DA_X 10
\tendif
endif
End`;
  assert.deepEqual(rowsOf(door('said > 1')), { da_x: { 20: ['said@c:1:0'] } }, 'the right answer, and not the wrong one');
  assert.deepEqual(rowsOf(door('( said != 1 )')), {}, 'who has nothing gets through too');
  assert.deepEqual(rowsOf(door('said > 1', ' "Yes" "No"')), {}, 'a question that is open on the writer\'s page alone');
});

test('789: the local that makes the line above answer is credited with the reward it ends', () => {
  const line = (id: string, conds: unknown[], result = '', actor = 'crassius') => ({ id, actor, conds, result });
  const is = (name: string, value: number) => ({ type: '3', fn: 'sX', cmp: '0', name, value });
  const choice = { type: '1', fn: '50', cmp: '0', name: '', value: 1 };
  const pay = line('pay', [choice], 'Journal Q 50\r\nPlayer->AddItem "amulet" 1\r\nSet givenDocuments to 1\r\nSet mood to 1');
  const names = (...above: object[]): string[] => (sq.localsAnsweredAbove as (...a: unknown[]) => string[])({ infos: new Map([...above, pay].map((l) => [(l as { id: string }).id, l])) }, pay);
  assert.deepEqual(names(line('done', [is('givenDocuments', 1)])), ['givendocuments']);
  assert.deepEqual(names(line('done', [is('givenDocuments', 0)])), [], 'it asks for the time before');
  assert.deepEqual(names(line('done', [is('givenDocuments', 1)], '', 'rovone')), [], 'somebody else says it');
  assert.deepEqual(names(line('done', [is('givenDocuments', 1), choice])), [], 'an answer to a choice, not to the topic');
});

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm'));
type Line = { result?: string; actor?: string };
type Scanned = { quests: Record<string, { stages?: (number | string)[]; creditLocals?: Record<string, string[]> }>; scriptClasses: object };
/** The three masters, read and scanned once for this file. */
let read: Promise<{ db: { scripts: Map<string, string>; placed: Map<string, unknown>; dials: Map<string, { type: number; infos: Map<string, Line> }> }; scanned: Scanned }> | undefined;
const retail = () => (read ??= (async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  return { db: sq.load(defaultContentList(MW!)) as never, scanned: sq.scan(defaultContentList(MW!)) as Scanned };
})());

test('786, 787, 789: on the retail data that is Boethiah\'s shrine and the bear, and the friend is credited 70 with Goldbrand and with it',
  { skip }, async () => {
    const { db, scanned } = await retail();
    assert.deepEqual(sq.scriptCreditLocals(db.scripts, scanned.scriptClasses, db.placed), {
      da_boethiah: { 70: ['state@c:320831:0'] },
      bm_beasts: { 10: ['doonce@c:10509:2'], 30: ['companion@c:19439:2'], 40: ['companion@c:19439:2'] },
      // Finding 2124: the stones, the horker that swims ahead, and Malacath, who pays only whom he sent (1618).
      bm_earth: { 10: ['doonce@c:10916:2'] }, bm_sun: { 10: ['doonce@c:10510:2'] }, bm_trees: { 10: ['doonce@c:10512:2'] }, bm_wind: { 10: ['doonce@c:10511:2'] },
      bm_water: { 10: ['doonce@c:10899:2'], 50: ['moving@c:32237:2'] }, da_malacath: { 10: ['state@c:331093:0'] },
      bm_airship_a: { 20: ['controlvar@c:19769:2'] }, // finding 2210
    });
    const tables = buildEffectTables(scanned as never, scanned.quests as never);
    assert.deepEqual(tables.stageLocals?.get('da_boethiah:70'), ['state@c:320831:0']);
    assert.deepEqual(tables.stageLocals?.get('bm_beasts:30'), ['companion@c:19439:2']);
    assert.deepEqual(scanned.quests.hh_replacedocs!.creditLocals, { 50: ['givendocuments'], 55: ['givendocuments'] });
    const s = creditServer(['first', 'friend'], tables);
    for (const who of ['first', 'friend']) s.setJournal(who, 'da_boethiah', 60);
    const seen = s.write('first', 'da_boethiah', 70)['friend']!;
    assert.deepEqual([seen.stage, seen.items], [70, { katana_goldbrand_unique: 1 }]);
  });

test('2124: a friend who was given the beginning of a ritual finishes it at their own stone', { skip }, async () => {
  const { db, scanned } = await retail();
  const credited = scanned.quests as Scanned['quests'];
  for (const [quest, id] of Object.entries(STONE_OF)) {
    const names = credited[quest]!.creditLocals?.[10] ?? [];
    assert.ok(names.length === 1 && names[0]!.startsWith('doonce@'), `${quest} 10 names ${names.join()}`);
    const s = parse(id, db.scripts.get(id)!);
    const stone = (doOnce: number): number | undefined => {
      const w = newWorld([['stones', 2]]), own = new Map(doOnce ? [['doonce', doOnce]] : []);
      w.journal.set('bm_stones', 50); w.journal.set(quest, Math.max(...s.asks.get(`getjournalindex ${quest}`) ?? s.asks.get(`getjournalindex "${quest}`)!));
      w.inputs.set('player -> getitemcount bm_waterlife_unique1', 1);
      for (let i = 0; i < 6; i++) { if (i === 2) w.events.add('onactivate'); else w.events.delete('onactivate'); frame(s, own, w); }
      return w.journal.get(quest);
    };
    assert.notEqual(stone(0), 100, `${quest}: without it the stone never answers`);
    assert.equal(stone(1), 100, quest);
  }
});

test('2210: a friend who stood by when the wolf door had its answer gets into the barrow, today and on another day', { skip }, async () => {
  const { db, scanned } = await retail();
  const names = scanned.quests.bm_airship_a!.creditLocals?.[20] ?? [];
  const door = parse('wolfdoorscript', db.scripts.get('wolfdoorscript')!);
  /** Clicks on the door three times, each time with the right answer; how often it let them through. */
  const through = (journal: number, controlvar: number): number => {
    const w = newWorld(), own = new Map(controlvar ? [['controlvar', controlvar]] : []);
    if (journal) w.journal.set('bm_airship_a', journal);
    for (let i = 0; i < 12; i++) {
      if (i % 4 === 0) w.events.add('onactivate'); else w.events.delete('onactivate');
      w.inputs.set('getbuttonpressed', i % 4 === 2 ? 2 : -1);
      frame(door, own, w);
    }
    return w.log.filter((l) => /^activate/i.test(l)).length;
  };
  assert.equal(through(0, 0), 2, 'control: alone, one answer and then two times through');
  assert.equal(through(20, 0), 0, 'the friend without the word: no answer counts any more');
  assert.equal(through(20, names.includes('controlvar@c:19769:2') ? 2 : 0), 3, 'the friend as they are credited');
  assert.equal(scanned.quests.bm_airship_a!.creditLocals?.[10], undefined, 'a friend\'s wrong answer shuts nobody else out');
});

// The stages an NPC's line writes as it takes something from the player: a party of four stands at the stage before. One
// of them hands in; then a friend does the same with their own copy. And the writer goes straight on to the next line of the
// same person. No credit takes a friend's own copy away: another quest may ask for it too.
test('a party of four at each hand-in of the three games: all of them or none are credited, and nobody is paid twice', { skip }, async () => {
  const { db, scanned } = await retail();
  const tables = buildEffectTables(scanned as never, scanned.quests as never);
  const FOUR = ['writer', 'f1', 'f2', 'f3'], friends = FOUR.slice(1);
  const seen = new Set<string>(), wrong: string[] = [];
  let all = 0, own = 0, goneOn = 0;
  const stagesOf = (text: string): [string, number][] => [...text.matchAll(/^\s*journal[\s,]+"?([\w']+)"?[\s,]+(\d+)/gim)].map((m) => [m[1]!.toLowerCase(), Number(m[2])]);
  const bare = (result?: string): string => String(result ?? '').replace(/;.*$/gm, '');
  /** Every stage each person writes, for "their next line". */
  const says = new Map<string, Set<number>>();
  for (const { type, infos } of db.dials.values()) for (const { result, actor } of type === 4 ? [] : infos.values()) {
    for (const [q, n] of stagesOf(bare(result))) { const k = `${actor?.toLowerCase()} ${q}`; says.set(k, (says.get(k) ?? new Set()).add(n)); }
  }
  for (const { type, infos } of db.dials.values()) for (const { result, actor } of type === 4 ? [] : infos.values()) {
    const text = bare(result);
    if (!/player"?\s*->\s*removeitem/i.test(text)) continue;
    for (const [q, stage] of stagesOf(text)) {
      const key = `${q} ${stage}`;
      const before = (scanned.quests[q]?.stages ?? []).map(Number).filter((n) => n < stage);
      if (seen.has(key) || before.length === 0) continue;
      seen.add(key);
      const party = () => { const c = creditServer(FOUR, tables); for (const who of FOUR) c.setJournal(who, q, Math.max(...before)); return c; };
      const s = party();
      const first = s.write('writer', q, stage);
      const got = friends.filter((f) => first[f]!.stage === stage).length;
      if (got === friends.length) all++; else if (got === 0) own++; else wrong.push(`${key}: ${got} of 3 friends credited`);
      if (new Set(friends.map((f) => JSON.stringify(first[f]!.items))).size > 1) wrong.push(`${key}: the friends got different things`);
      if (got === 0 && Object.keys(first.f1!.items).length) wrong.push(`${key}: paid without the stage`);
      const second = s.write('f1', q, stage);
      for (const who of FOUR) if (Object.keys(second[who]!.items).length) wrong.push(`${key}: ${who} is paid again when a friend hands in too`);
      if (friends.some((f) => Object.values(first[f]!.items).some((n) => n < 0))) wrong.push(`${key}: a friend's own copy is taken`);
      const next = Math.min(...[...says.get(`${actor?.toLowerCase()} ${q}`) ?? []].filter((n) => n > stage));
      if (Number.isFinite(next)) {
        goneOn++;
        const on = party();
        on.write('writer', q, stage);
        const then = on.write('writer', q, next);
        if (new Set(friends.map((f) => `${then[f]!.stage} ${JSON.stringify(then[f]!.items)}`)).size > 1) wrong.push(`${key}, then ${next}: the friends stand apart`);
        if (then.f1!.stage === stage && Object.keys(then.f1!.items).length) wrong.push(`${key}, then ${next}: paid without the stage`);
      }
      if (second.f1!.stage !== stage || second.writer!.stage !== stage) wrong.push(`${key}: the friend's own hand-in did not count`);
    }
  }
  assert.deepEqual(wrong.slice(0, 10), []);
  assert.ok(all > 200 && own > 50 && goneOn > 50, `it looked at the hand-ins: ${all} credited to all, ${own} each on their own, ${goneOn} with a next line`);
});

// OT3-2360: the items the game only hands out are bound (tools/quest-items.mjs `handedOut`), so a friend cannot be given
// one by the person who has it. They need not be: each has it from the credit, or their own talk is still to come.
test('a friend beside the one who is handed a bound item is given it too, or can still ask for their own', { skip }, async () => {
  const { db, scanned } = await retail();
  // @ts-ignore -- a plain .mjs tool, no types
  const { newState, collect, finish } = await import('../tools/quest-items.mjs');
  // @ts-ignore -- a plain .mjs tool, no types
  const { readRecords } = await import('../tools/esm-reader.mjs');
  const st = newState();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) collect(st, r);
  const handed = new Set<string>(finish(st).handedOut);
  const tables = buildEffectTables(scanned as never, scanned.quests as never);
  const wrong: string[] = [], looked = new Set<string>();
  let given = 0, asks = 0;
  for (const { type, infos } of db.dials.values()) for (const { result } of type === 4 ? [] : infos.values()) {
    const text = String(result ?? '').replace(/;.*$/gm, '');
    const items = [...text.matchAll(/player"?\s*->\s*additem\s*,?\s*(?:"([^"]+)"|([^\s,"]+))/gi)].map((m) => (m[1] ?? m[2])!.toLowerCase()).filter((i) => handed.has(i));
    for (const item of items) for (const m of text.matchAll(/^\s*journal[\s,]+"?([\w']+)"?[\s,]+(\d+)/gim)) {
      const q = m[1]!.toLowerCase(), stage = Number(m[2]);
      const before = (scanned.quests[q]?.stages ?? []).map(Number).filter((n) => n < stage);
      const s = creditServer(['writer', 'friend'], tables);
      if (before.length) for (const who of ['writer', 'friend']) s.setJournal(who, q, Math.max(...before));
      const friend = s.write('writer', q, stage).friend!;
      looked.add(item);
      if (friend.stage !== stage) asks++; else if ((friend.items[item] ?? 0) > 0) given++; else wrong.push(`${q} ${stage}: credited without ${item}`);
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(given > 10 && asks > 10 && looked.size > 40, `${given} given with the credit, ${asks} still to ask, ${looked.size} of ${handed.size} items come with a stage`);
});
