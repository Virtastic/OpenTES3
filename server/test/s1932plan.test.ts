// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2231 (finding 688): s1932's verdict tells a walk through a friend from one round them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const NAME = 's1932-party-friend-does-not-block-the-way.mjs';
const skip = existsSync(join(DIR, NAME)) ? false : 'wasm-build/ is not in this build context';

test('s1932: through the friend, round them, and stopped by them', { skip }, async () => {
  const { passed, THROUGH_U, BEYOND_U } = await import(pathToFileURL(join(DIR, NAME)).href) as {
    passed: (track: { x: number; y: number }[], at: { x: number; y: number }) => { near: number; beyond: number }; THROUGH_U: number; BEYOND_U: number };
  const at = { x: 0, y: 0 };
  const verdict = (track: [number, number][]) => { const r = passed(track.map(([x, y]) => ({ x, y })), at); return r.near < THROUGH_U && r.beyond > BEYOND_U; };
  assert.equal(verdict([[-160, 0], [-60, 3], [50, 5], [200, 6]]), true, 'through');
  assert.equal(verdict([[-160, 0], [-57, 5], [-20, 57], [40, 60], [200, 60]]), false, 'slid round');
  assert.equal(verdict([[-160, 0], [-57, 0], [-57, 1]]), false, 'stopped');
});

test('s1932: one file, a JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1932-/.test(f)), [NAME]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /\| s1932 \|/);
});
