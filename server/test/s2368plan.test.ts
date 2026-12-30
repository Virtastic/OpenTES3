// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2368 (finding 2290, OT3-3383) without a browser: who is the nearest when, and how "not drawn" is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { markersAreCode } from './partsplan';

type P = { x: number; y: number };
interface Scen { AT: Record<'a' | 'c' | 'bFar' | 'bNear' | 'cOn', P>; CELL: string; serverRules: string; ORDER: number[]; EXTRA: number[]; NEEDS: Record<string, [string, string]>; apart(a: P | null, c: P | null): number | null; seen(row: object | null | undefined, bodies: string[], c: number): { c: boolean; scamp: string } }
const file = scenarioFile('s2368'), skip = skipWithout(file), load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2368: one stranger is shown, the nearest, also with the fifth that whoever is shown has for themselves', { skip }, async () => {
  const m = await load(), d = (p: P) => Math.hypot(p.x - m.AT.a.x, p.y - m.AT.a.y);
  srcMatch(m.serverRules, /maxVisiblePlayers = 1$/m);
  assert.ok(d(m.AT.c) < 0.8 * d(m.AT.bFar) && d(m.AT.bNear) < 0.8 * 0.8 * d(m.AT.c), `${d(m.AT.c)} ${d(m.AT.bFar)} ${d(m.AT.bNear)}`);
  assert.ok(d(m.AT.cOn) > d(m.AT.bNear) / 0.64 && d(m.AT.cOn) < 0.8 * d(m.AT.bFar), 'C stays one too many where they go, and is the nearest again without B');
  for (const p of Object.values(m.AT)) assert.equal(`${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`, m.CELL);
  assert.deepEqual([...m.ORDER, ...m.EXTRA], [2290, 3714]);
  markersAreCode(m);
  srcMatch(journeyText(), journeyRow('s2368'));
});

test('s2368: gone, drawn and left out of the picture are three things', { skip }, async () => {
  const { seen, apart } = await load();
  assert.deepEqual([apart({ x: 3, y: 4 }, { x: 0, y: 0 }), apart(null, { x: 0, y: 0 })], [5, null]);
  assert.deepEqual(seen(null, ['3'], 3), { c: true, scamp: 'gone' });
  assert.deepEqual(seen({ alpha: 1 }, ['4'], 3), { c: false, scamp: 'drawn' });
  assert.deepEqual(seen({ alpha: -2 }, [], 3), { c: false, scamp: 'not drawn' });
  assert.match(seen({}, [], 3).scamp, /^unknown/, 'an engine without the hook is no proof');
  const cpp = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'luabindings.cpp');
  if (existsSync(cpp)) srcMatch(readFileSync(cpp, 'utf8'), /getNodeMask\(\) == 0 \? -2\.f/);
});
