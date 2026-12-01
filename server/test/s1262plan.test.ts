// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1262 plays Azura's shrine quest (DA_Azura) for two players. It rests on DaedraAzura
// (the charge's Enables, the Star for the Signet Ring), staadaScript's OnDeath and Staada's ring.
// This pins, without a browser: the scenario's shape and its JOURNEY.md row, and on the retail
// masters (skipped without them) the statue's cell and script, the seven actors it enables, Staada's
// cell, script and ring, the island's arrival beside her, the shrine's arrival, the anchors, and
// that the quest matrix plans DA_Azura in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivalsInto, code, dist, holdersOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1262');
const skip = skipWithout(FILE);
type Pt = { x: number; y: number; z: number };

test('s1262: one scenario of that id, both characters through the whole quest, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /QUEST = 'da_azura'/);
  for (const c of ['a', 'b']) {
    assert.match(s, new RegExp(`atStatue\\(ctx, ${c}, STATUE, QUEST, 10,`), `${c}: the charge`);
    assert.match(s, new RegExp(`atStatue\\(ctx, ${c}, STATUE, QUEST, 30,`), `${c}: the Star`);
    assert.match(s, new RegExp(`killStaada\\(ctx, f, ${c}\\)`), `${c} kills its own Staada`);
  }
  assert.match(s, /f\.add\(`B \(no \$\{QUEST\}\) sees Staada standing/, 'the Enable must not leak to B');
  assert.match(s, /closeOut\(ctx, f, a, b, 'daz', boot, \{ quest: QUEST, stage: 30, artifact: STAR \}\)/);
  assert.doesNotMatch(s, /RAYNA[^\n]*(hitn|converse|talkTo)/, 'the wise woman is never touched');
  assert.match(journeyText(), journeyRow('s1262'), 'JOURNEY.md has the s1262 row');
});

test('s1262 on the retail masters: the statue, Staada, the ring, the arrivals and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, items, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { STATUE: string; STAADA: string; RING: string; STAR: string; SHRINE: string; ISLAND: string; AT: Record<string, Pt>; ANCHOR: Record<string, string> };
  assert.deepEqual(placesOf(db, m.STATUE).map((p) => p.cell), [m.SHRINE.toLowerCase()], 'one statue, in the shrine');
  const s = scriptOn(db, m.STATUE);
  assert.equal(s.name, 'daedraazura');
  const t = code(s.text);
  assert.match(t, /Journal "DA_Azura", 10[\s\S]*?"golden saint_staada"->Enable/i, 'the charge: 10 and Staada enabled');
  const enabled = [...t.matchAll(/"([^"]+)"->Enable/gi)].map((x) => x[1]!.toLowerCase());
  assert.equal(enabled.length, 7, `seven actors enabled: ${enabled.join(', ')}`);
  for (const id of enabled) assert.equal(placesOf(db, id).length, 1, `${id} is placed once`);
  assert.match(t, /if \( talk == 0 \)\s+return/i, 'nothing without an Activate');
  assert.match(t, /GetJournalIndex "DA_Azura" == 20 \)\s+if \( Player->GetItemCount "Sheogorath's Signet Ring" > 0 \)[\s\S]*?player->AddItem "Misc_soulgem_Azura" 1[\s\S]*?Journal "DA_Azura" 30/i, 'the Star for the ring: 30');
  assert.equal(m.STAR, 'misc_soulgem_azura');
  const staada = placesOf(db, m.STAADA);
  assert.deepEqual(staada.map((p) => p.cell), [m.ISLAND], 'Staada is placed once, on the island');
  assert.ok(dist(staada[0]!.pos!, m.AT.island!) < 700, 'the island arrival is beside her');
  const ss = scriptOn(db, m.STAADA);
  assert.equal(ss.name, 'staadascript');
  assert.match(code(ss.text), /GetJournalIndex "DA_Azura" == 10 \)\s+If \( OnDeath == 1 \)\s+Journal "DA_Azura" 20/i, 'her death writes 20');
  assert.deepEqual(holdersOf(items, m.RING), [m.STAADA], 'the Signet Ring is hers alone');
  assert.ok(doors.some((d) => d.dest === m.ISLAND && d.cell === "rayna drolan's shack" && dist(d.arrive, m.AT.island!) < 2), "the island arrival is the shack door's");
  assert.ok(arrivalsInto(doors, m.SHRINE).some((p) => dist(p, m.AT.shrine!) < 2), "the shrine arrival is its load door's");
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.equal(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `anchor ${rec} is placed once in "${cell}"`);
  const p = plan('da_azura');
  assert.ok(p, 'the planner plans da_azura');
  assert.deepEqual(p.steps.map((x) => x.stage), [10, 20, 25, 30]);
  assert.deepEqual(p.steps.filter((x) => x.act === 'script').map((x) => x.script), ['daedraazura', 'staadascript', 'daedraazura']);
  assert.deepEqual(presetsOf(p), ['misc']);
});
