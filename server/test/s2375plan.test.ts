// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2375 (finding 1796) without a browser: the two places and the player's own, by the numbers of the rule, and the crab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { markersAreCode } from './partsplan';
import { srcMatch } from './srcassert';

interface P { x: number; y: number; z: number }
interface Scen { CRAB: { rec: string }; SHORE: P; TOWN: P; MOUTH: P; FAR: P; WATCH: P; STEP_U: number; UNSEEN_U: number; ENGINE_U: number; ORDER: number[]; EXTRA: number[]; CLAIMS: Record<string, string>; NEEDS: Record<string, [string, string]>;
  managedPeer: boolean; serverRules: string; flat(p: P, q: P): number; along(points: P[], d: number): P }
const file = scenarioFile('s2375'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const cell = (p: P) => [Math.floor(p.x / 8192), Math.floor(p.y / 8192)] as const;

test('s2375: its verdicts, and off at the start', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual([...m.ORDER, ...m.EXTRA].sort(), Object.keys(m.CLAIMS).map(Number).sort());
  markersAreCode(m);
  if (m.ORDER.length) srcMatch(m.serverRules, /strayMonstersGoHome = false/);
  assert.ok(m.managedPeer);
  srcMatch(journeyText(), journeyRow('s2375'), 'JOURNEY.md has the row');
});

test('s2375: further than the engine walks anybody back, and the player unseen yet beside both places', { skip: gone }, async () => {
  const m = await load(), { flat } = m;
  assert.ok(flat(m.SHORE, m.MOUTH) > m.ENGINE_U + 1_000);
  for (const p of [m.SHORE, m.MOUTH]) {
    assert.ok(flat(m.FAR, p) > m.UNSEEN_U + 300, 'nobody is to be near');
    const [a, b] = [cell(m.FAR), cell(p)];
    assert.ok(Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1, 'and the simulator still runs that cell');
  }
  assert.ok(flat(m.WATCH, m.SHORE) > 2_500 && flat(m.WATCH, m.SHORE) < 5_000, 'seen, and too far for it to attack');
  const way = [m.SHORE, m.TOWN, m.MOUTH];
  assert.deepEqual(m.along(way, 0), { x: m.SHORE.x, y: m.SHORE.y, z: 200 });
  const end = m.along(way, 1e6);
  assert.deepEqual([end.x, end.y], [m.MOUTH.x, m.MOUTH.y]);
  for (let d = 0; d < 9_000; d += m.STEP_U) assert.ok(flat(m.along(way, d), m.along(way, d + m.STEP_U)) <= m.STEP_U + 1);
});

test('s2375: the crab is placed there, hostile, without a script', { skip }, async () => {
  const { CRAB, SHORE } = await load(), { db, files } = await retail();
  assert.ok(placesOf(db, CRAB.rec).some((p) => p.pos && dist(p.pos, SHORE) < 300), 'where it is placed');
  assert.equal(scriptOn(db, CRAB.rec).name, '', 'the rule leaves alone whoever has a script');
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  let fight = 0;
  for (const f of files) for (const r of readRecords(f)) if (r.type === 'CREA' && zstr(sub(r, 'NAME')).toLowerCase() === CRAB.rec) fight = sub(r, 'AIDT')?.readUInt8(2) ?? 0;
  assert.ok(fight >= 80, `Fight ${fight}`);
});
