// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2485 (findings 2793 to 2795) without a browser: the walk, the limit it reads, its judge, and the counters it asks the engine for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';

interface Row { cells: number; known: number; nav: number; used: number; save: number; log: number }
interface Scen {
  walk(n: number): [number, number][]; limitOf(cfg: string): number; ENGINE_LIMIT: number;
  judge(rows: Row[], limit: number): { full: boolean; navRealMb: number; navMbPerCell: number; cellsToFull: number | null; usedMbPerCell: number; saveKb: number[] };
}
const file = scenarioFile('s2485'), stats = join(ROOT, 'openmw', 'components', 'detournavigator', 'stats.cpp'), MB = 1048576;
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2485: every cell of the walk is a new one beside the last', { skip: skipWithout(file) }, async () => {
  const w = (await load()).walk(60);
  assert.equal(new Set(w.map(String)).size, 60);
  for (let i = 1; i < w.length; i++) assert.equal(Math.abs(w[i]![0] - w[i - 1]![0]) + Math.abs(w[i]![1] - w[i - 1]![1]), 1, `step ${i}`);
});

test('s2485: the limit the page wrote, or the engine\'s own', { skip: skipWithout(file) }, async () => {
  const { limitOf, ENGINE_LIMIT } = await load();
  assert.equal(limitOf('[Video]\ngamma = 1.2\n[Navigator]\nmax nav mesh tiles cache size = 67108864\n[Fog]\nx = 1\n'), 64 * MB);
  assert.equal(limitOf('[Navigator]\nenable = true\n[Fog]\nmax nav mesh tiles cache size = 5\n'), ENGINE_LIMIT);
});

test('s2485: a walk that fills the limit and one that does not; nothing is said about one that did not happen', { skip: skipWithout(file) }, async () => {
  const { judge } = await load();
  const rows = (perCell: number, cap: number): Row[] => [5, 20, 40, 60].map((cells) => ({ cells, known: 10 + 3 * cells, nav: Math.min(cap, cells * perCell) * MB, used: 600 + cells, save: 1024 * (100 + cells), log: 0 }));
  const open = judge(rows(2, 256), 256 * MB), full = judge(rows(2, 64), 64 * MB);
  assert.deepEqual([open.full, open.navMbPerCell, open.navRealMb, open.cellsToFull, open.usedMbPerCell, open.saveKb], [false, 2, 288, 128, 1, [105, 160]]);
  assert.deepEqual([full.full, full.cellsToFull], [true, 40]);
  assert.throws(() => judge(rows(0, 256), 256 * MB), /no paths/);
  assert.throws(() => judge(rows(2, 256).map((r) => ({ ...r, known: 12 })), 256 * MB), /did not happen/);
  assert.throws(() => judge(rows(2, 256).map((r) => ({ ...r, save: 0 })), 256 * MB), /no save/);
});

test('s2485: the engine counts under these names, and the scenario has its row', { skip: skipWithout(file) || (existsSync(stats) ? false : 'openmw/ is not in this build context') }, () => {
  const src = readFileSync(stats, 'utf8'), s = readFileSync(file!, 'utf8');
  for (const k of ['NavMesh CacheSize', 'NavMesh CachedTiles']) { assert.ok(src.includes(`"${k}"`), k); assert.ok(s.includes(`'${k}'`), k); }
  srcMatch(journeyText(), journeyRow('s2485'));
});
