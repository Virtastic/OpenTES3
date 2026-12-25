// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1620: PAID WITH THE FRIEND, AND ONCE MORE FOR THEIR OWN. Trebonius takes Tarer's book and pays two potions
// (MS_Apologies 10); his line asks for stage 5 or later and the book, so it is open to whoever stands at 10 with a book. The friend
// beside the one who hands in was credited 10 and the potions, kept their own book, and was paid again for it. The same with the two
// traitors who buy Odral's deed (HH_ReplaceDocs 50, 55): one's reward by credit, the other's for the deed. One person gets one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const cond = (type: string, cmp: string, name: string, value: number, fn = 'JX') => ({ type, fn, cmp, name, value }); // cmp: 0 =, 3 >=, 4 <, 2 >
const choice = cond('1', '0', '', 1, '50');

test('1620: which hand-ins stay open to whoever stands at their stage with the thing', () => {
  type L = { id: string; actor: string; conds: unknown[]; result: string };
  const line = (id: string, conds: unknown[], result = '', actor = 'mage'): L => ({ id, actor, conds, result });
  const pay = 'Journal Q 10\r\nPlayer->RemoveItem "book" 1\r\nPlayer->AddItem "potion" 1';
  const rows = (...ls: L[]): unknown => {
    const dial = { id: 'topic', type: 0, infos: new Map(ls.map((l) => [l.id, l])) };
    const sources = ls.map((l) => ({ from: `info:topic:${l.id}`, parsed: sq.parseScript(l.result), actor: l.actor, result: l.result, conds: l.conds, dial, info: l }));
    return (sq.stageHandIn as (...a: unknown[]) => unknown)(sources, { q: { items: { 10: { potion: 1 } } } });
  };
  const book = cond('5', '2', 'book', 0), open = [{ quest: 'q', index: '10', items: { book: 1 } }];
  assert.deepEqual(rows(line('p', [cond('4', '3', 'Q', 5), book], pay)), open);
  assert.deepEqual(rows(line('p', [cond('4', '4', 'Q', 10), book], pay)), [], 'its own condition closes it');
  assert.deepEqual(rows(line('done', [cond('4', '3', 'Q', 10)]), line('p', [book], pay)), [], 'another line answers from the stage on');
  assert.deepEqual(rows(line('done', [cond('4', '3', 'Q', 10), cond('5', '0', 'book', 0)]), line('p', [book], pay)), open, 'not to whoever has the book');
  assert.deepEqual(rows(line('done', [cond('4', '3', 'Q', 10)], '', 'guard'), line('p', [book], pay)), open, 'somebody else says that');
  assert.deepEqual(rows(line('m', [book], 'Choice "Here." 1'), line('p', [choice], pay)), open, 'by way of a question');
  assert.deepEqual(rows(line('m', [book, cond('4', '4', 'Q', 10)], 'Choice "Here." 1'), line('p', [choice], pay)), [], 'that is not asked again');
  assert.deepEqual(rows(line('p', [book], `${pay}\r\nDisable`)), [], 'the speaker is gone');
  assert.deepEqual(rows(line('done', [cond('4', '3', 'R', 100)]), line('p', [book], `${pay}\r\nJournal R 100`)), [], 'closed by the other quest it moves');
  assert.deepEqual(rows(line('p', [cond('3', '0', 'given', 0), book], `${pay}\r\nset given to 1`)), [], 'closed by its own local, which the credit hands on (096)');
});

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm')) ? 'no retail Data Files' : false;
let read: Promise<{ quests: Record<string, { handIn?: unknown }>; tables: EffectTables }> | undefined;
const retail = () => (read ??= (async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  const scanned = sq.scan(defaultContentList(MW!)) as { quests: Record<string, { handIn?: unknown }> };
  return { quests: scanned.quests, tables: buildEffectTables(scanned as never, scanned.quests as never) };
})());

test('1620: in the three games these are Trebonius and the two traitors', { skip }, async () => {
  const { quests } = await retail();
  assert.deepEqual(Object.fromEntries(Object.entries(quests).filter(([, q]) => q.handIn).map(([id, q]) => [id, q.handIn])), {
    ms_apologies: { 10: { bk_aedra_tarer_unique: 1 } },
    hh_replacedocs: { 50: { bk_landdeedfake_hhrd: 1 }, 55: { bk_landdeedfake_hhrd: 1 } },
  });
});

for (const [q, from, stage, thing, reward] of [
  ['ms_apologies', 5, 10, 'bk_aedra_tarer_unique', { p_cure_common_unique: 1, p_levitation_e: 1 }],
  ['hh_replacedocs', 10, 50, 'bk_landdeedfake_hhrd', { 'amulet of domination': 1 }],
  ['hh_replacedocs', 10, 55, 'bk_landdeedfake_hhrd', { 'murdrum ring': 1 }],
] as const) test(`1620: ${q} ${stage}: the friend is paid once, by credit or for their own`, { skip }, async () => {
  const { tables } = await retail();
  const s = creditServer(['first', 'holds', 'has not'], tables);
  for (const who of ['first', 'holds', 'has not']) s.setJournal(who, q, from);
  s.docOf('holds').inventory = [{ id: thing.toUpperCase(), n: 1 }];
  const seen = s.write('first', q, stage);
  assert.deepEqual([seen.holds!.stage, seen['has not']!.stage], [stage, stage], 'the quest goes on for both');
  assert.deepEqual(seen['has not']!.items, reward, 'nothing to hand in: paid with the credit');
  assert.deepEqual(seen.holds!.items, {}, 'the line is still open to them and pays for theirs');
});

for (const [one, other] of [[50, 55], [55, 50]] as const) test(`1620: the friend sells their own deed to the other traitor (${one}, then ${other}): nobody paid before is paid again`, { skip }, async () => {
  const { tables } = await retail();
  const s = creditServer(['first', 'holds', 'has not'], tables);
  for (const who of ['first', 'holds', 'has not']) s.setJournal(who, 'hh_replacedocs', 10);
  s.docOf('holds').inventory = [{ id: 'bk_landdeedfake_hhrd', n: 1 }];
  s.write('first', 'hh_replacedocs', one);
  s.docOf('holds').inventory = [];
  const seen = s.write('holds', 'hh_replacedocs', other);
  assert.deepEqual([seen.first?.items ?? {}, seen['has not']?.items ?? {}], [{}, {}]);
});
