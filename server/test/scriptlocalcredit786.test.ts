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
// Retail part skips without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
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
      bm_beasts: { 30: ['companion@c:19439:2'], 40: ['companion@c:19439:2'] },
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
