// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2523 (finding 1145): s1936's reading of when she stood up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const NAME = 's1936-party-in-a-cave-strangers-cleared.mjs';
const skip = existsSync(join(DIR, NAME)) ? false : 'wasm-build/ is not in this build context';
const load = async <T>() => await import(pathToFileURL(join(DIR, NAME)).href) as T;

test('s1936: when she stood up', { skip }, async () => {
  const { roseAt } = await load<{ roseAt: (s: (string | null)[]) => number }>();
  assert.equal(roseAt(['dead', null, 'dead']), -1, 'off the screen for a moment is not up');
  assert.equal(roseAt(['dead', 'up']), 1);
});

test('s1936: one file, a JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1936-/.test(f)), [NAME]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /\| s1936 \|/);
});
