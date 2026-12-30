// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2426 (finding 1144): what s1933 reads out of the peer's lines and the health bars.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const NAME = 's1933-enemy-that-cannot-reach-everybody.mjs';
const skip = existsSync(join(DIR, NAME)) ? false : 'wasm-build/ is not in this build context';
interface Lib { lastTarget: (l: string[], rec: string, pid: number) => { ref: string | null; target: number | null }; blows: (s: { t: number; hp: (number | null)[] }[]) => { fell: number[]; quiet: number } }
const load = async () => await import(pathToFileURL(join(DIR, NAME)).href) as Lib;

test('s1933: the target of the one body A struck, not of its neighbour', { skip }, async () => {
  const { lastTarget } = await load();
  const l = (s: string) => `[00:00:01.000 I] [mp] aggro ${s}`;
  const log = [l('target: mudcrab ref=1:7 -> pid=9 (5) over pid=9 (5) [pid=9:5.0*]'), l('target: mudcrab ref=1:5 -> pid=2 (11) over pid=2 (11) [pid=2:11.0*]'),
    l('target: mudcrab ref=1:5 -> pid=3 (40) over pid=2 (21) [pid=3:40.0* pid=2:21.0]')];
  assert.deepEqual(lastTarget(log, 'mudcrab', 2), { ref: '1:5', target: 3 });
  assert.deepEqual(lastTarget([...log, l('target: mudcrab ref=1:5 -> pid=2 (21) over pid=3 (40) [pid=3:40.0 pid=2:21.0*]')], 'mudcrab', 2), { ref: '1:5', target: 2 });
  assert.deepEqual(lastTarget([...log, l('reset: mudcrab ref=1:5 fights=0 healed=1')], 'mudcrab', 2).target, null);
  assert.deepEqual(lastTarget(log, 'mudcrab', 8), { ref: null, target: null });
  assert.deepEqual(lastTarget([l('hit: mudcrab ref=1:5 pid=2 +1 threat=21 target=pid=2'), l('hit: mudcrab ref=1:5 pid=3 +1 threat=73 target=pid=2')], 'mudcrab', 2), { ref: '1:5', target: 2 }, 'chosen before the reading began, and kept');
});

test('s1933: health that falls, and the longest time it does not', { skip }, async () => {
  const { blows } = await load();
  const s = (t: number, ...hp: (number | null)[]) => ({ t, hp });
  assert.deepEqual(blows([s(0, 50, 50), s(10, 50, 50), s(20, 44, 50), s(30, 45, 50), s(70, 45, 50)]), { fell: [1, 0], quiet: 50 });
  assert.deepEqual(blows([s(0, 50), s(10, null), s(20, 40)]), { fell: [0], quiet: 20 });
});

test('s1933: one file, a JOURNEY.md row', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1933-/.test(f)), [NAME]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /\| s1933 \|/);
});
