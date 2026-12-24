// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2237 (finding 2464) without a browser: Dulni and Rigmor, their lines, walks and places are the retail files', and its judgement on made-up walks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, infoOf, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

interface P { x: number; y: number; z?: number }
interface Talk { topic?: string; choice?: number; expectInfo: string }
interface Who { rec: string; quest: string; via: string; TALK: Talk[]; legs: P[] }
interface Scen { judge(s: { path: P[]; heard: boolean; done: boolean; legs: P[]; dead?: boolean }): { ok?: string; fail?: string; skip?: string }; NEAR: number; CLAIMS: object; LIMIT_MS: Record<string, number>; PARTS: object;
  timeoutMs: number; managedPeer: boolean; serverRules: string; DULNI: Who & { office: string; shrine: string; lich: string; REACH: number }; RIGMOR: Who & { hut: string; letter: string; out: P; cell: string } }
const file = scenarioFile('s2237'), gone = skipWithout(file);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail expansions');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const walks = (text: string): number[][] => [...text.matchAll(/AiTravel (-?[\d.]+) (-?[\d.]+)/gi)].map((x) => [Number(x[1]), Number(x[2])]);

test('s2237: what it says of a walk', { skip: gone }, async () => {
  const m = await load(), legs = m.DULNI.legs, start = { x: 2017, y: -2146 }, half = { x: 2100, y: -2300 };
  const j = (path: P[], done: boolean, heard = done, dead = false) => m.judge({ path, heard, done, legs, dead });
  assert.ok(j([start, half, legs[0]!, half, legs[1]!], true).ok);
  assert.match(j([start, start, start], false).fail!, /does not walk: finding 2464/, 'the fault itself');
  assert.match(j([start, start], true).fail!, /went on, but he was never at place 1/, 'a stage without a walk is no pass');
  assert.match(j([start, half, legs[0]!], false).fail!, /never heard that he arrived/);
  assert.match(j([start, half, legs[0]!, half], false, true).fail!, /heard of the first arrival and the end did not come/);
  assert.match(j([start, half], false, false, true).skip!, /killed/);
  assert.match(j([], false).skip!, /not seen/);
  for (const who of [m.DULNI, m.RIGMOR]) assert.ok(Math.hypot(who.legs[0]!.x - who.legs[1]!.x, who.legs[0]!.y - who.legs[1]!.y) > 2 * m.NEAR, 'the two places are not taken for one another');
  assert.deepEqual([Object.keys(m.PARTS), Object.keys(m.LIMIT_MS)], [Object.keys(m.CLAIMS), Object.keys(m.CLAIMS)]);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs);
  srcMatch(m.serverRules, /scriptClasses = true/);
  srcMatch(journeyText(), journeyRow('s2237'), 'JOURNEY.md has the row');
  assert.deepEqual([...readFileSync(file!, 'utf8').matchAll(/stageByHook\([^)]*?, (\d+),/g)].map((x) => x[1]), ['40', '55', '105'], 'no hook writes 50 or 60');
});

test('s2237: Dulni, his lines, his two walks and the shrine', { skip }, async () => {
  const m = (await load()).DULNI, { db } = await retail();
  const s = code(scriptOn(db, m.rec).text);
  assert.deepEqual(walks(s), m.legs.map((p) => [p.x, p.y]));
  srcMatch(s, new RegExp(`GetDistance Player <= ${m.REACH}`, 'i'));
  srcMatch(s, /Journal TR_ShrineDead 60/i);
  const [ask, yes] = m.TALK;
  assert.equal(infoOf(db, ask!.topic!, ask!.expectInfo)?.actor?.toLowerCase(), m.rec);
  srcMatch(code(infoOf(db, ask!.topic!, yes!.expectInfo)!.result), /AiFollow Player/i);
  assert.ok(placesOf(db, m.rec).some((p) => p.cell === m.office.toLowerCase()) && placesOf(db, m.via).some((p) => p.cell === m.office.toLowerCase()));
  assert.equal(placesOf(db, m.lich).filter((p) => p.cell === m.shrine.toLowerCase()).length, 5);
});

test('s2237: Rigmor, his line, his two walks and the way out', { skip }, async () => {
  const m = (await load()).RIGMOR, { db } = await retail();
  const s = code(scriptOn(db, m.rec).text);
  assert.deepEqual(walks(s), m.legs.map((p) => [p.x, p.y]));
  srcMatch(s, /rigmormove == 1 \)\s*if \( GetAiPackageDone == 1 \)/i);
  const line = infoOf(db, m.TALK[0]!.topic!, m.TALK[0]!.expectInfo)!;
  assert.equal(line.actor?.toLowerCase(), m.rec);
  srcMatch(code(line.result), /Journal BM_Trial 60\s*AiFollow Player/i);
  assert.ok(placesOf(db, m.rec).some((p) => p.cell === m.hut.toLowerCase()) && placesOf(db, m.via).some((p) => p.cell === m.hut.toLowerCase()));
  for (const p of [m.out, ...m.legs]) assert.equal(`${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`, m.cell, 'he stays in the cell whose people the page lists');
});
