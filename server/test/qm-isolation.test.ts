// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-864: s710's pair-mode isolation check (wasm-build/mp-scenarios/_isolation.mjs). The 349d6da7
// pair run failed with 24 "A's step talk N moved B's journal null -> V": each compared B's journal
// after A's step with the stage B's own steps of THAT plan had reached (null at a plan's first
// step), so a stage B carried in from earlier plans read as a leak. fg_vas 100 came from B's own
// journal seam in fg_beneranbounty; b8_backdoor3 1 from B's own greeting of divayth fyr in
// a2_3_corpruskiller; fg_rathunt 100 showed up on a step where A never opened a dialogue.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const LIB = join(DIR, '_isolation.mjs');
// Skips only when the scenarios are absent (the peer image's server-only context), not when the
// helper is: on the parent of OT3-864 these fail.
const skip = existsSync(join(DIR, 's710-quest-matrix.mjs')) ? false : 'wasm-build/ is not in this build context';

type Snap = { journal: number | null; gold: number | null };
interface Lib {
  snap: (journal: number | null | undefined, gold: number | null | undefined) => Snap;
  stepLeaks: (planId: string, step: { act: string; stage?: number }, mover: string, watched: string, before: Snap, after: Snap) => string[];
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const TALK10 = { act: 'talk', stage: 10 };

test('OT3-864: a stage B carried in from earlier plans is not a leak of A\'s step', { skip }, async () => {
  const { snap, stepLeaks } = await load();
  // fg_vas: B reached 100 through fg_beneranbounty's journal seam, before fg_vas began; A's
  // step (talk 10, "vas" answered by another INFO) changed nothing on B.
  assert.deepEqual(stepLeaks('fg_vas', TALK10, 'A', 'B', snap(100, 250), snap(100, 250)), []);
  // fg_rathunt: A never got a dialogue window; B's journal was 100 before and after.
  assert.deepEqual(stepLeaks('fg_rathunt', TALK10, 'A', 'B', snap(100, 0), snap(100, 0)), []);
});

test('OT3-864: a journal or purse that moves across the step is still a leak, in both directions', { skip }, async () => {
  const { snap, stepLeaks } = await load();
  assert.deepEqual(stepLeaks('fg_vas', TALK10, 'A', 'B', snap(undefined, 250), snap(10, 250)),
    ['fg_vas: A\'s step talk 10 moved B\'s journal null -> 10']);
  assert.deepEqual(stepLeaks('fg_vas', TALK10, 'A', 'B', snap(100, 250), snap(100, 350)),
    ['fg_vas: A\'s step talk 10 moved B\'s gold 250 -> 350']);
  assert.deepEqual(stepLeaks('a2_6_incarnate', { act: 'talk', stage: 1 }, 'B', 'A', snap(50, 0), snap(1, 0)),
    ['a2_6_incarnate: B\'s step talk 1 moved A\'s journal 50 -> 1']);
  assert.deepEqual(stepLeaks('b4_x', { act: 'hook' }, 'A', 'B', snap(null, null), snap(5, null)),
    ['b4_x: A\'s step hook moved B\'s journal null -> 5']);
});

test('OT3-864: s710 checks the pair through the delta helper, not against B\'s own row stage', { skip }, async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  srcMatch(src, /from '\.\/_isolation\.mjs'/);
  assert.equal((src.match(/stepLeaks\(/g) ?? []).length, 2, 'A->B and B->A');
  srcNoMatch(src, /!== rowB\.stage/, 'the 349d6da7 check: B\'s journal against B\'s row stage');
});
