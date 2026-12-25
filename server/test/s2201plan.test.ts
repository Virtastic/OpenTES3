// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2201 judges finding 1554: a count that comes and stays passes, one short, one too many and one lost again fail; one step of two is told from two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, factsOf } from './esmfacts';

const NAME = 's2201-a-troll-counted-once.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };

test('s2201: the judge', opts, async () => {
  const p = await import(FILE);
  p.comesAndStays([0, 0, 1, 1], 1);
  assert.throws(() => p.comesAndStays([0, 0, 0], 1), /never read 1: 0/);
  assert.throws(() => p.comesAndStays([0, 1, 1, 2], 1), /came to 1 and then read 2/);
  assert.throws(() => p.comesAndStays([3, 0, 3], 3), /then read 0/);
  assert.equal(p.stepOf(1, [1, 1, 3, 3]), 'one');
  assert.equal(p.stepOf(1, [1, 2, 3]), 'two');
  assert.equal(p.stepOf(1, [1, 2]), '1 -> 2');
  for (const now of [0, 469, 470, 500, 501, 999, 1_766_600_000_123.4]) {
    const at = (now + p.msToBlow(now)) % 1000;
    assert.ok(p.msToBlow(now) >= 0 && p.msToBlow(now) < 1000 && Math.abs(at - 500) < 0.01, `${now}: the blow falls at ${at}`);
  }
  const shared = join(SCEN_DIR, '../../openmw/files/data/scripts/mp/shared.lua');
  if (existsSync(shared)) assert.match(readFileSync(shared, 'utf8'), new RegExp(`diffs = \\{ 1, ${p.LOOK_AT} \\}`), 'the page looks once a second, then');
  const log = '[mp] mpTestHit: BM_icetroll_fg_uni id=0x1 content=x\n[mp] mpTestHit: bm_icetroll_fg_uni id=0x1 c\n[mp] mpTestHit: rat id=0x3 c\n[mp] mpTestHit: bm_icetroll_fg_uni id=0x2 c';
  assert.deepEqual(p.struckIn(log, 'bm_icetroll_fg_uni'), ['0x1', '0x2']);
  const pairs = p.PAIRS.flat() as number[];
  assert.equal(new Set(pairs).size, pairs.length, 'no troll twice');
  assert.equal(new Set(p.ALONE).size, 4, 'four tries, each with its own troll');
  assert.ok(p.PAIRS.filter((x: number[]) => !x.some((i) => p.ALONE.slice(0, 2).includes(i))).length === 3, 'one race lost costs no pair');
  assert.ok(p.PAIRS.filter((x: number[]) => !x.some((i) => p.ALONE.includes(i))).length >= 2, 'and four leave two');
  assert.ok(p.STAY_MS >= 20_000 + 8_000 + 10_000, 'the wait outlasts the 20 s before anything owed is played, and the 8 s of a death');
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2201-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2201 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2201: the troll\'s script counts and writes no stage of the quest at 70', { skip: opts.skip || !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const p = await import(FILE), f = await factsOf(join(MW!, 'Bloodmoon.esm'));
  const text = [...f.scripts].find(([k]) => k.toLowerCase() === 'karstaagtrollscript')?.[1] ?? '';
  const death = text.slice(text.toLowerCase().indexOf('if ( ondeath == 1 )')).toLowerCase();
  assert.ok(death.includes(`set ${p.COUNT} to ( ${p.COUNT} + 1 )`), 'it counts');
  assert.ok(!death.includes('journal'), 'and writes no stage');
});
