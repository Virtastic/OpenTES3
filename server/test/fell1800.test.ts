// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1800: THE FRIEND WHO WAITED AT THE FARM. One of two kills the Orcs' chief in the shrine and tells Alof beside the
// other: FG_AlofsFarm 50 reaches both. Eydis pays (100) by the count of the dead alone, and the friend's was 0: she gave them the
// order once more. Retail part skips without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';
// @ts-ignore -- a plain .mjs tool, no types
import { newState, collect, finish } from '../tools/quest-items.mjs';

const EQ = '0', GT = '2', GE = '3', LT = '4';
const dead = (name: string, cmp = GE, value = 1) => ({ type: '6', fn: 'DX', cmp, name, value });
const line = (index: number, conds: object[]) => ({ from: `info:x:${index}`, conds, parsed: { stagesSet: [{ quest: 'q', index }], effects: [] } });
const fell = (...sources: object[]): unknown =>
  Object.fromEntries((sq.stageFell as (...a: unknown[]) => { index: string; fell: Record<string, number> }[])(sources, { q: {} }).map((r) => [r.index, r.fell]));

test('1800: whom a stage rests on being dead, while a later line counts them again', () => {
  const last = line(100, [dead('burub')]);
  assert.deepEqual(fell(line(50, [dead('Burub')]), last), { 50: { burub: 1 } });
  assert.deepEqual(fell(line(50, [dead('burub', GT, 0)]), line(50, [dead('burub', GE, 3)]), last), { 50: { burub: 1 } }, 'the least any line asks for');
  assert.deepEqual(fell(line(50, [dead('burub', EQ, 2)]), last), { 50: { burub: 2 } });
  assert.deepEqual(fell(line(50, [dead('burub')])), {}, 'nobody counts them again');
  assert.deepEqual(fell(line(50, [dead('burub')]), line(50, []), last), {}, 'one line does not ask');
  assert.deepEqual(fell(line(50, [dead('burub', LT, 1)]), last), {}, 'the line wants them alive');
  assert.deepEqual(fell(line(50, [dead('burub')]), line(100, [dead('burub', LT, 1)])), {}, 'the later line wants them alive');
});

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm'));
test('1800: on the retail data a friend credited a stage that rests on a kill has that kill on their count, never less than they had', { skip }, async (t) => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  const scanned = sq.scan(defaultContentList(MW!)) as { quests: Record<string, { fell?: Record<string, Record<string, number>> }> };
  const rows = Object.entries(scanned.quests).flatMap(([q, r]) => Object.entries(r.fell ?? {}).map(([i, f]) => `${q}:${i} ${JSON.stringify(f)}`));
  t.diagnostic(`${rows.length} stages: ${rows.join(', ')}`);
  assert.deepEqual(scanned.quests['fg_alofsfarm']!.fell, { 50: { 'burub gra-bamog': 1 } });
  const s = creditServer(['lead', 'waited', 'fought'], buildEffectTables(scanned as never, scanned.quests as never));
  for (const l of ['lead', 'waited', 'fought']) s.setJournal(l, 'fg_alofsfarm', 30);
  s.docOf('fought')['kills'] = { 'Burub gra-Bamog': 2 };
  const said: unknown[] = [];
  for (const l of ['waited', 'fought']) {
    const peer = s.by(l).peer, send = peer.sendEvent.bind(peer);
    peer.sendEvent = ((n: string, b: never) => { if (n === 'WorldKillCount') said.push([l, b]); return send(n, b); }) as typeof peer.sendEvent;
  }
  s.write('lead', 'fg_alofsfarm', 50);
  assert.equal(s.stageOf('waited', 'fg_alofsfarm'), 50);
  assert.deepEqual(s.docOf('waited')['kills'], { 'burub gra-bamog': 1 });
  assert.deepEqual(s.docOf('fought')['kills'], { 'Burub gra-Bamog': 2 });
  assert.deepEqual(said, [['waited', { refId: 'burub gra-bamog', count: 1 }]], 'the page is told, once');
});

// OT3-3557 (finding 2596): the count comes without the death, so the friend can still kill them. Where a line asks for exactly one, that
// kill must not count (worldstate.ts tallyKill, by the table's killedOnce; phasefork.test.ts plays it).
test('2596: on the retail data everybody a credited count is about, and of whom something asks exactly one death, is known to die once', { skip }, async (t) => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  const { readRecords } = await import('../tools/esm-reader.mjs' as string) as { readRecords(f: string): Iterable<never> };
  const scanned = sq.scan(defaultContentList(MW!)) as { quests: Record<string, { fell?: Record<string, Record<string, number>> }> };
  const st = newState() as { exactlyOne: Set<string> };
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) collect(st, r);
  const once = new Set((finish(st) as { killedOnce: string[] }).killedOnce);
  const counted = new Set(Object.values(scanned.quests).flatMap((r) => Object.values(r.fell ?? {}).flatMap((f) => Object.keys(f))));
  const exact = [...counted].filter((id) => st.exactlyOne.has(id)).sort();
  t.diagnostic(exact.join(', '));
  assert.ok(exact.includes('corprus_stalker_fgcs') && exact.includes('teres arothan'), exact.join(', '));
  assert.deepEqual(exact.filter((id) => !once.has(id)), []);
});
