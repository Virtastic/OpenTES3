// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1271: SHUT IN THE THRONE ROOM. Both doors of Helseth's throne room (KarrodDoorScript) stay barred while
// KarrodFightStart is 3 and KarrodBeaten is 0. The friend is credited TR_Champion 70 with the 3. Helseth writes 80 only to
// somebody with KarrodBeaten > 0, but credit handed on only what a line sets, not what it asks for: a friend who was away
// for the end of the duel came back at 80 with KarrodBeaten 0, and both doors barred. Retail part skips without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const EQ = '0', GT = '2', GE = '3', LT = '4';
const line = (index: number, ...asks: [string, string, number][]) => ({ from: `info:x:${index}`, parsed: { stagesSet: [{ quest: 'q', index }] },
  conds: asks.map(([name, cmp, value]) => ({ type: '2', fn: 'sX', cmp, name, value })) });
const needs = (sources: object[], globals: object = {}): unknown =>
  Object.fromEntries((sq.stageNeeds as (...a: unknown[]) => { index: string; need: object }[])(sources, { q: { globals } }, (g: string) => g !== 'pcwerewolf').map((r) => [r.index, r.need]));

test('1271: a stage rests on a global when every line that writes it asks for some of it', () => {
  assert.deepEqual(needs([line(80, ['KarrodBeaten', GT, 0])]), { 80: { karrodbeaten: 1 } });
  assert.deepEqual(needs([line(80, ['dead', EQ, 8]), line(80, ['dead', GE, 5])]), { 80: { dead: 5 } }, 'the least any of them asks for');
  assert.deepEqual(needs([line(80, ['dead', EQ, 8]), line(80)]), {}, 'one line does not ask');
  assert.deepEqual(needs([line(80, ['dead', EQ, 8]), { ...line(80), conds: undefined }]), {}, 'a script writes it too');
  assert.deepEqual(needs([line(80, ['dead', EQ, 0], ['days', LT, 5])]), {}, 'nothing has to have happened');
  assert.deepEqual(needs([line(80, ['pcwerewolf', EQ, 1])]), {}, 'a body is nobody else\'s');
  assert.deepEqual(needs([line(80, ['side', EQ, 1])], { 40: { set: { side: 1 } }, 50: { set: { side: 2 } } }), {}, 'another stage hands it on, or it is a choice');
});

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm'));
test('1271: on the retail data a friend credited Helseth\'s word on the duel is not barred in, and a count of their own is not turned back', { skip }, async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  const scanned = sq.scan(defaultContentList(MW!)) as { quests: Record<string, { globals?: Record<string, { need?: Record<string, number> }> }> };
  const all: Record<string, number> = {};
  for (const [q, r] of Object.entries(scanned.quests)) for (const [i, g] of Object.entries(r.globals ?? {})) for (const [n, v] of Object.entries(g.need ?? {})) all[`${q}:${i} ${n}`] = v;
  // The whole list, read against the scripts on 2026-12-22. A new row wants the same look: is it something that happened
  // in the story (a duel, trolls dead, a roll), or about whoever is asking?
  assert.deepEqual(all, {
    'b7_telvannihort:60 telvannidead': 6, 'ht_monopoly:100 monopolyvotes': 3, 'ms_crimsonplague:10 plagueactivate': 1, 'ms_crimsonplague:40 plaguestage': 7,
    'tr_shrinedead:115 shrinecleanse': 1, 'tr_champion:80 karrodbeaten': 1, 'tr_blade:45 museumdonations': 2,
    'bm_frostgiant1:80 trollsdead': 8, 'bm_frostgiant1:81 trollsdead': 8, 'co_13:20 colonynord': 10, 'co_9:30 carniusloc': 1, 'co_9:40 carniusloc': 2,
  });
  const s = creditServer(['lead', 'friend'], buildEffectTables(scanned as never, scanned.quests as never));
  const globals = (l: string): Record<string, number> => (s.docOf(l)['globals'] ??= {}) as Record<string, number>;
  for (const l of ['lead', 'friend']) { s.setJournal(l, 'tr_champion', 70); s.setJournal(l, 'bm_frostgiant1', 30); globals(l)['karrodfightstart'] = 3; }
  globals('lead')['karrodbeaten'] = 2; // he has had his say
  s.write('lead', 'tr_champion', 80);
  assert.equal(s.stageOf('friend', 'tr_champion'), 80);
  assert.equal(globals('friend')['karrodbeaten'], 2, 'the doors open, and Helseth\'s next lines ask for it too');
  globals('lead')['trollsdead'] = 8; globals('friend')['trollsdead'] = 9;
  s.write('lead', 'bm_frostgiant1', 80);
  assert.equal(globals('friend')['trollsdead'], 9, 'never turned back');
});
