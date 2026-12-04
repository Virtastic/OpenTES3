// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1624 (finding 153): s1566 proves a jail release after a pursuing guard's arrest stands. This
// pins, without a browser, its shape, its constants against the server's and its verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1566-arrest-jail-release-kept.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

type P = { x: number; y: number; z: number };
type Mod = {
  MARKER: P & { cell: string }; SAME_CELL_JUMP: number; FAR: number; MARKER_SLOP: number; serverRules: string;
  waitSpot: (g: { x: number; y: number }) => { x: number; y: number };
  releaseKept: (r: { scene: P; cell: string; pose: P | null; refusedBefore: number; refusedAfter: number; jumpsBefore: number | null; jumpsAfter: number | null }) => string | null;
};

test('s1566: one file, in JOURNEY.md, enforce + real checks, reads past the arrest stamp before choosing jail', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1566-/.test(f)), ['s1566-arrest-jail-release-kept.mjs']);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1566 \| s1566-arrest-jail-release-kept\.mjs \|/m);
  const s = readFileSync(FILE, 'utf8');
  assert.ok(s.indexOf('ctx.sleep(READ_MS)') > 0 && s.indexOf('ctx.sleep(READ_MS)') < s.indexOf('choose(a, JAIL)'));
  assert.ok(!s.includes("dialogueLock"), 'the arrest path takes no dialogue lock: the scenario must not open one');
  const m = await import(FILE) as Mod;
  srcMatch(m.serverRules, /sameCellJump = "enforce"/);
  srcMatch(s, /HARNESS_REAL_CHECKS: '1'/);
  const conn = readFileSync(join(process.cwd(), 'src', 'net', 'connection.ts'), 'utf8');
  const j = /const SAME_CELL_JUMP = (\d+)/.exec(conn);
  assert.ok(j);
  assert.equal(m.SAME_CELL_JUMP, Number(j[1]));
  assert.ok(m.FAR > m.SAME_CELL_JUMP);
});

test('s1566: the wait spot is in -2,-9 and far enough from the marker for the release to be checked', { skip }, async () => {
  const { waitSpot, MARKER, FAR } = await import(FILE) as Mod;
  for (const g of [{ x: -10300, y: -71400 }, { x: -12000, y: -70000 }, MARKER, { x: -9000, y: -72000 }]) {
    const p = waitSpot(g);
    assert.ok(p.x > -16384 && p.x < -8192 && p.y > -73728 && p.y < -65536, `${JSON.stringify(p)} left -2,-9`);
    assert.ok(Math.hypot(p.x - MARKER.x, p.y - MARKER.y) >= Math.min(FAR, 1100), `${JSON.stringify(p)} is too near the marker`);
  }
});

test('s1566: the verdict fails a refused, counted or snapped-back release and passes one on the marker', { skip }, async () => {
  const { releaseKept, MARKER } = await import(FILE) as Mod;
  const scene = { x: -12000, y: -70000, z: 300 };
  const ok = { scene, cell: '-2,-9', pose: { ...MARKER, z: 230 }, refusedBefore: 0, refusedAfter: 0, jumpsBefore: 0, jumpsAfter: 0 };
  assert.equal(releaseKept(ok), null);
  srcMatch(String(releaseKept({ ...ok, refusedAfter: 1 })), /finding 153/);
  srcMatch(String(releaseKept({ ...ok, jumpsAfter: 1 })), /finding 153/);
  srcMatch(String(releaseKept({ ...ok, pose: scene })), /not on the marker/);
  srcMatch(String(releaseKept({ ...ok, scene: { ...MARKER } })), /nothing proven/);
});
