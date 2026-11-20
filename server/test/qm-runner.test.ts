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
  approachSides: (side?: number, tries?: number) => number[];
  standing: (npc: P | null, me: P | null, reach: number) => { d: number; flat: number; dz: number; ok: boolean; fell: boolean } | null;
  describeStanding: (npc: (P & { puppet?: boolean; dead?: boolean; n?: number }) | null, me: P | null) => string;
  FELL_DZ: number;
  afterTalk: (r: { result?: string } | null) => string;
}
type P = { x: number; y: number; z: number };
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

test('OT3-870: the approach measures what the Activate measures (3D), and a body out of the world is not followed', { skip }, async () => {
  const { standing, FELL_DZ } = await load();
  const me = { x: 0, y: 0, z: 0 };
  // 80f43aa0 pair, Eydis Fire-Eye: near on the flat, ~300 u at the Activate -> not there yet.
  const eydis = standing({ x: 100, y: 0, z: -284 }, me, 160)!;
  assert.equal(Math.round(eydis.flat), 100);
  assert.equal(Math.round(eydis.d), 301);
  assert.equal(eydis.ok, false);
  assert.equal(eydis.fell, false);
  assert.equal(eydis.dz, -284);
  // Lorbumol: 848955 u at the Activate, the same flat spot: a body falling out of the world.
  const lorbumol = standing({ x: 40, y: 30, z: -848955 }, me, 160)!;
  assert.equal(lorbumol.fell, true);
  assert.ok(FELL_DZ > 300 && FELL_DZ < 5_000);
  assert.equal(standing({ x: 60, y: 0, z: 8 }, me, 160)!.ok, true);
  assert.equal(standing(null, me, 160), null);
  assert.equal(standing({ x: 1, y: 1, z: 1 }, null, 160), null);
});

test('OT3-870: each try stands on another side, never the other player\'s', { skip }, async () => {
  const { approachSides } = await load();
  const a = approachSides(0, 3);
  assert.equal(a.length, 3);
  assert.equal(a[0], 0);
  assert.equal(new Set(a.map((x) => x.toFixed(3))).size, 3);
  // B takes side PI: none of A's sides comes within a quarter turn of it, and the reverse.
  for (const x of a) assert.ok(Math.abs(Math.cos(x) - Math.cos(Math.PI)) > 0.5, `A side ${x}`);
  for (const x of approachSides(Math.PI, 5)) assert.ok(Math.cos(x) < -0.4, `B side ${x}`);
  assert.equal(approachSides(1, 0).length, 1);
});

test('OT3-870: a failed approach says where the NPC and we stand, and which body', { skip }, async () => {
  const { describeStanding } = await load();
  const line = describeStanding({ x: 10.4, y: -20, z: -290, puppet: true, n: 2 }, { x: 0, y: 0, z: 0 });
  assert.match(line, /npc \(10,-20,-290\) \[puppet 2 bodies\]/);
  assert.match(line, /us \(0,0,0\)/);
  assert.match(line, /dz -290/);
  assert.match(describeStanding(null, { x: 0, y: 0, z: 0 }), /not in the probe/);
  assert.match(describeStanding({ x: 0, y: 0, z: 0, dead: true }, null), /\[local dead\], us \(\?\)$/);
});

test('OT3-870: after a too-far, approach again; anything unknown fails', { skip }, async () => {
  const { afterTalk } = await load();
  assert.equal(afterTalk({ result: 'too-far:303' }), 'approach');
  assert.equal(afterTalk({ result: 'no-npc' }), 'fail');
  assert.equal(afterTalk(null), 'fail');
});

test('OT3-870: moveNear measures with standing(), turns with approachSides(), warps last', { skip }, async () => {
  const src = readFileSync(join(DIR, '_dialogue.mjs'), 'utf8');
  assert.match(src, /from '\.\/_qmrun\.mjs'/);
  assert.match(src, /approachSides\(side, tries\)/);
  assert.match(src, /standing\(t, me, reach\)/);
  assert.match(src, /WARP beside/);
  assert.match(src, /afterTalk\(r\)/);
  assert.doesNotMatch(src, /const flat = /); // the flat-only measure is gone
});
