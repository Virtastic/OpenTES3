// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2409 (OT3-3551) without a browser: when the scene was the one meant, that he sleeps where A comes in, that the way to the door is two snaps, and what class the door's script is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, arrivalsInto, code, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

type Spot = { x: number; y: number; z: number };
interface Scen { ORDER: number[]; ENTRY: Spot; HALFWAY: Spot; BLOW: number; serverRules: string; notTheScene(s: { forks: { attacker: unknown }[]; a: unknown; world: number; own: number }): string | null }
interface Old { AT: { bossDoor: Spot }; DOME: string; BEYOND: string; BOSS: string; BOSS_DOOR: string; BOSS_SCRIPT: string }
const file = scenarioFile('s2409'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;
const old = async () => await scenarioExports(scenarioFile('s2031')!) as unknown as Old;

test('s2409: the part, script classes on', { skip: gone }, async () => {
  await checkParts('s2409');
  srcMatch((await load()).serverRules, /scriptClasses = true/);
});

test('s2409: the scene meant', { skip: gone }, async () => {
  const { notTheScene: no } = await load(), at = { forks: [{ attacker: 4 }], a: '4', world: 0, own: 1 };
  assert.equal(no(at), null);
  for (const miss of [{ forks: [] }, { forks: [{ attacker: 5 }] }, { world: 1 }, { own: 0 }]) assert.ok(no({ ...at, ...miss }), JSON.stringify(miss));
});

test('s2409: retail: he sleeps where the Hall sets one down, and the door is two snaps away', { skip: gone || (MW && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm') }, async () => {
  const { ENTRY, HALFWAY } = await load(), m = await old(), { db, doors } = await retail();
  const flat = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);
  assert.ok(arrivalsInto(doors, m.DOME).some((a) => dist(a, ENTRY) < 5));
  assert.ok(dist(placesOf(db, m.BOSS)[0]!.pos!, ENTRY) > 1520);
  srcMatch(code(scriptOn(db, m.BOSS).text), /getdistance, player < 1500/i);
  assert.ok(flat(ENTRY, HALFWAY) < 1024 && flat(HALFWAY, m.AT.bossDoor) < 1024);
  const { deadCountGate } = await import('../tools/scan-quests.mjs' as string) as { deadCountGate?: (t: string) => string[] | null };
  if (deadCountGate) assert.deepEqual(deadCountGate(scriptOn(db, m.BOSS_DOOR).text), [m.BOSS], 'the mend is in this tree, and finds the door');
});
