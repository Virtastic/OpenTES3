// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2240: s1886 plays findings 1182 and 1184. This pins, without a browser, what it takes from the retail masters: who the raid sends
// away, the two lines A clicks, the refs whose facts are read, the places, and that B at 10 is more than one step behind the walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s1886'), gone = skipWithout(file);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Bloodmoon.esm');
type State = { journal?: Record<string, number>; factions?: Record<string, number>; choice?: number };
interface S1886 { PLACES: Record<string, { name: string; at: number[]; via: string }>; GONE: { npc: string; ref: string }[];
  RAGASH: { npc: string; ref: string; quest: string; behind: number; ready: number; walks: number; topic: string; menu: string; choice: number; follow: string } }

test('s1886: a short run on the managed peer, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.ok((m['timeoutMs'] as number) <= 15 * 60_000);
  srcMatch(journeyText(), journeyRow('s1886'), 'JOURNEY.md row');
});

test('s1886: the raid sends both away, Ragash follows by the clicked line, and everybody is where the run looks', { skip }, async () => {
  const m = await scenarioExports(file!) as unknown as S1886, { db } = await retail();
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string } };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const say = (npc: string, topic: string, cell: string, state: State) => f.answer(D, { npc, topic, cell, state });
  const raid = code(db.scripts.get('tg_lootmg')!);
  for (const g of m.GONE) {
    srcMatch(raid, new RegExp(`"?${g.npc}"?\\s*->\\s*Disable`, 'i'), g.npc);
    assert.deepEqual(placesOf(db, g.npc).map((p) => p.cell), [m.PLACES['mages']!.name.toLowerCase()]);
  }
  // The server's key of a placed one of Morrowind.esm: file 1, where the scanner says 0. Under the scanner's, no fact is ever found.
  for (const { npc, ref } of [...m.GONE, m.RAGASH]) assert.deepEqual([...db.placed].filter(([, p]) => p.id === npc).map(([key]) => key.replace(/:0$/, ':1')), [ref], npc);
  const { INFO, AENGOTH, MANIS } = await scenarioExports(scenarioFile('s1124')!) as unknown as { INFO: Record<string, string>; AENGOTH: string; MANIS: string };
  assert.deepEqual(placesOf(db, MANIS).map((p) => p.cell), [m.PLACES['mages']!.name.toLowerCase()]);
  assert.doesNotMatch(raid, new RegExp(MANIS, 'i'), 'Manis stays in the hall during the raid: A is asked about the two once he is there');
  const take = say(AENGOTH, "anareren's devil tanto", m.PLACES['rat']!.name, { factions: { 'thieves guild': 0 } });
  assert.equal(take.info, INFO['take']);
  srcMatch(code(take.result!), /StartScript TG_LootMG\b/i);
  const r = m.RAGASH, cell = m.PLACES['arvs']!.name;
  assert.equal(say(r.npc, r.topic, cell, { journal: { [r.quest]: r.ready } }).info, r.menu);
  const go = say(r.npc, r.topic, cell, { journal: { [r.quest]: r.ready }, choice: r.choice });
  assert.equal(go.info, r.follow);
  srcMatch(code(go.result!), new RegExp(`Journal "?${r.quest}"? ${r.walks}\\b`, 'i'));
  srcMatch(code(go.result!), /AiFollow/i);
  const at = placesOf(db, r.npc);
  assert.deepEqual(at.map((p) => p.cell), [cell.toLowerCase()]);
  assert.ok(Math.hypot(at[0]!.pos![0]! - m.PLACES['arvs']!.at[0]!, at[0]!.pos![1]! - m.PLACES['arvs']!.at[1]!) < 300, 'they are set down beside her');
  assert.equal(placesOf(db, m.PLACES['arvs']!.via).filter((p) => p.cell === cell.toLowerCase()).length, 1, 'the anchor');
  srcMatch(code(scriptOn(db, r.npc).text), /GetJournalIndex IL_RescueRagash == 0/i, 'she is there for whoever has the quest, B at 10 too');
  assert.ok(r.behind < r.ready && r.ready < r.walks, 'B is more than one step behind');
});
