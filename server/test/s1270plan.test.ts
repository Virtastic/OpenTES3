// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1270 plays the paralyzed barbarian (MV_ParalyzedBarbarian), a travelling encounter, for
// two players: A's potion cure removes WitchWither from Hisin Deep-Raed, and his own script credits
// ANY character below 100 whose copy of him lacks the spell (65, then the Icecap by "spell to cure
// disease"), so a shared RemoveSpell would hand B A's cure. This pins, without a browser: the
// scenario's shape and its JOURNEY.md row, and on the retail masters (skipped without them) the
// five INFOs, hisin_deep_raed's credit, the Icecap he carries, his road, and that the quest matrix
// plans MV_ParalyzedBarbarian in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { code, holdersOf, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1270');
const skip = skipWithout(FILE);

test('s1270: one scenario of that id, two cures, the leak check, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /QUEST = 'mv_paralyzedbarbarian'/);
  srcMatch(s, /\{ topic: 'enchantment', expectInfo: INFO\.enchant \}, \{ choice: 1, expectInfo: INFO\.potionPath \}/);
  srcMatch(s, /\{ topic: 'potion of cure common disease', expectInfo: INFO\.cure \}/);
  srcMatch(s, /await cure\(ctx, f, a, 0\);[\s\S]*leaked[\s\S]*await cure\(ctx, f, b, Math\.PI\);/);
  srcMatch(journeyText(), journeyRow('s1270'), 'JOURNEY.md has the s1270 row');
});

test('s1270 on the retail masters: the INFOs, hisin_deep_raed, the Icecap and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, items, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { HISIN: string; POTION: string; ICECAP: string; ROAD: string; INFO: Record<string, string> };
  const greet = [...db.dials].find(([k, d]) => /^greeting \d$/.test(k) && d.infos.has(m.INFO.greet!))?.[0];
  const want: Record<string, { topic: string; result: RegExp; choice?: number }> = {
    greet: { topic: greet ?? '?', result: /Journal "MV_ParalyzedBarbarian" 10/i },
    enchant: { topic: 'enchantment', result: /Journal "MV_ParalyzedBarbarian" 20\s+Choice "I can help you\. I'll find you a potion/i },
    potionPath: { topic: 'enchantment', result: /AddTopic "potion of Cure Common Disease"\s+Journal "MV_ParalyzedBarbarian" 40/i, choice: 1 },
    cure: { topic: 'potion of cure common disease', result: /Player->RemoveItem "p_cure_common_s" 1\s+RemoveSpell "witchwither"\s+RemoveItem "Icecap_unique" 1\s+Player->AddItem "Icecap_unique" 1\s+Journal "MV_ParalyzedBarbarian" 110/i },
    spellCure: { topic: 'spell to cure disease', result: /Player->AddItem "Icecap_unique" 1\s+Journal "MV_ParalyzedBarbarian" 110/i },
  };
  for (const [k, w] of Object.entries(want)) {
    const info = infoOf(db, w.topic, m.INFO[k]!);
    assert.ok(info, `INFO ${m.INFO[k]} (${k}) is in "${w.topic}"`);
    assert.equal(info.actor, m.HISIN, `${k}: the speaker`);
    srcMatch(info.result, w.result, `${k}: ${JSON.stringify(info.result)}`);
    if (w.choice) assert.ok(info.conds.some((c) => c.fn === '50' && c.value === w.choice), `${k} answers choice ${w.choice}`);
  }
  const cure = infoOf(db, 'potion of cure common disease', m.INFO.cure!)!;
  assert.ok(cure.conds.some((c) => c.name === 'mv_paralyzedbarbarian' && c.cmp === '0' && c.value === 40), 'the potion cure is for 40');
  assert.ok(infoOf(db, 'spell to cure disease', m.INFO.spellCure!)!.conds.some((c) => c.name === 'mv_paralyzedbarbarian' && c.value === 65), 'the spell credit is for 65');
  const hs = scriptOn(db, m.HISIN);
  assert.equal(hs.name, 'hisin_deep_raed');
  srcMatch(code(hs.text), /GetJournalIndex "MV_ParalyzedBarbarian" < 100 \)\s+if \( GetSpell "WitchWither" == 0 \)\s+Journal "MV_ParalyzedBarbarian" 65\s+ForceGreeting/i, 'his script credits a cure it did not see');
  assert.deepEqual(holdersOf(items, m.ICECAP), [m.HISIN], 'the Icecap is his alone');
  assert.deepEqual(placesOf(db, m.HISIN).map((p) => p.cell), [m.ROAD]);
  const p = plan('mv_paralyzedbarbarian');
  assert.ok(p, 'the planner plans mv_paralyzedbarbarian');
  assert.equal(p.steps.find((x) => x.stage === 10)?.expectInfo, m.INFO.greet);
  assert.equal(p.steps.find((x) => x.stage === 20)?.expectInfo, m.INFO.enchant);
  assert.deepEqual(presetsOf(p), ['misc']);
});
