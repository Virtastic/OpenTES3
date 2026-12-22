// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: s1934's reading of who holds the kill and who has a ring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const NAME = 's1934-boss-for-three-friends.mjs';
const skip = existsSync(join(DIR, NAME)) ? false : 'wasm-build/ is not in this build context';
const load = async <T>() => await import(pathToFileURL(join(DIR, NAME)).href) as T;

test('s1934: a fact in the right cell, and shares that are wrong', { skip }, async () => {
  type Row = { who: string; fact: string | null; rings: number };
  const { factOn, wrongShares } = await load<{ factOn: (f: unknown, cell: string, key: string) => string | null; wrongShares: (r: Row[], won: string[]) => string[] }>();
  const facts = { cells: [{ cellKey: 'other', facts: [{ refKey: 'c:1:0', fact: { t: 'dead' } }] }, { cellKey: 'dagoth ur, lower facility', facts: [{ refKey: 'c:2:0', fact: { t: 'dead' } }] }] };
  assert.equal(factOn(facts, 'Dagoth Ur, Lower Facility', 'c:2:0'), 'dead');
  assert.equal(factOn(facts, 'Dagoth Ur, Lower Facility', 'c:1:0'), null);
  const good: Row[] = [{ who: 'A', fact: 'dead', rings: 1 }, { who: 'B', fact: 'dead', rings: 1 }, { who: 'C', fact: null, rings: 0 }];
  assert.deepEqual(wrongShares(good, ['A', 'B']), []);
  assert.equal(wrongShares(good, ['A', 'B', 'C']).length, 2);
  assert.equal(wrongShares([{ who: 'A', fact: 'dead', rings: 2 }, { who: 'C', fact: 'dead', rings: 1 }], ['A']).length, 3);
});

test('s1934: one file, a JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1934-/.test(f)), [NAME]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /\| s1934 \|/);
});
