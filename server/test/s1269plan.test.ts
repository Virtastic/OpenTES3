// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1269 plays the Arenim tomb (MS_ArenimTomb) for two players by its two endings with
// Satyana, one NPC, asked to follow both. This pins, without a browser: the scenario's shape and its
// JOURNEY.md row, and on the retail masters (skipped without them) the six INFOs' speakers,
// filters and results, the amulet's one holder, satyanaScript's ForceGreeting with the amulet and
// its Disable from 100, and that the quest matrix plans MS_ArenimTomb with the same lines in its
// misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { code, holdersOf, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1269');
const skip = skipWithout(FILE);

test('s1269: one scenario of that id, both endings, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /QUEST = 'ms_arenimtomb'/);
  srcMatch(s, /answer\(ctx, f, a, 1, INFO\.give, 0\)/, 'A hands the amulet over');
  srcMatch(s, /answer\(ctx, f, b, 2, INFO\.keep, Math\.PI\)/, 'B keeps it');
  srcMatch(s, /c\.cmd\(`loot:\$\{REMAINS\}:\$\{AMULET\}`\)/);
  srcMatch(journeyText(), journeyRow('s1269'), 'JOURNEY.md has the s1269 row');
});

test('s1269 on the retail masters: the INFOs, the amulet, satyanaScript and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, items, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { SATYANA: string; AMULET: string; REMAINS: string; TOMB: string; INFO: Record<string, string> };
  const greeting = (id: string) => [...db.dials].find(([k, d]) => /^greeting \d$/.test(k) && d.infos.has(id))?.[0];
  const want: Record<string, { topic: string; result: RegExp; choice?: number }> = {
    meet: { topic: greeting(m.INFO.meet!) ?? '?', result: /Journal MS_ArenimTomb 10/i },
    amulet: { topic: "father's amulet", result: /Choice "Yes, I'll help you find your father's amulet\." 1 "Find it yourself\." 2/i },
    help: { topic: "father's amulet", result: /Journal MS_ArenimTomb 50\s+AiFollow Player/i, choice: 1 },
    found: { topic: greeting(m.INFO.found!) ?? '?', result: /Choice "Give her the amulet\." 1 "Keep the amulet\." 2/i },
    give: { topic: greeting(m.INFO.give!) ?? '?', result: /Journal MS_ArenimTomb 100[\s\S]*Player->RemoveItem "amulet_Agustas_unique" 1/i, choice: 1 },
    keep: { topic: greeting(m.INFO.keep!) ?? '?', result: /Journal MS_ArenimTomb 110[\s\S]*SetFight 100\s+StartCombat Player/i, choice: 2 },
  };
  for (const [k, w] of Object.entries(want)) {
    const info = infoOf(db, w.topic, m.INFO[k]!);
    assert.ok(info, `INFO ${m.INFO[k]} (${k}) is in "${w.topic}"`);
    assert.equal(info.actor, m.SATYANA, `${k}: the speaker`);
    srcMatch(info.result, w.result, `${k}: ${JSON.stringify(info.result)}`);
    if (w.choice) assert.ok(info.conds.some((c) => c.fn === '50' && c.value === w.choice), `${k} answers choice ${w.choice}`);
  }
  assert.ok(infoOf(db, greeting(m.INFO.found!)!, m.INFO.found!)!.conds.some((c) => c.name === m.AMULET && c.cmp === '2' && c.value === 0), 'her question wants the amulet held');
  assert.deepEqual(holdersOf(items, m.AMULET), [m.REMAINS], 'the amulet is in the remains alone');
  assert.deepEqual(placesOf(db, m.REMAINS).map((p) => p.cell), [m.TOMB.toLowerCase()]);
  assert.deepEqual(placesOf(db, m.SATYANA).map((p) => p.cell), [m.TOMB.toLowerCase()]);
  const ss = scriptOn(db, m.SATYANA);
  assert.equal(ss.name, 'satyanascript');
  const t = code(ss.text);
  srcMatch(t, /GetJournalIndex MS_ArenimTomb >= 100 \)\s+if \( CellChanged == 1 \)\s+Disable/i, 'gone from 100 on a cell change');
  srcMatch(t, /Player->GetItemCount "amulet_Agustas_unique" > 0 \)[\s\S]*?GetDistance Player <= 256 \)[\s\S]*?ForceGreeting/i, 'the ForceGreeting with the amulet');
  const p = plan('ms_arenimtomb');
  assert.ok(p, 'the planner plans ms_arenimtomb');
  assert.equal(p.steps.find((x) => x.stage === 50)?.expectInfo, m.INFO.amulet);
  assert.equal(p.steps.find((x) => x.stage === 100)?.expectInfo, m.INFO.found);
  assert.deepEqual(presetsOf(p), ['misc']);
});
