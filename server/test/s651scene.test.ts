// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-931: s651 asks whether the creature A keeps striking leaves B alone. On 53e84629 two
// mudcrabs were in the scene: the probe row and hitn: took a shore spawn (net 22) 665 u from the
// placed crab's home, B stood 100 u from that spawn, and the placed crab bit B all through the
// hold ("B kept taking damage (154 -> 153)"). OT3-867's 80f43aa0 FLAKY was a spawn on the cell's
// west edge too. The scene now kills the spawns around the placed crab first (spawnsNear) and reads
// the placed crab by its own key in the received poses (placedPose), never "the mudcrab row".
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCEN = fileURLToPath(new URL('../../wasm-build/mp-scenarios', import.meta.url));
const LIB = join(SCEN, '_realfight.mjs');
const S651 = join(SCEN, 's651-threat-tank-holds-aggro.mjs');
const skip = existsSync(LIB) && existsSync(S651) ? false : 'wasm-build/ is not in this build context';

type Pose = { t: number; x: number; y: number; z: number };
interface Lib {
  spawnsNear: (nets: Record<string, string>, last: Record<string, Pose>, rec: string, home: { x: number; y: number }, radius: number,
    o?: { now?: number; freshMs?: number; skip?: string[] }) => Array<{ id: string; d: number; cell: string }>;
  placedPose: (last: Record<string, Pose>, index: number, o?: { now?: number; freshMs?: number }) => { key: string; x: number; y: number } | null;
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const HOME = { x: -15218, y: -67712 };
const NOW = 1_000_000;

// The 53e84629 scene: net 22 (the spawn the row and hitn: took) 665 u from home, another spawn on
// -3,-9's shore far off, a slaughterfish, and the placed crab under its content key.
const NETS = { 22: 'mudcrab', 8: 'mudcrab', 4: 'slaughterfish' };
const LAST: Record<string, Pose> = {
  n22: { t: NOW - 200, x: -15872, y: -67833, z: 150 },
  n8: { t: NOW - 200, x: -19500, y: -74000, z: 0 },
  n4: { t: NOW - 200, x: -15400, y: -67900, z: -100 },
  '0:341046': { t: NOW - 100, x: -15230, y: -67700, z: 200 },
};

test('OT3-931: the spawn 665 u from the placed crab is listed, a far one, another record and the placed crab are not', { skip }, async () => {
  const { spawnsNear } = await load();
  const near = spawnsNear(NETS, LAST, 'mudcrab', HOME, 2000, { now: NOW });
  assert.deepEqual(near.map((s) => s.id), ['22']);
  assert.equal(Math.round(near[0]!.d), 665);
  assert.equal(near[0]!.cell, '-2,-9');
  assert.deepEqual(spawnsNear(NETS, LAST, 'mudcrab', HOME, 2000, { now: NOW, skip: ['22'] }), [], 'a spawn already dealt with is skipped');
  assert.deepEqual(spawnsNear(NETS, LAST, 'mudcrab', HOME, 2000, { now: NOW + 20_000 }), [], 'a stale pose is no spawn standing there');
  // nearest first
  const two = spawnsNear({ ...NETS, 9: 'mudcrab' }, { ...LAST, n9: { t: NOW, x: -15300, y: -67712, z: 0 } }, 'mudcrab', HOME, 2000, { now: NOW });
  assert.deepEqual(two.map((s) => s.id), ['9', '22']);
});

test('OT3-931: the placed crab is read by its own content key, fresh only', { skip }, async () => {
  const { placedPose } = await load();
  const p = placedPose(LAST, 341046, { now: NOW });
  assert.equal(p?.key, '0:341046');
  assert.equal(p?.x, -15230);
  assert.equal(placedPose(LAST, 341046, { now: NOW + 10_000 }), null, 'stale');
  assert.equal(placedPose({ n341046: LAST.n22! }, 341046, { now: NOW }), null, 'a net id that happens to match is not the content ref');
  assert.equal(placedPose(LAST, 999, { now: NOW }), null);
});

test('OT3-931: s651 clears the spawns first and samples only the placed crab', { skip }, () => {
  const src = readFileSync(S651, 'utf8');
  const run = src.slice(src.indexOf('export default async function run'));
  assert.ok(run.indexOf('await clearSpawns(ctx, a)') > 0 && run.indexOf('await clearSpawns(ctx, a)') < run.indexOf('flankInCell('),
    'the spawns are cleared before the stand points are picked');
  srcMatch(src, /const CRAB_INDEX = 341046;/);
  srcNoMatch(run, /rowOf\(a, CRAB\)/, 'no sample or verdict reads "the mudcrab row" (it is whichever crab is nearest A)');
  srcMatch(src, /String\(r\.net\) === x\.id/, 'a spawn is struck only while A\'s row is that spawn');
});
