// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1260 plays Molag Bal's shrine quest (DA_MolagBal) for two players. Its statue, its
// actor, its key and its artifact are record ids read from Morrowind.esm, and its findings rest on
// what DaedraMolagBal and mentanaScript do. This pins, without a browser: the scenario's shape (a
// unique id, the JOURNEY.md row, both characters through the whole quest), and on the retail
// masters (skipped without them) the statue's cell and script (the stages, the key, the Enable,
// the Mace), Menta Na's cell and OnDeath, the move's anchors and arrival spots, and that the quest
// matrix plans DA_MolagBal in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivalsInto, code, dist, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s1260');
const skip = skipWithout(FILE);

test('s1260: one scenario of that id, both characters through the whole quest, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  assert.match(s, /export const managedPeer = true/, 'Menta Na is the sim peer\'s');
  assert.match(s, /QUEST = 'da_molagbal'/);
  for (const c of ['a', 'b']) {
    assert.match(s, new RegExp(`atStatue\\(ctx, ${c}, STATUE, QUEST, 10,`), `${c}: the charge`);
    assert.match(s, new RegExp(`atStatue\\(ctx, ${c}, STATUE, QUEST, 30,`), `${c}: the reward`);
    assert.match(s, new RegExp(`slay\\(ctx, ${c}, MENTA\\)`), `${c} kills its own Menta Na`);
  }
  assert.match(s, /f\.add\(`B \(no \$\{QUEST\}\) sees Menta Na standing/, 'the Enable must not leak to B');
  assert.match(s, /closeOut\(ctx, f, a, b, 'dmb', boot, \{ quest: QUEST, stage: 30, artifact: MACE \}\)/);
  assert.match(journeyText(), journeyRow('s1260'), 'JOURNEY.md has the s1260 row');
});

test('s1260 on the retail masters: the statue, Menta Na, the anchors and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, doors, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { STATUE: string; MENTA: string; KEY: string; MACE: string; SHRINE: string; CAVE: string; ANCHOR: Record<string, string>; AT: Record<string, { x: number; y: number; z: number }> };
  assert.deepEqual(placesOf(db, m.STATUE).map((p) => p.cell), [m.SHRINE.toLowerCase()], 'one statue, in the shrine');
  const statue = scriptOn(db, m.STATUE);
  assert.equal(statue.name, 'daedramolagbal');
  const st = code(statue.text);
  assert.match(st, /Journal "DA_MolagBal", 10\s+Player->AddItem "key_menta_na" 1[\s\S]*?"daedroth_menta_unique"->Enable/i, 'the charge: 10, the key, the Enable');
  assert.match(st, /GetJournalIndex "DA_MolagBal" == 20 \)[\s\S]*?player->AddItem "mace of molag bal_unique" 1[\s\S]*?Journal "DA_MolagBal" 30/i, 'the reward at 20');
  assert.match(st, /if \( OnActivate == 1 \)\s+set talk to 1/i, 'woken by an Activate');
  assert.equal(m.KEY, 'key_menta_na');
  assert.equal(m.MACE, 'mace of molag bal_unique');
  const menta = placesOf(db, m.MENTA);
  assert.deepEqual(menta.map((p) => p.cell), [m.CAVE.toLowerCase()], 'Menta Na is placed once, in Kora-Dur');
  const ms = scriptOn(db, m.MENTA);
  assert.equal(ms.name, 'mentanascript');
  assert.match(code(ms.text), /GetJournalIndex "DA_MolagBal" < 10 \)\s+return[\s\S]*OnDeath == 1 \)\s+Journal "DA_MolagBal", 20/i, 'his death writes 20 once the charge is taken');
  assert.ok(dist(menta[0]!.pos!, m.AT.cave!) < 250, `the cave arrival is beside Menta Na (${JSON.stringify(menta[0]!.pos)})`);
  assert.ok(arrivalsInto(doors, m.SHRINE).some((p) => dist(p, m.AT.shrine!) < 2), `the shrine arrival is its load door's (${JSON.stringify(arrivalsInto(doors, m.SHRINE))})`);
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.deepEqual(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `anchor ${rec} is placed once in "${cell}"`);
  const p = plan('da_molagbal');
  assert.ok(p, 'the planner plans da_molagbal');
  assert.deepEqual(p.steps.map((s) => [s.stage, s.script]), [[10, 'daedramolagbal'], [20, 'mentanascript'], [30, 'daedramolagbal']]);
  assert.deepEqual(presetsOf(p), ['misc'], 'the matrix plays it in the misc slice (fullgame)');
});
