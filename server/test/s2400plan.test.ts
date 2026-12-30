// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2400 (OT3-2697, finding 1449) without a browser: how it tells an Ordinator who goes for Saprius from one who goes for the player or stands there, and on the retail
// masters that the greeting, the two Ordinators and their script are what the scenario waits for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { arrivalsInto, code, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2400');
type Spot = [number, number];
type Look = [Spot, Spot, Spot]; // the Ordinator, Saprius, the player
interface S2400 { CELL: string; SAPRIUS: string; SCRIPT: string; TWO: string[]; GREETING: string; FAR: { x: number; y: number }; didHe: (rows: Look[]) => { did: string; why: string } }

test('s2400: goes, stands, or no verdict', { skip: skipWithout(file) }, async () => {
  const { didHe } = await import(file!) as S2400;
  const looks = (at: (i: number) => Spot, player: Spot = [0, 1000]): Look[] => Array.from({ length: 80 }, (_, i): Look => [at(i), [0, 0], player]);
  assert.equal(didHe(looks((i) => [Math.max(80, 900 - i * 30), 0])).did, 'goes for Saprius', 'he walks up to him and stays');
  assert.equal(didHe(looks((i) => [0, Math.min(920, 300 + i * 30)])).did, 'goes for the player', 'he runs past him to the player at the door');
  assert.equal(didHe(looks((i) => [Math.max(80, 900 - i * 30), 0], [60, 60])).did, 'unclear', 'the player still stands beside Saprius: whom does he want?');
  assert.equal(didHe(looks(() => [900, 0])).did, 'stands');
  assert.equal(didHe(looks(() => [120, 0])).did, 'unclear', 'beside him from the start: nothing is shown');
  assert.equal(didHe(looks((i) => [900 + i * 5, 0])).did, 'unclear', 'he strolls off');
  assert.equal(didHe(looks(() => [900, 0]).slice(0, 5)).did, 'unclear', 'hardly seen');
  srcMatch(journeyText(), journeyRow('s2400'), 'JOURNEY.md has the s2400 row');
});

test('s2400 on the retail masters: the greeting, the two and their script', { skip: retailSkip(file) }, async () => {
  const { CELL, SAPRIUS, SCRIPT, TWO, GREETING, FAR } = await import(file!) as S2400, { db, doors } = await retail();
  assert.ok(arrivalsInto(doors, CELL).some((p) => Math.hypot(p[0]! - FAR.x, p[1]! - FAR.y) < 2), 'the far spot is where a door lets one in');
  const said = infoOf(db, 'greeting 1', GREETING);
  assert.equal(said?.actor?.toLowerCase(), SAPRIUS);
  srcMatch(said!.result, /journal\s+"?il_protectentius"?\s+40/i, 'the greeting writes 40');
  for (const id of TWO) {
    srcMatch(said!.result, new RegExp(`"${id}"\\s*->\\s*enable`, 'i'), `the greeting shows ${id}`);
    assert.deepEqual(placesOf(db, id).map((p) => p.cell.toLowerCase()), [CELL.toLowerCase()], `${id} stands in the storage room only`);
    const s = scriptOn(db, id);
    assert.equal(s.name.toLowerCase(), SCRIPT);
    srcMatch(code(s.text), /state == 0[\s\S]*disable[\s\S]*GetDisabled == 0[\s\S]*StartCombat "Saprius Entius"/i, 'hidden first, then set on him');
  }
});
