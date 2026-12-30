// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2451, one screen after another, without a browser: the sizes, what counts as coarser shadows and softer letters, and that every way it calls a fault has a control.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { srcMatch } from './srcassert';

type Img = { width: number; height: number; data: Uint8Array };
type Map2 = { texel: number; texel0: number };
type S = { ORDER: number[]; CLAIMS: object; LIMIT_MS: Record<string, number>; PARTS: object; LOOKS: object; timeoutMs: number; UHD: Record<string, number[]>; WIDE: number[]; LOW: number[]; DENSE: number[]; PLAIN: number[];
  coarser: (before: Map2, still: Map2, low: Map2, after: Map2) => { wrong?: string | null; unjudged?: string }; edgeOf: (i: Img) => number | null; piece: (i: Img, x: number, y: number, w: number, h: number) => Img };
const file = scenarioFile('s2451'), skip = skipWithout(file);
const load = async (): Promise<S> => await scenarioExports(file!) as unknown as S;

test('s2451: three parts, each with a claim, a limit and a function; the sizes are those of PICTURES 9a and 9c', { skip }, async () => {
  const s = await load();
  assert.deepEqual(s.ORDER, [3672, 3673, 1521]);
  for (const o of [s.CLAIMS, s.LIMIT_MS, s.PARTS, s.LOOKS]) assert.deepEqual(Object.keys(o).map(Number).sort((a, b) => a - b), [1521, 3672, 3673]);
  assert.ok(Object.values(s.LIMIT_MS).reduce((a, b) => a + b, 0) < s.timeoutMs);
  assert.deepEqual([s.UHD, s.WIDE, s.LOW], [{ whole: [3840, 2025, 1], half: [2560, 1305, 1.5] }, [1920, 945, 1], [1920, 470, 1]]);
  assert.deepEqual([s.PLAIN.slice(0, 2), s.PLAIN[2], s.DENSE[2]], [s.DENSE.slice(0, 2), 1, 1.5]);
  srcMatch(journeyText(), journeyRow('s2451'), 'JOURNEY.md has the row');
  const cpp = readFileSync(join(ROOT, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp'), 'utf8');
  for (const f of ['light', 'width', 'texel', 'texel0']) srcMatch(cpp, new RegExp(`s\\.${f} = `), `the engine says ${f}`);
});

test('s2451: coarser shadows: near or whole; nothing is said when they wander by themselves or the low window did nothing', { skip }, async () => {
  const { coarser } = await load(), at = (texel0: number, texel: number): Map2 => ({ texel0, texel });
  const one = at(1, 4), low = at(2, 8), none = { wrong: null };
  assert.deepEqual(coarser(one, one, low, one), none);
  assert.deepEqual(coarser(one, one, low, at(0.5, 2)), none, 'finer is no fault');
  assert.deepEqual(coarser(one, one, low, at(1.1, 4.2)), none);
  assert.match(coarser(one, one, low, at(2, 8)).wrong!, /2\.0 times/);
  assert.match(coarser(one, one, low, at(1, 16)).wrong!, /4\.0 times/);
  assert.match(coarser(one, at(1.1, 4), low, at(1.3, 4)).wrong!, /1\.2 times/, 'the wander is not taken off twice');
  for (const still of [at(1.6, 4), at(0.5, 4)]) assert.match(coarser(one, still, low, at(1.7, 4)).unjudged!, /without a change/);
  assert.match(coarser(one, one, one, one).unjudged!, /nothing to come back from/);
});

test('s2451: soft letters have smaller steps; an empty page says nothing; a piece is cut out as it is', { skip }, async () => {
  const { edgeOf, piece } = await load();
  const img = (width: number, height: number, v: (x: number, y: number) => number): Img => { const data = new Uint8Array(width * height * 4).fill(255); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.fill(v(x, y), (y * width + x) * 4, (y * width + x) * 4 + 3); return { width, height, data }; };
  const sharp = edgeOf(img(200, 20, (x) => (x % 8 < 4 ? 20 : 220)))!, soft = edgeOf(img(200, 20, (x) => [20, 70, 120, 170, 220, 170, 120, 70][x % 8]!))!;
  assert.ok(sharp > 150 && soft < 0.6 * sharp, `${sharp} ${soft}`);
  assert.equal(edgeOf(img(200, 20, () => 200)), null);
  const cut = piece(img(10, 10, (x, y) => x * 10 + y), 0.5, 0.5, 4, 2);
  assert.deepEqual([cut.width, cut.height, cut.data[0], cut.data[4], cut.data[16]], [4, 2, 34, 44, 35]);
  assert.deepEqual([piece(img(10, 10, () => 0), 1, 1, 40, 4).width, piece(img(10, 10, (x, y) => x * 10 + y), 1, 1, 2, 2).data[0]], [10, 88]);
});
