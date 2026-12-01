// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1261 plays Mehrunes Dagon's shrine quest (DA_Mehrunes) for two players. It rests on
// DaedraMehrunes' box (button 0 writes 20), its every-frame distance check (the dagger within 800
// units writes 30) and its reward (the Razor for the dagger), and on the dagger's one copy in the
// Alas tomb's remains. This pins, without a browser: the scenario's shape and its JOURNEY.md row,
// and on the retail masters (skipped without them) the statue's cell, position and script, the
// remains and what they hold, the statue's foot within the check's 800, the arrivals and anchors,
// and that the quest matrix plans DA_Mehrunes in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivalsInto, code, dist, holdersOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1261');
const skip = skipWithout(FILE);
type Pt = { x: number; y: number; z: number };

test('s1261: one scenario of that id, both characters by the box, the remains and the Razor, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /QUEST = 'da_mehrunes'/);
  assert.match(s, /atStatue\(ctx, c, STATUE, QUEST, 20, \{ button: 0,/, 'the charge is the box\'s button 0');
  assert.match(s, /atStatue\(ctx, c, STATUE, QUEST, 40,/, 'the Razor');
  assert.match(s, /await playQuest\(ctx, f, a, b, 0\);[\s\S]*await playQuest\(ctx, f, b, null, 150\);/, 'A with B along, then B');
  assert.match(s, /c\.cmd\(`loot:\$\{REMAINS\}:\$\{DAGGER\}`\)/, 'the dagger by the window\'s take');
  assert.match(s, /closeOut\(ctx, f, a, b, 'dmd', boot, \{ quest: QUEST, stage: 40, artifact: RAZOR, gone: DAGGER \}\)/);
  assert.match(journeyText(), journeyRow('s1261'), 'JOURNEY.md has the s1261 row');
});

test('s1261 on the retail masters: the statue, the remains, the foot, the anchors and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, items, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { STATUE: string; STATUE_AT: Pt; REMAINS: string; DAGGER: string; RAZOR: string; SHRINE: string; TOMB: string; AT: Record<string, Pt>; FOOT: Pt; ANCHOR: Record<string, string> };
  const st = placesOf(db, m.STATUE);
  assert.deepEqual(st.map((p) => p.cell), [m.SHRINE.toLowerCase()], 'one statue, in the shrine');
  assert.ok(dist(st[0]!.pos!, m.STATUE_AT) < 2, `STATUE_AT is the statue's (${JSON.stringify(st[0]!.pos)})`);
  const s = scriptOn(db, m.STATUE);
  assert.equal(s.name, 'daedramehrunes');
  const t = code(s.text);
  assert.match(t, /Journal "DA_Mehrunes" 10\s+MessageBox "[^"]+" "I wish to prove my worth\." "[^"]+"/i, '10 and the box: button 0 is the charge');
  assert.match(t, /if \( button == 0 \)\s+if \( Player->SayDone == 1 \)\s+Player->Say [^\n]+\s+Journal "DA_Mehrunes" 20/i, 'button 0 writes 20');
  assert.match(t, /GetJournalIndex "DA_Mehrunes" == 20 \)\s+if \( Player->GetItemCount "Rusty_Dagger_UNIQUE" > 0 \)\s+if \( GetDistance Player < 800 \)\s+Journal "DA_Mehrunes" 30/i, 'the distance check: 30 with no Activate');
  assert.match(t, /player->AddItem "mehrunes'_razor_unique" 1\s+player->RemoveItem "Rusty_Dagger_Unique" 1[\s\S]*?Journal "DA_Mehrunes" 40/i, 'the Razor for the dagger: 40');
  assert.equal(m.RAZOR, "mehrunes'_razor_unique");
  assert.deepEqual(holdersOf(items, m.DAGGER), [m.REMAINS], 'the dagger is in the remains and nowhere else');
  assert.deepEqual(placesOf(db, m.REMAINS).map((p) => p.cell), [m.TOMB.toLowerCase()], 'the remains lie in the Alas tomb, once');
  assert.ok(dist(st[0]!.pos!, m.FOOT) < 700, `the statue's foot is inside the check's 800 (${Math.round(dist(st[0]!.pos!, m.FOOT))})`);
  const mindeli = placesOf(db, 'mindeli saren')[0]!;
  assert.equal(mindeli.cell, m.SHRINE.toLowerCase());
  assert.ok(Math.abs(mindeli.pos![2]! - m.FOOT.z) < 80, `the foot's height is the floor Mindeli Saren stands on (${mindeli.pos![2]})`);
  assert.ok(arrivalsInto(doors, m.SHRINE).some((p) => dist(p, m.AT.shrine!) < 2), 'the shrine arrival is its load door\'s');
  assert.ok(arrivalsInto(doors, m.TOMB).some((p) => dist(p, m.AT.tomb!) < 2), 'the tomb arrival is its load door\'s');
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.equal(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `anchor ${rec} is placed once in "${cell}"`);
  const p = plan('da_mehrunes');
  assert.ok(p, 'the planner plans da_mehrunes');
  assert.deepEqual(p.steps.map((x) => [x.stage, x.script]), [[10, 'daedramehrunes'], [20, 'daedramehrunes'], [30, 'daedramehrunes'], [40, 'daedramehrunes']]);
  assert.deepEqual(presetsOf(p), ['misc']);
});
