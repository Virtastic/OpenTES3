// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2463 (finding 2761) without a browser: the crank, the wall and the doors are where the run looks for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2463'), gone = skipWithout(file);
type P = { x: number; y: number; z: number };
interface Scen { ROOM: string; LOWER: string; CRANK: string; LOWER_ANCHOR: string; IN_X: number; OUT_X: number; TURN_MS: number; AT: Record<'near' | 'far' | 'crank' | 'below' | 'lower', P>; [k: string]: unknown }

test('s2463: script classes on, and a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!) as unknown as Scen;
  assert.equal(m['managedPeer'], true);
  srcMatch(String(m['serverRules']), /scriptClasses\s*=\s*true/);
  srcMatch(journeyText(), journeyRow('s2463'), 'JOURNEY.md has the s2463 row');
});

test('s2463: the wall is between the floor the crank stands on and the only door of the Lower Levels', { skip: gone || (MW && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail data') }, async () => {
  const m = await scenarioExports(file!) as unknown as Scen, { db, doors } = await retail();
  const crank = placesOf(db, m.CRANK), wall = placesOf(db, 'in_dwrv_wall_nchuleftingth1');
  assert.deepEqual([...crank, ...wall].map((p) => p.cell), [m.ROOM.toLowerCase(), m.ROOM.toLowerCase()]);
  srcMatch(code(scriptOn(db, m.CRANK).text), /counter > 6[\s\S]*set doOnce to 2/i);
  assert.ok(m.TURN_MS > 6_000);
  assert.ok(dist(crank[0]!.pos!, m.AT.crank) < 160, 'within reach of the crank');
  const x = wall[0]!.pos![0]!;
  assert.ok(m.AT.near.x < m.OUT_X && m.OUT_X < x - 50 && m.IN_X > x + 50 && m.IN_X < m.AT.far.x, 'the wall is between the two');
  assert.deepEqual(placesOf(db, m.LOWER_ANCHOR).map((p) => p.cell), [m.LOWER.toLowerCase()]);
  const out = doors.filter((d) => d.cell === m.LOWER.toLowerCase());
  assert.deepEqual(out.map((d) => [d.dest, d.arrive.slice(0, 3)]), [[m.ROOM.toLowerCase(), [m.AT.below.x, m.AT.below.y, m.AT.below.z]]], 'the Lower Levels have this one door');
});
