// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2379 (findings 2548, 2069) without a browser: the two it is about stand in Seyda Neen once, and a script of his own takes Vodunius away at the stage of the seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, ROOT, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, saysAndWrites } from './partsplan';

type P = { x: number; y: number; z: number };
type Rec = { type: string; subs: [string, Buffer][] };
interface Scen { CAVE: string; WITCH: string; WOLF: string; SAID: number; TO: P; AWAY: number; AT_HOME: number; placeOf(records: Iterable<Rec>, id: string): P | null }
const file = scenarioFile('s2379'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');

test('s2379: its parts', { skip: gone }, async () => { await checkParts('s2379'); });

test('s2379: the raven\'s word comes when the witch is no speaker any more', { skip: gone }, async () => {
  const { GOODBYE_MS } = await scenarioExports(file!) as unknown as { GOODBYE_MS: number }, src = readFileSync(join(ROOT, 'server/src/core/quests.ts'), 'utf8');
  const lock = Number(/RECENT_LOCK_MS = ([\d_]+)/.exec(src)?.[1]?.replaceAll('_', ''));
  assert.ok(GOODBYE_MS >= lock + 2_000, `${GOODBYE_MS} ms after the goodbye, and she counts for ${lock} ms`);
});

test('s2379: Vodunius and Fargoth on the retail files', { skip }, async () => {
  const { TO, AWAY, AT_HOME, placeOf } = await scenarioExports(file!) as unknown as Scen, { db } = await retail();
  for (const who of ['vodunius nuccius', 'fargoth']) assert.equal(placesOf(db, who).length, 1, who);
  const pos = placesOf(db, 'fargoth')[0]!.pos!, { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as {
    readRecords(f: string): Iterable<Rec>; sub(r: Rec, n: string): Buffer | undefined; zstr(b?: Buffer): string };
  assert.ok(dist(pos, TO) > AWAY + 300, 'the walk is longer than what the part waits for');
  const esm = join(MW!, 'Morrowind.esm'), read = placeOf(readRecords(esm), 'fargoth');
  assert.ok(read && dist(pos, read) < 1, `the place the scenario reads: ${JSON.stringify(read)}, not ${pos}`);
  for (const r of readRecords(esm)) {
    if (r.type === 'NPC_' && zstr(sub(r, 'NAME')).toLowerCase() === 'fargoth') assert.ok((sub(r, 'AI_W')?.readInt16LE(0) ?? 0) < AT_HOME, 'he strolls no further than what counts as his place');
  }
  assert.ok(AWAY > 2 * AT_HOME, "A's and B's cannot be mixed up");
  srcMatch(scriptOn(db, 'vodunius nuccius').text, /ms_nuccius[\s\S]*disable/i);
});

test('s2379: the witch of the cave writes her stage in her first line, and only a stage brings her there', { skip: skip || (existsSync(join(MW!, 'Bloodmoon.esm')) ? false : 'no Bloodmoon') }, async () => {
  const m = await scenarioExports(file!) as unknown as Scen, { db } = await retail();
  assert.deepEqual(placesOf(db, m.WITCH).map((p) => p.cell), [m.CAVE.toLowerCase()]);
  saysAndWrites(db, '1958829156534316737', m.WITCH, m.WOLF, m.SAID);
  srcMatch(scriptOn(db, m.WITCH).text, /disable[\s\S]*enable|enable[\s\S]*disable/i);
});
