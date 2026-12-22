// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1764 (OT3-933, finding 500): the scenario's ids against the retail data: both victims are hostile, stand once and do not
// respawn, so their deaths are shared; both are in the scanner's story kills, so they stand again after 2 game hours; the
// shrine asks for the player's own kill; Tharer's two lines are the first he would say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MW, ROOT, code, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s1764');
const gone = skipWithout(file), skip = retailSkip(file);
type Spot = { npc?: string; cell: string; via: string; at: number[] };
type Ex = { THARER: string; TOPIC: string; Q: string; CUIRASS: string; INFO: { sent: string; paid: string }; TEMPLE: Spot; VICTIMS: Record<string, Spot> };
type Rec = { type: string; subs: [string, Buffer][] };

test('s1764 runs with the peer and the tables, waits by the game clock, and JOURNEY.md has its row', { skip: gone }, () => {
  const s = readFileSync(file!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /OMW_PHASE_TABLES/);
  assert.match(s, /abs0 \+ late/);
  assert.match(journeyText(), journeyRow('s1764'));
});

test('s1764: the victims are shared bodies that stand again, and the landings are beside them', { skip }, async () => {
  const { VICTIMS, TEMPLE, THARER, CUIRASS } = await scenarioExports(file!) as unknown as Ex;
  const { db, files } = await retail();
  const E = await import(pathToFileURL(join(ROOT, 'server/tools/esm-reader.mjs')).href) as { readRecords: (p: string) => Iterable<Rec>; sub: (r: Rec, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const { scan, loadOverrides, DEFAULT_OVERRIDES } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[], o: object) => { storyKills: Record<string, unknown> }; loadOverrides: (f: string) => object; DEFAULT_OVERRIDES: string };
  const story = scan(files, { overrides: loadOverrides(DEFAULT_OVERRIDES) }).storyKills;
  const who = new Map<string, { fight: number; respawns: boolean }>();
  for (const r of E.readRecords(join(MW!, 'Morrowind.esm'))) if (r.type === 'NPC_' || r.type === 'CREA') {
    who.set(E.zstr(E.sub(r, 'NAME')).toLowerCase(), { fight: E.sub(r, 'AIDT')?.[2] ?? 0, respawns: ((E.sub(r, 'FLAG')?.readUInt32LE(0) ?? 0) & (r.type === 'NPC_' ? 4 : 2)) !== 0 });
  }
  for (const s of [...Object.values(VICTIMS), { ...TEMPLE, npc: THARER }]) {
    const p = placesOf(db, s.npc!);
    assert.deepEqual(p.map((x) => x.cell), [s.cell.toLowerCase()], `${s.npc} stands once, in "${s.cell}"`);
    assert.ok(Math.hypot(...s.at.map((v, i) => v - p[0]!.pos![i]!)) < 80, `the landing is beside ${s.npc}`);
    assert.equal(placesOf(db, s.via).filter((x) => x.cell === s.cell.toLowerCase()).length, 1, `${s.via} is placed once in "${s.cell}"`);
  }
  for (const v of Object.values(VICTIMS)) {
    assert.ok(who.get(v.npc!)!.fight >= 80 && !who.get(v.npc!)!.respawns, `${v.npc}: hostile, so one shared body; not respawning by itself`);
    assert.ok(story[v.npc!], `${v.npc} is a story kill: back after 2 game hours, not 72`);
  }
  assert.match(code(scriptOn(db, VICTIMS['warlord']!.via).text), new RegExp(`GetDeadCount "${VICTIMS['warlord']!.npc}" >= 1 \\)\\s*Player->AddItem ${CUIRASS} 1`, 'i'));
});

test('s1764: Tharer names Delvam at first and pays for the death', { skip }, async () => {
  const { THARER, TOPIC, Q, INFO, TEMPLE, VICTIMS } = await scenarioExports(file!) as unknown as Ex;
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string; unsure: unknown[] } };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const says = (state: object) => f.answer(D, { npc: THARER, topic: TOPIC, cell: TEMPLE.cell, state: { factions: { temple: 0 }, ...state } });
  const first = says({}), alive = says({ journal: { [Q]: 10 } }), paid = says({ journal: { [Q]: 10 }, dead: { [VICTIMS['delvam']!.npc!]: 1 } });
  assert.deepEqual([first, alive, paid].map((a) => [String(a.info), a.unsure]), [[INFO.sent, []], [INFO.sent, []], [INFO.paid, []]]);
  assert.match(code(first.result ?? ''), /journal tt_mawia 10/i);
  assert.match(code(paid.result ?? ''), /journal tt_mawia 100/i);
});
