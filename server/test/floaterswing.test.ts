// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 702: A CRATE THAT BOBS IN THE WATER IS NO NEWS. The retail script `float` turns 729 crates,
// barrels, bottles and boats two degrees to and fro about their own start, for ever. As a world-class script it
// ran on the sim peer alone: every floater's pose went out every 2 s (scriptfx.lua POSE_MAX_WAIT_S), so clients saw
// them jerk instead of rock, and the seven big Vivec and Molag Mar Underworks (75 to 84 each) asked for about 40
// poses a second of a cell's 20 (core/scriptfx.ts RATE): a gate or a sound there was refused with them. And each
// SetAtStart, at rest or not, was reported as a move of the object: 80 notes every 4 s in a queue of 20 a second.
// A script that only swings its own object about its start runs on every engine, and a SetAtStart that moves
// nothing is not reported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ScriptFx } from '../src/core/scriptfx';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';
// @ts-expect-error plain ESM tool, no types
import { analyzeScript, isSwing } from '../tools/scan-quests.mjs';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr, sub } from '../tools/esm-reader.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MW = process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');
const TOOL = fileURLToPath(new URL('../tools/scan-quests.mjs', import.meta.url));
const ESMS = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const skipRetail = ESMS.every((f) => existsSync(join(MW, f))) ? false : 'retail data absent';
const TRANSFORM = join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'transformationextensions.cpp');

const swing = (body: string, onActor = false) => isSwing(analyzeScript(`Begin x\nfloat timer\n${body}\nEnd`, new Set(['gamehour'])), onActor) as boolean;

test('finding 702: which script only swings its object', () => {
  const BOB = 'if ( MenuMode == 0 )\nset timer to ( timer + GetSecondsPassed )\nif ( timer < 1 )\nRotate x, 2\nelse\nset timer to 0\nSetAtStart\nendif\nendif';
  assert.equal(swing(BOB), true);
  assert.equal(swing(BOB, true), false, 'an actor is the peer\'s');
  assert.equal(swing('Rotate z, 20'), false, 'never comes back to its start: engines would drift apart for good');
  assert.equal(swing(`if ( OnActivate == 1 )\nset timer to 1\nendif\n${BOB}`), false, 'a gate somebody opens is shared');
  assert.equal(swing(`${BOB}\nMove z, 5`), false, 'goes somewhere');
  assert.equal(swing(`${BOB}\nif ( GameHour > 6 )\nDisable\nendif`), false, 'does more');
  assert.equal(swing(BOB.replace('Rotate x, 2', '"other"->Rotate x, 2')), false, 'turns another object');
});

test('finding 702 on retail: no cell\'s restless objects ask for more poses than the cell may send', { skip: skipRetail }, () => {
  const out = tmpDir('floaters-');
  execFileSync('node', [TOOL, '--out-dir', out, ...ESMS.map((f) => join(MW, f))], { stdio: 'ignore' });
  const c = JSON.parse(readFileSync(join(out, 'script-classes.json'), 'utf8')) as Record<string, { run: string; why: string[]; attachedTo: string[]; analysis: { refWrites: string[]; onActivate: boolean } }>;
  assert.deepEqual([c.float?.run, c.float?.why], ['both', ['swing']]);
  for (const id of ['bardoor', 'arkn_doors', 'dagoth_doors', 'shishi_door']) assert.equal(c[id]?.run, 'world', id);
  // Every placed object whose peer script turns or moves it with nobody asking: one pose each 2 s.
  const restless = new Set(Object.values(c).filter((e) => e.run === 'world' && !e.analysis.onActivate
    && e.analysis.refWrites.some((w) => /^(rotate|move|setangle|setpos|setatstart)/.test(w))).flatMap((e) => e.attachedTo));
  const perCell = new Map<string, number>();
  for (const f of ESMS) for (const r of readRecords(join(MW, f))) {
    if (r.type !== 'CELL') continue;
    const cell = zstr(sub(r, 'NAME')) as string;
    if (!cell) continue;
    let inRef = false;
    for (const [k, b] of r.subs as [string, Buffer][]) {
      if (k === 'FRMR') inRef = true;
      else if (k === 'NAME' && inRef && restless.has((zstr(b) as string).toLowerCase())) perCell.set(cell, (perCell.get(cell) ?? 0) + 1);
    }
  }
  const over = [...perCell].filter(([, n]) => n / 2 > ScriptFx.RATE).map(([cell, n]) => `${cell}: ${n / 2}/s`);
  assert.deepEqual(over, []);
});

test('finding 702: a SetAtStart that moved nothing is not reported', { skip: existsSync(TRANSFORM) ? false : 'openmw/ is not in this build context' }, () => {
  const src = readFileSync(TRANSFORM, 'utf8');
  const at = src.indexOf('class OpSetAtStart');
  const op = src.slice(at, src.indexOf('class OpMove ', at));
  srcMatch(op, /const ESM::Position before = ptr\.getRefData\(\)\.getPosition\(\);/);
  srcMatch(op, /if \(!sameRestingPlace\(before, moved\)\)\s+noteMoveEffect\(moved, effectCell\);/);
});
