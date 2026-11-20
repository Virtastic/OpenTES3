// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-865: the quest matrix runner's pure parts (wasm-build/mp-scenarios/_qmrun.mjs). The 349d6da7
// solo run blocked 89 of 128 plans, most of them on what EARLIER plans did to its one character,
// or on a talk that ran in a `dead` seam's victim cell; and its QUEST_OUT was a host path the
// container could not write.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const LIB = join(DIR, '_qmrun.mjs');
const skip = existsSync(join(DIR, 's710-quest-matrix.mjs')) ? false : 'wasm-build/ is not in this build context';

type Seam = { k: string; [x: string]: unknown };
interface Lib {
  freshPerPlan: (env: Record<string, string | undefined>) => boolean;
  seamOrder: (seams: Seam[] | undefined) => Seam[];
  alreadyPast: (journal: unknown, stage: number | undefined) => boolean;
  matrixPath: (env: Record<string, string | undefined>, root: string, runId: string, mode: string, p: object) => string;
  fallbackPath: (root: string, out: string, p: object) => string;
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;

test('OT3-865: a fresh character per plan unless QUEST_FRESH turns it off', { skip }, async () => {
  const { freshPerPlan } = await load();
  assert.equal(freshPerPlan({}), true);
  assert.equal(freshPerPlan({ QUEST_FRESH: '1' }), true);
  for (const v of ['0', 'off', 'false', 'run', 'NO']) assert.equal(freshPerPlan({ QUEST_FRESH: v }), false, v);
});

test('OT3-865: a dead seam travels first, so the talk happens in the speaker\'s cell after the last trip', { skip }, async () => {
  const { seamOrder } = await load();
  // fg_killcronies 100: journal, then the kill in Vivec; the talk is with Persius in Ald-ruhn.
  const journal = { k: 'journal', quest: 'tg_bitterbribe', value: 100 };
  const kill = { k: 'dead', npc: 'lorbumol gro-aglakh', cell: 'vivec, guild of fighters', pos: [-147, -771, -501] };
  const disp = { k: 'disposition', npc: 'persius mercius', value: 60 };
  assert.deepEqual(seamOrder([journal, disp, kill]), [kill, journal, disp]);
  // A dead seam with no placed spot does not travel (killnpc: wherever the victim is).
  const nowhere = { k: 'dead', npc: 'x' };
  assert.deepEqual(seamOrder([journal, nowhere]), [journal, nowhere]);
  assert.deepEqual(seamOrder(undefined), []);
});

test('OT3-865: a stage an earlier line already passed is not a block', { skip }, async () => {
  const { alreadyPast } = await load();
  assert.equal(alreadyPast(10, 5), true); // b5_sarethihort: the stage-5 line also set 10
  assert.equal(alreadyPast(5, 5), false);
  assert.equal(alreadyPast(null, 5), false);
  assert.equal(alreadyPast(undefined, 5), false);
  assert.equal(alreadyPast(50, undefined), false); // a rank or readmission step has no stage
});

test('OT3-865: the matrix path, and the checkout fallback when the path cannot be written', { skip }, async () => {
  const { matrixPath, fallbackPath } = await load();
  const p = { join, isAbsolute, basename };
  assert.equal(matrixPath({ QUEST_OUT: '/home/u/logs/qm.json' }, '/repo', 'r1', 'solo', p), '/home/u/logs/qm.json');
  assert.equal(matrixPath({ QUEST_OUT: 'out/qm.json' }, '/repo', 'r1', 'solo', p), '/repo/out/qm.json');
  assert.equal(matrixPath({}, '/repo', 'r1', 'pair', p), '/repo/quest-matrix/r1-pair.json');
  assert.equal(matrixPath({ HARNESS_SCRIPT_CLASSES: '1' }, '/repo', 'r1', 'solo', p), '/repo/quest-matrix/r1-solo-classes.json');
  assert.equal(fallbackPath('/repo', '/home/u/logs/qm-solo-349d6da7.json', p), '/repo/quest-matrix/qm-solo-349d6da7.json');
});

test('OT3-865: s710 uses the helpers, and the harness hands QUEST_OUT to the container', { skip }, async () => {
  const src = readFileSync(join(DIR, 's710-quest-matrix.mjs'), 'utf8');
  assert.match(src, /from '\.\/_qmrun\.mjs'/);
  assert.match(src, /seamOrder\(step\.seams\)/);
  assert.match(src, /fallbackPath\(/);
  const sh = readFileSync(join(DIR, '..', '..', 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  assert.match(sh, /QUEST_OUT_MOUNT/);
  assert.match(sh, /\$\{SCRIPT_MOUNTS\} \$\{QUEST_OUT_MOUNT\}/);
  assert.match(sh, /QUEST_OUT QUEST_FRESH; do/);
});
