// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2441 (finding 2663) against the retail master, without a browser: his script does nothing in a menu and asks for the death after
// that, the poison is the game's own and long enough for the pack to be open first, and the pack outlives the server's eight seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { WorldState } from '../src/core/worldstate';
import { MW, factsOf } from './esmfacts';
import { arrivalsInto, code, dist, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2441'), gone = skipWithout(file);
type P = { x: number; y: number; z: number };

test('s2441: on the managed peer, the pack stays open longer than a death was shown, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  assert.ok(Number(m['LEFT_OPEN_MS']) >= WorldState.DEATH_SHOW_MS + 5_000, 'without the mend the death is struck off by then');
  srcMatch(journeyText(), journeyRow('s2441'), 'JOURNEY.md has the s2441 row');
});

test('s2441: his script stands still in a menu, then his death writes 80 or 90, and he stands by the door', { skip: retailSkip(file) }, async () => {
  const { db, doors } = await retail();
  const poison = (await scenarioExports(file!) as unknown as { POISON: { id: string } }).POISON.id;
  assert.equal((await factsOf(join(MW!, 'Morrowind.esm'))).spells.get(poison)?.[0], 27, `${poison}: its first effect, the one the hook casts, is poison`);
  const m = await scenarioExports(file!) as unknown as { WRIT: { quest: string; npc: string; cell: string; at: P }; HOME: { cell: string; via: string }; DONE: number[] };
  const w = m.WRIT;
  assert.deepEqual(m.DONE, [80, 90]);
  srcMatch(code(scriptOn(db, w.npc).text), new RegExp(`MenuMode == 1 \\)\\s*return[\\s\\S]*OnDeath == 1 \\)\\s*if \\( GetJournalIndex "?${w.quest}"? > 0 \\)[\\s\\S]*Journal ${w.quest} 80[\\s\\S]*Journal ${w.quest} 90`, 'i'));
  const at = placesOf(db, w.npc);
  assert.deepEqual(at.map((p) => p.cell), [w.cell.toLowerCase()], `${w.npc} stands there and nowhere else`);
  assert.ok(dist(at[0]!.pos!, w.at) < 300);
  assert.ok(arrivalsInto(doors, w.cell).some((p) => dist(p, w.at) < 5), `${w.cell}: a door lands there`);
  assert.ok(placesOf(db, m.HOME.via).some((p) => p.cell === m.HOME.cell.toLowerCase()));
});
