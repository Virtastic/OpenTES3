// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2538 (finding 1146): s1935 tells a walk through a summon from one that stops at it or slides round it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const NAME = 's1935-friends-summon-in-the-tunnel.mjs';
const skip = existsSync(join(DIR, NAME)) ? false : 'wasm-build/ is not in this build context';
const load = async <T>() => await import(pathToFileURL(join(DIR, NAME)).href) as T;

test('s1935: through the summon, stopped by it, and round it', { skip }, async () => {
  type P = { x: number; y: number };
  const { through, THROUGH_U, BEYOND_U } = await load<{ through: (s: { me: P | null; it: P | null }[], from: P) => { near: number; beyond: number }; THROUGH_U: number; BEYOND_U: number }>();
  const it = { x: 0, y: 0 }, from = { x: -160, y: 0 };
  const ok = (w: [number, number][]) => { const r = through(w.map(([x, y]) => ({ me: { x, y }, it })), from); return r.near < THROUGH_U && r.beyond > BEYOND_U; };
  assert.equal(ok([[-160, 0], [-60, 2], [-5, 3], [90, 4]]), true, 'through');
  assert.equal(ok([[-160, 0], [-52, 0], [-51, 1]]), false, 'stopped');
  assert.equal(ok([[-160, 0], [-40, 40], [0, 52], [90, 50]]), false, 'round');
  assert.equal(through([{ me: null, it }], from).near, Infinity);
});

test('s1935: one file, a JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1935-/.test(f)), [NAME]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /\| s1935 \|/);
});
