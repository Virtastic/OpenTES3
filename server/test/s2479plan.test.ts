// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2479 (findings 2804 to 2806, 2501) without a browser: its judge, and the doors, the distance and the robe it rests on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, arrivalsInto, dist, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type P = { x: number; y: number; z: number };
type Sent = { ms: number; via: string; cellKey: string };
interface Scen { GATE: string; wolfAtClose(name: string, forms: unknown[], closes: unknown[], since: number): boolean | undefined; judgeUp(s: { sent: Sent[]; cell: string }, want: { via: string; cell: string }): string | null; serverRules: string; HILL: P; GUARD: string; PLAZA: string; ROBE: string; HOUSE: { cell: string; who: string; outside: P }; BAZAAR: { cell: string; at: P } }
const file = scenarioFile('s2479'), gone = skipWithout(file), skip = retailSkip(file) || (existsSync(join(MW!, 'Bloodmoon.esm')) && existsSync(join(MW!, 'Tribunal.esm')) ? false : 'no Tribunal.esm or Bloodmoon.esm');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2479: its parts and its judge', { skip: gone }, async () => {
  await checkParts('s2479');
  const { judgeUp, serverRules, wolfAtClose } = await load(), want = { via: 'settlement:balmora:sun', cell: "Balmora, Caius Cosades' House" }, one = { ms: 0, via: want.via, cellKey: want.cell.toLowerCase() };
  srcMatch(serverRules, /respawnCellKey = ""/);
  assert.equal(judgeUp({ sent: [one], cell: want.cell }, want), null);
  assert.equal(judgeUp({ sent: [one, { ...one, ms: 5_000, via: 'again' }], cell: want.cell }, want), null, 'a later one for a body that lies on');
  assert.match(judgeUp({ sent: [one, { ...one, ms: 300 }], cell: want.cell }, want)!, /answered twice/);
  assert.match(judgeUp({ sent: [one, { ...one, ms: 300, via: 'again' }], cell: want.cell }, want)!, /answered twice/);
  assert.match(judgeUp({ sent: [{ ...one, via: 'settlement:balmora', cellKey: '-2,-2' }], cell: '-2,-2' }, want)!, /up by "settlement:balmora"/);
  assert.match(judgeUp({ sent: [one], cell: '-2,-2' }, want)!, /the page has them/);
  assert.match(judgeUp({ sent: [], cell: '-2,-2' }, want)!, /no respawn/);
  const at = (s: number) => new Date(1_000_000 + s * 1000).toISOString(), forms = [{ from: 'a', isWerewolf: true, ts: at(1) }, { from: 'b', isWerewolf: false, ts: at(2) }], ends = [{ player: 'a', ts: at(0) }, { player: 'a', ts: at(10) }];
  assert.equal(wolfAtClose('a', forms, ends, 1_005_000), true);
  assert.equal(wolfAtClose('a', [...forms, { from: 'a', isWerewolf: false, ts: at(12) }], ends, 1_005_000), true, 'by day again only after the page had gone');
  assert.equal(wolfAtClose('a', [...forms, { from: 'a', isWerewolf: false, ts: at(9) }], ends, 1_005_000), false);
  assert.equal(wolfAtClose('a', forms, ends.slice(0, 1), 1_005_000), undefined);
});

test('s2479: the hill is far from the door, the doors lead where it says, and the robe is in Bloodmoon', { skip }, async () => {
  const { db, doors } = await retail(), { HILL, HOUSE, GUARD, BAZAAR, PLAZA, ROBE, GATE } = await load();
  assert.ok(Math.hypot(HILL.x - HOUSE.outside.x, HILL.y - HOUSE.outside.y) > 3_500, 'under 3,000 units they stand up behind the door for that alone');
  assert.equal(Math.floor(HILL.x / 8192), Math.floor(HOUSE.outside.x / 8192), 'the same cell as the door');
  assert.ok(arrivalsInto(doors, HOUSE.cell).length > 0 && placesOf(db, HOUSE.who).some((p) => p.cell === HOUSE.cell.toLowerCase()));
  assert.ok(placesOf(db, GUARD).some((p) => /^-[23],-2$/.test(p.cell)), 'somebody to run the line on, in the cells around');
  assert.ok(arrivalsInto(doors, BAZAAR.cell).some((p) => dist(p, BAZAAR.at) < 60), 'the gate of the Bazaar');
  assert.ok(doors.some((d) => d.id === GATE.toLowerCase() && d.cell === PLAZA.toLowerCase()), 'the gate the death line runs on stands in the plaza');
  assert.ok(doors.some((d) => d.cell === BAZAAR.cell.toLowerCase() && d.dest === PLAZA.toLowerCase()));
  assert.ok(readFileSync(join(MW!, 'Bloodmoon.esm')).toString('latin1').toLowerCase().includes(`${ROBE}\0`), ROBE);
});
