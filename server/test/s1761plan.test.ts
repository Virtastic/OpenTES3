// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1761 (findings 501, 504, 505): the scenario's ids against the retail data. Every click is the FIRST line that NPC would say
// at that point (tools/dialogue-filter.mjs), each landing is beside its NPC, each cell has a once-placed ref to leave by, and
// the scanner's tables hold the three stages the friend must be left at, each by the rule whose log line the run waits for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildEffectTables } from '../src/phase/effectcheck';
import { MW, code, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s1761');
const gone = skipWithout(file), skip = retailSkip(file);
type Spot = { cell: string; via: string; by: string; at: number[] };
type Ex = { NPC: Record<string, string>; Q: Record<string, string>; INFO: Record<string, string>; SPOTS: Record<string, Spot>; CRUSHER: string; GRINDER: string };

test('s1761 runs with the peer and the tables, and JOURNEY.md has its row', { skip: gone }, () => {
  const s = readFileSync(file!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /OMW_PHASE_TABLES/);
  assert.match(journeyText(), journeyRow('s1761'));
});

test('s1761: every click is the line that NPC says at that stage', { skip }, async () => {
  const { NPC, Q, INFO, SPOTS, CRUSHER, GRINDER } = await scenarioExports(file!) as unknown as Ex;
  const { db } = await retail();
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string; unsure: unknown[] } };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const says = (npc: string, topic: string, cell: string, state: object, want: string, writes: RegExp | null): void => {
    const a = f.answer(D, { npc, topic, cell, state: { factions: { temple: 0 }, ...state } });
    assert.deepEqual([String(a.info), a.unsure], [want, []], `${npc} on "${topic}" ${JSON.stringify(state)}`);
    if (writes) assert.match(code(a.result ?? ''), writes, `${npc} on "${topic}"`);
  };
  const [temple, fane] = [SPOTS['temple']!.cell, SPOTS['fane']!.cell], at = (q: string, i: number) => ({ journal: { [Q[q]!]: i } });
  says(NPC['tharer']!, 'lette', temple, {}, INFO['sent']!, /journal tt_curingtouch 10/i);
  says(NPC['tharer']!, 'lette', temple, { ...at('patient', 10), dead: { lette: 1 } }, INFO['died']!, /journal tt_curingtouch 200/i);
  for (const st of [{}, at('vow', 10)]) says(NPC['endryn']!, 'sanctus shrine', fane, st, INFO['heard']!, /journal tt_sanctusshrine 10[\s\S]*choice[^\n]* 1 [^\n]* 2/i);
  says(NPC['endryn']!, 'sanctus shrine', fane, { ...at('vow', 10), choice: 1 }, INFO['vow']!, /journal tt_sanctusshrine 20/i);
  const wait = f.answer(D, { npc: NPC['endryn'], topic: 'sanctus shrine', cell: fane, state: { factions: { temple: 0 }, ...at('vow', 10), choice: 2 } });
  assert.doesNotMatch(code(wait.result ?? ''), /journal/i, 'choice 2, "wait", writes nothing');
  // What 501 was: at 20 the greeting of the same Endryn breaks the vow, for a friend who never took it.
  says(NPC['endryn']!, 'greeting', fane, at('vow', 20), INFO['broken']!, /journal tt_sanctusshrine 70/i);
  // Lalatia's greeting (s1140 has played it): Crusher in the pack, on the quest, Blunt Weapon (function 15) below 40.
  const g = infoOf(db, 'greeting 5', INFO['grinder']!)!;
  assert.equal(g.actor?.toLowerCase(), NPC['lalatia']);
  assert.deepEqual(g.conds.map((c) => [c.name || Number(c.fn), c.cmp, c.value]), [[Q['hammer'], '3', 1], [CRUSHER, '3', 1], [15, '4', 40]]);
  assert.match(code(g.result), new RegExp(`journal ic29_crusher 50[\\s\\S]*additem "?${GRINDER}"? 1`, 'i'));
});

test('s1761: the landings, and the refs the trips start from', { skip }, async () => {
  const { SPOTS } = await scenarioExports(file!) as unknown as Ex;
  const { db } = await retail();
  for (const [k, s] of Object.entries(SPOTS)) {
    const here = (id: string) => placesOf(db, id).filter((p) => p.cell === s.cell.toLowerCase());
    assert.equal(here(s.via).length, 1, `${k}: ${s.via} is placed once in "${s.cell}"`);
    const p = here(s.by)[0];
    assert.ok(p?.pos, `${k}: ${s.by} stands in "${s.cell}"`);
    const d = Math.hypot(p!.pos![0]! - s.at[0]!, p!.pos![1]! - s.at[1]!), up = Math.abs(p!.pos![2]! - s.at[2]!);
    assert.ok(k === 'fane' || (d < 80 && up < 40), `${k}: the landing is ${Math.round(d)} units from ${s.by}, ${Math.round(up)} up or down`);
  }
});

test('s1761: each stage A writes is one the tables leave to the friend, by the rule the run waits for', { skip }, async () => {
  const { Q } = await scenarioExports(file!) as unknown as Ex;
  const { files } = await retail();
  const { scan, loadOverrides, DEFAULT_OVERRIDES } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[], o: object) => { quests: Record<string, object> }; loadOverrides: (f: string) => object; DEFAULT_OVERRIDES: string };
  const t = buildEffectTables({}, scan(files, { overrides: loadOverrides(DEFAULT_OVERRIDES) }).quests);
  const by = (q: string, i: number): string[] => (['choice', 'journey', 'pick'] as const).filter((k) => t[`${k}Stages`]?.get(Q[q]!)?.has(i));
  assert.deepEqual([by('patient', 200), by('hammer', 50), by('vow', 20)], [['choice'], ['pick'], ['journey']]);
  assert.deepEqual(by('patient', 100), [], 'the cure is still shared');
});
