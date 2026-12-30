// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2410 (OT3-3555) without a browser: when the simulator ended in time, what a dead switch is called, and the gates, switches and script lines of the retail file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

type Spot = { x: number; y: number; z: number };
interface Scen { GATES: { n: number; gate: string; by: string; global: string; shut: number }[]; YARD: Spot; CELL: string; MOVED: number; UP: number; OUT: Spot & { cell: string; via: string }; ENDED_MS: number; GONE_MS: number; READ_MS: number; ERRAND: { quest: string; stage: number; who: string }; VIA: string; serverRules: string;
  notUnderWay(s: { ms: number; limit: number; seed: (number | undefined)[]; told: number[][] }): string | null; taken(s: { byLog: boolean; told: number[][]; up: boolean[] }): boolean[]; farFromYard(body?: string): boolean; deadSwitches(took: boolean[]): string | null;
  notReadAgain(s: { at?: number; capped: boolean }): string | null; resting(vars?: Record<string, Record<string, number>>): number }
const file = scenarioFile('s2410'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2410: the parts, script classes on', { skip: gone }, async () => {
  await checkParts('s2410');
  srcMatch((await load()).serverRules, /scriptClasses = true/);
});

test('s2410: the moment meant, and what a dead switch is called', { skip: gone }, async () => {
  const m = await load(), { notUnderWay: no, taken, deadSwitches: d, ENDED_MS: limit } = m;
  assert.deepEqual(['-2,-9', '2,4', '4,6', '5,4', undefined].map((c) => m.farFromYard(c)), [true, false, false, true, false], 'the body of the simulator keeps what is around it');
  const none = [undefined, undefined], old = [[], []];
  assert.equal(no({ ms: 8_000, limit, seed: [10, 10], told: old }), null, 'without the mend: the record has it');
  assert.equal(no({ ms: 8_000, limit, seed: none, told: [[10], [10]] }), null, 'with it: the log has it');
  assert.match(no({ ms: 8_000, limit, seed: [10, 0], told: old })!, /gate 2 had come to rest/);
  assert.match(no({ ms: 8_000, limit, seed: none, told: [[10, 0], [10]] })!, /gate 1 had come to rest/);
  for (const ms of [limit + 1, NaN]) assert.ok(no({ ms, limit, seed: [10, 10], told: old }));
  assert.deepEqual(taken({ byLog: true, told: [[10], []], up: [false, true] }), [true, false], 'the line counts where there is one');
  assert.deepEqual(taken({ byLog: false, told: old, up: [false, true] }), [false, true]);
  assert.equal(d([true, true]), null);
  assert.equal(d([false, false]), 'the switch of gate 1 and 2 does nothing');
  assert.equal(d([true, false]), 'the switch of gate 2 does nothing');
});

test('s2410: the record read again in the middle of a run', { skip: gone }, async () => {
  const { notReadAgain: no, resting } = await load();
  assert.equal(no({ at: 5_000, capped: false }), null);
  for (const at of [undefined, -1, 17_001]) assert.ok(no({ at, capped: false }), String(at));
  assert.match(no({ at: 5_000, capped: true })!, /no room/);
  assert.equal(resting({ a: { State: 0 }, b: { state: 0, timer: 3 }, c: { state: 20 }, d: { other: 0 } }), 2);
  assert.equal(resting(undefined), 0);
});

test('s2410: retail: the yard is in reach of a switch of each gate, and the scripts take 21 s', { skip: gone || (MW ? false : 'no retail Morrowind.esm') }, async () => {
  const m = await load(), { db } = await retail();
  assert.deepEqual([Math.floor(m.YARD.x / 8192), Math.floor(m.YARD.y / 8192)].join(), m.CELL);
  for (const g of m.GATES) {
    const gate = placesOf(db, g.gate), s = scriptOn(db, g.by), text = code(s.text);
    assert.deepEqual([gate.length, gate[0]!.cell, Math.round(gate[0]!.pos![2]!)], [1, m.CELL, g.shut]);
    assert.ok(placesOf(db, g.by).some((p) => dist(p.pos!, m.YARD) < 120), `${g.by} is in reach`);
    srcMatch(text, new RegExp(`if \\( ${g.global} == 0 \\)[\\s\\S]*set ${g.global} to 10[\\s\\S]*timer < 3 \\)\\s*"?${g.gate}"?->MoveWorld z 70[\\s\\S]*timer > 21 \\)[\\s\\S]*set ${g.global} to 0[\\s\\S]*timer > 18 \\)`, 'i'));
    const users = [...db.scripts].filter(([, t]) => new RegExp(`\\b${g.global}\\b`, 'i').test(code(t))).map(([id]) => id.toLowerCase());
    assert.deepEqual(users, [s.name.toLowerCase()], 'no other script knows the global');
  }
  assert.ok(m.MOVED < m.UP && m.UP < 210 && m.ENDED_MS < 18_000 && m.GONE_MS + 5_000 < 21_000);
  // the order of 355503: one man in this cell, who is not there at the start of a game and is with the order
  const him = placesOf(db, m.ERRAND.who);
  assert.deepEqual([him.length, him[0]!.cell], [1, m.CELL]);
  assert.ok([...db.scripts.values()].some((t) => new RegExp(`"?${m.ERRAND.who}"?->Disable`, 'i').test(code(t))));
  assert.ok([...db.dials.values()].some((d) => [...d.infos.values()].some((i) => new RegExp(`Journal,?\\s*"?${m.ERRAND.quest}"?,?\\s*${m.ERRAND.stage}\\b[\\s\\S]*"?${m.ERRAND.who}"?->Enable|${m.ERRAND.who}"?->Enable[\\s\\S]*Journal,?\\s*"?${m.ERRAND.quest}"?,?\\s*${m.ERRAND.stage}\\b`, 'i').test(code(i.result)))));
  assert.ok(m.READ_MS < 18_000);
  assert.ok(placesOf(db, m.VIA).some((p) => p.cell === "seyda neen, arrille's tradehouse"));
  assert.ok(placesOf(db, m.OUT.via).some((p) => p.cell === m.OUT.cell && dist(p.pos!, m.OUT) < 500), 'a door of the shop, where one comes out');
  assert.equal([Math.floor(m.OUT.x / 8192), Math.floor(m.OUT.y / 8192)].join(), m.OUT.cell);
});
