// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1266 plays Mephala's quest (DA_Mephala) for two players: Taros Dral's job, the poison
// in Balyn's pot through poisonfoodScript's box, and the Ring at Mephala's altar, whose script kills
// Balyn in the poisoner's world. This pins, without a browser: the scenario's shape and its
// JOURNEY.md row, and on the retail masters (skipped without them) the two INFOs, the cauldron's
// and the altar's scripts, Balyn's watched door kept clear of the street arrival, the arrivals and
// anchors, and that the quest matrix plans DA_Mephala in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivalsInto, code, dist, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1266');
const skip = skipWithout(FILE);
type Pt = { x: number; y: number; z: number };

test('s1266: one scenario of that id, both characters to the Ring, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /QUEST = 'da_mephala'/);
  assert.match(s, /converse\(ctx, c, TAROS, \[\{ topic: 'sensitive matters', expectInfo: INFO\.job \}, \{ choice: 1, expectInfo: INFO\.help \}\]/);
  assert.match(s, /atStatue\(ctx, c, CAULDRON, QUEST, 50, \{ button: 0,/, 'the poison by the box\'s button 0');
  assert.match(s, /atStatue\(ctx, c, ALTAR, QUEST, 60,/);
  assert.match(s, /await playQuest\(ctx, f, a, b, 0\);[\s\S]*await playQuest\(ctx, f, b, null, Math\.PI\);/);
  assert.match(s, /closeOut\(ctx, f, a, b, 'dmp', boot, \{ quest: QUEST, stage: 60, artifact: RING \}\)/);
  assert.match(journeyText(), journeyRow('s1266'), 'JOURNEY.md has the s1266 row');
});

test('s1266 on the retail masters: Taros Dral, the cauldron, the altar, Balyn and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { TAROS: string; ALTAR: string; CAULDRON: string; BALYN: string; PETALS: string; RING: string; HALL: string; HOUSE: string; STREET: string; INFO: Record<string, string>; AT: Record<string, Pt>; BALYN_DOOR: Pt; ANCHOR: Record<string, string> };
  const job = infoOf(db, 'sensitive matters', m.INFO.job!);
  assert.ok(job);
  assert.equal(job.actor, m.TAROS);
  assert.match(job.result, /Journal "DA_Mephala" 10\s+Choice "I would like to help\." 1/i);
  const help = infoOf(db, 'sensitive matters', m.INFO.help!);
  assert.ok(help);
  assert.equal(help.actor, m.TAROS);
  assert.match(help.result, /Player->AddItem "ingred_treated_bittergreen_uniq" 5\s+Journal "DA_Mephala" 40/i);
  assert.ok(help.conds.some((c) => c.fn === '50' && c.value === 1), 'it answers choice 1');
  assert.deepEqual(placesOf(db, m.TAROS).map((p) => p.cell), [m.HALL.toLowerCase()]);
  const pot = scriptOn(db, m.CAULDRON);
  assert.equal(pot.name, 'poisonfoodscript');
  assert.match(code(pot.text), /GetItemCount "ingred_treated_bittergreen_uniq" >= 5 \)\s+if \( GetJournalIndex "DA_Mephala" == 40 \)\s+MessageBox/i, 'the box at 40 with five petals');
  assert.match(code(pot.text), /if \( button == 0 \)\s+Player->RemoveItem "ingred_treated_bittergreen_uniq" 5\s+Journal "DA_Mephala" 50/i, 'button 0: 50');
  assert.deepEqual(placesOf(db, m.CAULDRON).map((p) => p.cell), [m.HOUSE.toLowerCase()]);
  const altar = scriptOn(db, m.ALTAR);
  assert.equal(altar.name, 'daedramephala');
  assert.match(code(altar.text), /GetJournalIndex "DA_Mephala" == 50 \)[\s\S]*?Journal "DA_Mephala" 60\s+Player->AddItem "ring_khajiit_unique" 1[\s\S]*?"balyn omavel"->Disable\s+"balyn omavel-DEAD"->Enable/i, 'the Ring, 60, Balyn killed');
  assert.deepEqual(placesOf(db, m.ALTAR).map((p) => p.cell), [m.HALL.toLowerCase()]);
  const balyn = placesOf(db, m.BALYN);
  assert.deepEqual(balyn.map((p) => p.cell), [m.STREET]);
  assert.ok(dist(balyn[0]!.pos!, m.AT.street!) < 400, 'the street arrival is near Balyn');
  assert.match(code(scriptOn(db, m.BALYN).text), /player->GetDistance "hlaalu_loaddoor_ 02_balyn" <=256 \)[\s\S]*?ForceGreeting\s+Journal DA_Mephala 55/i, 'his catch is at his door');
  const door = doors.find((d) => d.id === 'hlaalu_loaddoor_ 02_balyn');
  assert.ok(door && dist(door.pos, m.BALYN_DOOR) < 2, 'BALYN_DOOR is his door');
  assert.ok(dist(door!.pos, m.AT.street!) > 400, 'the street arrival is clear of his catch');
  assert.ok(arrivalsInto(doors, m.HALL).some((p) => dist(p, m.AT.hall!) < 2), "the hall arrival is a load door's");
  assert.ok(arrivalsInto(doors, m.HOUSE).some((p) => dist(p, m.AT.house!) < 2), "the house arrival is a load door's");
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.equal(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `anchor ${rec} is placed once in "${cell}"`);
  const p = plan('da_mephala');
  assert.ok(p, 'the planner plans da_mephala');
  assert.equal(p.steps.find((x) => x.stage === 10)?.expectInfo, m.INFO.job);
  assert.deepEqual(presetsOf(p), ['misc']);
});
