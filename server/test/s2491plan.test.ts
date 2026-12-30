// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2491 (OT3-3824, finding 2905) without a browser: its judge, the line it reads is the one puppet.lua writes, and its people are where it looks for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type Wound = { dying: boolean; ours: boolean; point: boolean; ring: boolean };
interface Scen { WHO: Record<string, string>; CAVE: string; woundsOf(lines: string[], who: string): Wound[]; judge(w: Wound[], died: boolean, atOnce?: boolean): string | null }
const file = scenarioFile('s2491'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2491: the judge, and the line it reads', { skip: gone }, async () => {
  await checkParts('s2491');
  const { woundsOf, judge, WHO } = await load(), who = WHO['290501']!;
  const f = /'(\[mp\] wound on [^']*)'/.exec(readFileSync(join(ROOT, 'openmw/files/data/scripts/mp/puppet.lua'), 'utf8'))![1]!;
  const line = (dying: boolean, point = true, ring = 1, id = who): string => {
    const v = [`"${id}" 0x1`, String(dying), 'true', String(point), String(ring)];
    return `[log] ${f.replace(/%s/g, () => v.shift()!)}`;
  };
  const say = (...l: string[]): string | null => judge(woundsOf(l, who), true);
  assert.deepEqual(woundsOf([line(true, false, 0), line(true, true, 1, 'somebody else')], who), [{ dying: true, ours: true, point: false, ring: false }]);
  assert.equal(say(line(false), line(false), line(true)), null);
  assert.match(say(line(false), line(false))!, /played 0 times/, 'without the mend');
  assert.match(say(line(false), line(true), line(true))!, /played 2 times/);
  assert.match(say(line(false, false), line(true))!, /no place for the blood/);
  assert.match(say(line(false), line(true, true, 0))!, /not heard/);
  assert.equal(say(line(false, true, 0), line(true, true, 0)), null, 'a page without sound: said by the scenario, not judged');
  assert.throws(() => say(line(true)), /no wound before/);
  assert.equal(judge(woundsOf([line(true)], who), true, true), null, 'one blow may kill a commoner');
  assert.throws(() => judge([], false), /did not die/);
});

test('s2491: the bandits live in the cave and the peaceful one in Seyda Neen', { skip }, async () => {
  const { db } = await retail(), { WHO, CAVE } = await load();
  for (const n of ['290501', '290502']) assert.deepEqual(placesOf(db, WHO[n]!).map((p) => p.cell), [CAVE.toLowerCase()]);
  assert.equal(placesOf(db, WHO['290503']!).length, 1);
});
