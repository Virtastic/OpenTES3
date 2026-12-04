// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065 pass 132: the s1550 DRAFT (docs/graphics-overhaul/drafts/, not a scenario yet) judges each
// frame against its own plate taken right after it, and its control box is the lower-left quarter, not
// the sky (the flaw s1546's proof run f694ab05 showed). Source checks only: the draft imports harness
// modules relative to wasm-build/mp-scenarios/, so it cannot be loaded from drafts/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(process.cwd(), '..', 'docs', 'graphics-overhaul', 'drafts', 's1550-ghost-edge-fade-stills.mjs');
const skip = existsSync(FILE) ? false : 'docs/ is not in this build context';

test('s1550 draft: control box below the horizon', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const fn = src.slice(src.indexOf('export function controlDrift'), src.indexOf('export function rebase'));
  srcMatch(fn, /for \(let y = H >> 1; y < H; y\+\+\)/, 'the lower half');
  srcMatch(fn, /xx < W >> 2/, 'the left quarter');
});

test('s1550 draft: ghost frames each have their own plate, rebased onto the solid pair', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const wp = src.slice(src.indexOf('const withPlate = async'), src.indexOf("const sol = await withPlate('solid')"));
  assert.ok(wp.indexOf('shot(ctx, b, name)') < wp.indexOf("'Disable'") && wp.indexOf("'Disable'") < wp.indexOf('-plate`)'), 'frame, then Disable, then its plate');
  for (const k of ['ghost', 'after']) srcMatch(src, new RegExp(`const ${k} = await withPlate\\('${k}'\\)`));
  srcMatch(src, /measure\(sol\.xp, sol\.x, rebase\(f\.x, f\.xp, sol\.xp\), mask\)/);
  srcNoMatch(src, /measure\(best\.plate/, 'no frame judged against the search loop plate');
});

test('s1550 draft: the low-tier plate comes right after the fade frame', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const fade = src.indexOf("shot(ctx, bl, 'edge-fade')"), plate = src.indexOf("shot(ctx, bl, 'edge-plate')");
  assert.ok(fade > 0 && plate > fade, 'edge-plate after edge-fade');
  assert.ok(!src.slice(fade, plate).includes('launchClient'), 'same boot, no gap');
});
