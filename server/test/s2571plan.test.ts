// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2571 (OT3-2663) without a browser: how it reads the engine's line and judges a walk, and, on the retail master, that the people it
// watches stand in Desele's house, who of them can walk, and that their records give them the gestures it asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, ROOT, dist, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s2571'), gone = skipWithout(file);
type Row = { t: number; x: number; y: number };
type Made = { who: string; group: string; t: number };
interface Plan {
  finishedOf(made: Made[], from: number, end: number): Record<string, { begun: number; finished: number }>;
  strollers(w: { made: Made[]; places: Record<string, Row[]> }): string[];
  dancesOf(made: Made[], from: number): Record<string, number>; judgeDances(n: Record<string, number>): void;
  farOf: (places: Record<string, Row[]>) => Record<string, number>; judgeStill: (on: Record<string, number>, off: Record<string, number>) => void;
  gestureOf(line: string): { who: string; group: string } | null; walked(rows: Row[]): boolean; judge4(made: Made[], places: Record<string, Row[]>): Made[];
  CELL: string; AT: number[]; DANCERS: string[]; STILL: string[]; WALKERS: string[]; PEOPLE: number; GROUPS: number; TALKS: string; FIGHTS: string;
}
const plan = async (): Promise<Plan> => await import(file!) as Plan;

test('s2571 reads the line the engine writes, with quotes or without', { skip: gone }, async () => {
  const { gestureOf } = await plan();
  srcMatch(readFileSync(join(ROOT, 'openmw/apps/openmw/mwmechanics/actors.cpp'), 'utf8'), /"\[mp\] gesture " << actor\.getCellRef\(\)\.getRefId\(\) << " " << group/);
  assert.deepEqual(gestureOf('[log] [mp] gesture "Nord Dancer Girl" idle9'), { who: 'nord dancer girl', group: 'idle9' });
  assert.deepEqual(gestureOf('[mp] gesture snorri idle2'), { who: 'snorri', group: 'idle2' });
  assert.equal(gestureOf('[mp] gestures: on'), null);
  srcMatch(journeyText(), journeyRow('s2571'), 'JOURNEY.md has the s2571 row');
});

test('s2571: a gesture in the middle of a walk is found, one after 0.3 s of standing is not', { skip: gone }, async () => {
  const { walked, judge4 } = await plan();
  // 100 units a second, a place every half second; stands from 2.0 s on.
  const at = (stand: number, end: number, again = Infinity): Row[] => Array.from({ length: 13 }, (_, i) => i * 500).map((t) => ({ t, y: 0, x: (Math.min(t, stand) + Math.max(0, Math.min(t, end) - again)) / 10 }));
  const walk = at(6000, 6000), stop = at(2000, 2000);
  assert.ok(walked(walk) && walked(stop));
  assert.ok(!walked(at(0, 0)), 'somebody who stands does not walk');
  assert.ok(!walked(at(0, 0).map((r, i) => ({ ...r, x: i % 2 }))), 'nor somebody who trembles');
  const g = (t: number): Made[] => [{ who: 'snorri', group: 'idle2', t }];
  assert.equal(judge4(g(3100), { snorri: walk }).length, 1);
  assert.equal(judge4(g(2350), { snorri: stop }).length, 0);
  // Stands for 0.35 s in the middle of a walk, wherever the half seconds fall.
  for (let s = 2000; s < 2500; s += 50) assert.equal(judge4(g(s + 320), { snorri: at(s, 6000, s + 350) }).length, 0, `stood from ${s}`);
  assert.equal(judge4(g(3100), {}).length, 0, 'nobody known by that name');
});

test('s2571: the street counts somebody who walked and made a gesture, and no guard', { skip: gone }, async () => {
  const { strollers, judge4 } = await plan();
  const way: Row[] = Array.from({ length: 9 }, (_, i) => ({ t: i * 500, x: i * 50, y: 0 })), still = way.map((r) => ({ ...r, x: 0 }));
  const g = (who: string): Made => ({ who, group: 'idle2', t: 1_700 });
  const places = { fargoth: way, elone: way, 'imperial guard': way, 'vodunius nuccius': still };
  assert.deepEqual(strollers({ made: [g('fargoth'), g('imperial guard'), g('vodunius nuccius')], places }), ['fargoth']);
  assert.deepEqual(judge4([g('fargoth'), g('imperial guard')], places).map((m) => m.who), ['fargoth']);
});

test('s2571: who moves is named, and whether the gesture or the simulator did it', { skip: gone }, async () => {
  const { farOf, judgeStill, STILL } = await plan();
  const none = farOf({}), row = (x: number, t: number): Row => ({ t, x, y: 0 });
  assert.deepEqual(Object.keys(none), STILL);
  const moved = farOf({ 'nord dancer girl': [row(0, 0), row(61, 500), row(3, 1000)] });
  assert.equal(moved['nord dancer girl'], 61);
  judgeStill(none, none);
  assert.throws(() => judgeStill(moved, none), /nord dancer girl moved 61 units .* switch off 0: only while gestures are on/);
  assert.throws(() => judgeStill(moved, moved), /switch off 61: the simulator moves the body/);
});

test('s2571: the starts of the first run are dances cut off, nine in two minutes are not', { skip: gone }, async () => {
  const { dancesOf, judgeDances, DANCERS } = await plan();
  const starts = (who: string, k: number, over = 120_000): Made[] => Array.from({ length: k }, (_, i) => ({ who, group: 'idle9', t: 5_000 + (i * over) / k }));
  const n = dancesOf([...starts(DANCERS[0]!, 41), ...starts(DANCERS[1]!, 9), { who: DANCERS[1]!, group: 'idle2', t: 6_000 }, { who: DANCERS[1]!, group: 'idle9', t: 200_000 }], 5_000);
  assert.deepEqual(n, { [DANCERS[0]!]: 41, [DANCERS[1]!]: 9, [DANCERS[2]!]: 0 });
  assert.throws(() => judgeDances(n), /breton dancer girl 41 starts in 120 s/);
  judgeDances(dancesOf(DANCERS.flatMap((d) => starts(d, 9)), 5_000));
});

test('s2571: a dance is finished when nothing else began for as long as it lasts', { skip: gone }, async () => {
  const { finishedOf, DANCERS } = await plan(), d = DANCERS[0]!;
  const g = (t: number, group = 'idle9', who = d): Made => ({ who, group, t });
  const of = (made: Made[], end: number) => finishedOf(made, 0, end)[d];
  assert.deepEqual(of([g(0), g(14_330), g(28_700)], 43_100), { begun: 3, finished: 3 });
  assert.deepEqual(of([g(0), g(3_000), g(6_000, 'idle2')], 60_000), { begun: 2, finished: 0 }, 'cut off by the next dance and by another gesture');
  assert.deepEqual(of([g(0), g(3_000, 'idle2', 'snorri')], 20_000), { begun: 1, finished: 1 }, 'somebody else does not end it');
  assert.deepEqual(of([g(0)], 9_000), { begun: 1, finished: 0 }, 'the watch ended first');
  assert.deepEqual(of([g(119_000), g(121_000)], 200_000), { begun: 1, finished: 0 }, 'begun after the two minutes: not counted, but it ends the one before');
  assert.deepEqual(of([], 200_000), { begun: 0, finished: 0 });
});

test('s2571 on the retail master: who stands in the house, who walks, and what their records allow', { skip: retailSkip(file) }, async () => {
  const m = await plan(), { db } = await retail();
  const cell = m.CELL.toLowerCase();
  for (const who of [...m.STILL, ...m.WALKERS]) assert.equal(placesOf(db, who).filter((p) => p.cell === cell).length, 1, `${who} stands there once`);
  for (const who of m.DANCERS) assert.ok(dist(placesOf(db, who).find((p) => p.cell === cell)!.pos!, { x: m.AT[0]!, y: m.AT[1]!, z: m.AT[2]! }) < 500);
  assert.ok(m.STILL.includes(m.TALKS) && m.STILL.includes(m.FIGHTS));
  // AI_W: distance, duration (shorts), time of day, eight chances for idle2 to idle9.
  const d = readFileSync(join(MW!, 'Morrowind.esm')), wander = new Map<string, { far: number; idle: number[] }>();
  for (let i = 0; i < d.length;) {
    const end = i + 16 + d.readUInt32LE(i + 4);
    if (d.toString('latin1', i, i + 4) === 'NPC_') {
      let id = '';
      for (let j = i + 16; j < end; j += 8 + d.readUInt32LE(j + 4)) {
        const tag = d.toString('latin1', j, j + 4);
        if (tag === 'NAME') id = d.toString('latin1', j + 8, j + 8 + d.readUInt32LE(j + 4)).split('\0')[0]!.toLowerCase();
        if (tag === 'AI_W') wander.set(id, { far: d.readInt16LE(j + 8), idle: [...d.subarray(j + 13, j + 21)] });
      }
    }
    i = end;
  }
  for (const who of m.STILL) assert.equal(wander.get(who)?.far, 0, `${who} stands still`);
  for (const who of m.WALKERS) assert.ok((wander.get(who)?.far ?? 0) > 0, `${who} walks`);
  for (const who of m.DANCERS) assert.equal(wander.get(who)!.idle[7], 80, `${who} dances (idle9)`);
  const all = [...m.STILL, ...m.WALKERS];
  assert.ok(all.filter((w) => wander.get(w)!.idle.some((x) => x > 0)).length >= m.PEOPLE + 2, 'more people can than must');
  assert.ok(new Set(all.flatMap((w) => wander.get(w)!.idle.flatMap((x, n) => (x > 0 ? [n] : [])))).size >= m.GROUPS + 1);
});
