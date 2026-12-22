// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1762 (finding 480): the scenario's ids against the retail data: each patient carries the disease, the spell cures that kind
// at the range the scenario casts from, the patient's own script writes 50 once it is gone, and Tharer's two lines are the
// first he would say at 10 and at 50.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MW, ROOT, code, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s1762');
const gone = skipWithout(file), skip = retailSkip(file);
type Patient = { npc: string; cell: string; via: string; at: number[]; atB: number[]; foe?: string; pos: number[]; quest: string; spell: string; disease: string };
type Ex = { THARER: string; BOOK: string; INFO: { sent: string; cured: string }; TEMPLE: { cell: string; via: string; at: number[] }; PATIENTS: Record<string, Patient> };
type Rec = { type: string; subs: [string, Buffer][] };

test('s1762 runs with the peer, casts by the real key, and JOURNEY.md has its row', { skip: gone }, () => {
  const s = readFileSync(file!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /await castAt\(/);
  assert.match(journeyText(), journeyRow('s1762'));
});

test('s1762: the patients, their diseases, the cures and the scripts that wait for them', { skip }, async () => {
  const { PATIENTS, TEMPLE, THARER } = await scenarioExports(file!) as unknown as Ex;
  const { db } = await retail();
  const E = await import(pathToFileURL(join(ROOT, 'server/tools/esm-reader.mjs')).href) as { readRecords: (p: string) => Iterable<Rec>; sub: (r: Rec, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const spells = new Map<string, { type: number; effects: [number, number][] }>(), carries = new Map<string, string[]>();
  for (const r of E.readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = E.zstr(E.sub(r, 'NAME')).toLowerCase();
    if (r.type === 'SPEL') spells.set(id, { type: E.sub(r, 'SPDT')!.readInt32LE(0), effects: r.subs.filter(([k]) => k === 'ENAM').map(([, v]) => [v.readInt16LE(0), v.readInt32LE(4)]) });
    if (r.type === 'NPC_' || r.type === 'CREA') carries.set(id, r.subs.filter(([k]) => k === 'NPCS').map(([, v]) => E.zstr(v).toLowerCase()));
  }
  // [the spell's effect and range (1 touch, 2 target), the disease's spell type (3 disease, 2 blight), what the script polls]
  const want: Record<string, [[number, number], number, string]> = { lette: [[69, 1], 3, 'GetCommonDisease'], queen: [[70, 2], 2, 'GetBlightDisease'] };
  for (const [k, p] of Object.entries(PATIENTS)) {
    const [effect, kind, polls] = want[k]!;
    assert.deepEqual(spells.get(p.spell)?.effects, [effect], `${p.spell}: a cure of that kind, at that range`);
    assert.ok(carries.get(p.npc)?.includes(p.disease), `${p.npc} carries ${p.disease}`);
    assert.equal(spells.get(p.disease)?.type, kind, `${p.disease} is the kind the cure takes away`);
    assert.match(code(scriptOn(db, p.npc).text), new RegExp(`if \\( ${polls} == 0 \\)[\\s\\S]*Journal "?${p.quest}"? 50`, 'i'), `${p.npc}'s script writes 50`);
    const here = (id: string) => placesOf(db, id).filter((x) => x.cell === p.cell.toLowerCase());
    assert.equal(here(p.via).length, 1, `${k}: ${p.via} is placed once in "${p.cell}"`);
    const at = here(p.npc)[0]!.pos!;
    assert.ok(Math.hypot(...p.pos.map((v, i) => v - at[i]!)) < 3, `${k}: the aim is where ${p.npc} is placed`);
    for (const s of [p.at, p.atB]) assert.ok(Math.hypot(at[0]! - s[0]!, at[1]! - s[1]!) < (effect[1] === 1 ? 100 : 400), `${k}: each caster stands within reach`);
    assert.ok(Math.hypot(p.at[0]! - p.atB[0]!, p.at[1]! - p.atB[1]!) > 100, `${k}: neither caster stands in the other's body`);
    if (p.foe) assert.ok(here(p.foe).some((x) => Math.hypot(x.pos![0]! - p.atB[0]!, x.pos![1]! - p.atB[1]!) < 5), `${k}: B stands where a ${p.foe} stood`);
  }
  const t = placesOf(db, THARER)[0]!;
  assert.equal(t.cell, TEMPLE.cell.toLowerCase());
  assert.ok(Math.hypot(t.pos![0]! - TEMPLE.at[0]!, t.pos![1]! - TEMPLE.at[1]!) < 80);
  assert.equal(placesOf(db, TEMPLE.via).filter((x) => x.cell === t.cell).length, 1);
});

test('s1762: Tharer sends them out at first and rewards them at 50', { skip }, async () => {
  const { THARER, BOOK, INFO, TEMPLE, PATIENTS } = await scenarioExports(file!) as unknown as Ex;
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string; unsure: unknown[] } };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const q = PATIENTS['lette']!.quest;
  const says = (journal: object) => f.answer(D, { npc: THARER, topic: 'lette', cell: TEMPLE.cell, state: { journal, factions: { temple: 0 } } });
  const [first, last] = [says({}), says({ [q]: 50 })];
  assert.deepEqual([String(first.info), first.unsure, String(last.info), last.unsure], [INFO.sent, [], INFO.cured, []]);
  assert.match(code(first.result ?? ''), /journal tt_curingtouch 10/i);
  assert.match(code(last.result ?? ''), new RegExp(`journal tt_curingtouch 100[\\s\\S]*additem "?${BOOK}"? 1`, 'i'));
});
