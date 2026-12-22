// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2529: adjustments.omwfx, drawn on the CPU. The brightness lift thins every colour; with `web day colour` it keeps
// their strength, and a clear noon's sky lands on the original's own colour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { effectDefaults, renderEffect, type Camera } from './fxrender';

const ROOT = join(import.meta.dirname, '..', '..'), FX = 'data/shaders/adjustments.omwfx';
const A = join(ROOT, 'openmw', 'files', FX), B = join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders', 'adjustments.omwfx');
const opts = { skip: existsSync(A) && existsSync(B) ? false : 'no engine tree (the peer image build)' };
const camera: Camera = { eye: [0, 0, 100], at: [0, 100, 100], width: 64, height: 64, fovY: 60, near: 1, far: 7168 };
const c8 = (...c: number[]) => c.map((x) => x / 255);
const strength = (c: number[]) => 1 - Math.min(...c) / Math.max(...c);

// The scene's colour in, the screen's out (0..255), at a clear noon's light.
async function shown(c: number[], day: boolean, film: boolean, gamma = 1.2): Promise<number[] | null> {
  const scene = `void scene(vec2 at, out vec4 color, out float depth) { color = vec4(${c.map((x) => x.toFixed(5)).join(',')}, 1.0); depth = 0.0; }`;
  const shot = await renderEffect('adjustments.omwfx', { main: {} }, camera, scene, { ...effectDefaults(readFileSync(A, 'utf8')),
    omw_sunColor: [...c8(222, 219, 207), 1], omw_ambientColor: [...c8(137, 140, 160), 1],
    uGamma: gamma, uFilmic: film ? 1 : 0, uKeepColour: day ? 1 : 0, uKeyStrength: day ? 0.1 : 0.3 }, [[0.5, 0.5]]);
  return shot && shot.after[0]!.slice(0, 3).map((x) => x * 255);
}

test('the lift keeps the strength of a colour and its brightest channel; off, everything is as it was', opts, async (t) => {
  const moss = c8(47, 45, 26), was = await shown(moss, false, false);
  if (!was) return t.skip('no software GLES here');
  const now = (await shown(moss, true, false))!;
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(was[i]! - 255 * moss[i]! ** (1 / 1.2)) < 1, `off: ${was}`);
  assert.ok(strength(was) < strength(moss) - 0.04, `each channel by itself: ${was}`);
  assert.ok(Math.abs(strength(now) - strength(moss)) < 0.01 && Math.abs(now[0]! - was[0]!) < 1, `kept: ${now}`);
  const black = (await shown([0, 0, 0], true, false))!;
  assert.ok(Math.max(...black) < 1, `black stays black: ${black}`);
  const same = (await shown(moss, true, false, 1))!;
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(same[i]! - 255 * moss[i]!) < 1, `brightness 1.0: nothing to keep: ${same}`);
});

test('a clear noon\'s sky on the float scene: greyer than the original as it is, its own colour with the switch; snow keeps its steps', opts, async (t) => {
  const sky = c8(126, 168, 232), was = await shown(sky, false, true);
  if (!was) return t.skip('no software GLES here');
  const now = (await shown(sky, true, true))!, off = (c: number[]) => Math.max(...c.map((x, i) => Math.abs(x - 255 * sky[i]!)));
  assert.ok(off(was) > 12 && off(now) < 6, `was ${was.map(Math.round)}, now ${now.map(Math.round)}`);
  const snow = (await shown([1.1, 1.1, 1.1], true, true))!, sun = (await shown([1.3, 1.3, 1.3], true, true))!;
  assert.ok(sun[0]! - snow[0]! > 3.5 && sun[0]! < 255, `snow ${snow[0]} and ${sun[0]}`);
});

test('the engine sets both from one setting, off by default; both shader copies agree', opts, () => {
  assert.equal(readFileSync(A, 'utf8').replace(/^\/\/.*\n/gm, ''), readFileSync(B, 'utf8').replace(/^\/\/.*\n/gm, ''));
  const cpp = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp'), 'utf8');
  srcMatch(cpp, /setUniform\(technique, "uKeepColour", dayColour \? 1\.0f : 0\.0f\);\s*setUniform\(technique, "uKeyStrength", WebScene::keyStrength\(dayColour\)\);/);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'webscene.hpp'), 'utf8'), /return dayColour \? 0\.1f : 0\.3f;/);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web day colour = false$/m);
});
