// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3770 (?snoweye=1): the eye (eyeadapt.omwfx) does not close over white ground or a clear sky. The engine's own edge
// (webscene.hpp eyeHigh) is compiled for the host and put into the pass's rule. The means below are counted from the retail
// land, its textures and Morrowind.ini's weathers, not measured in the game: the pictures are the proof (outdoor-looks.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bootPage } from './outdoorpage';
import { srcMatch } from './srcassert';

const REPO = join(import.meta.dirname, '..', '..'), MW = join(REPO, 'openmw', 'apps', 'openmw', 'mwrender');
const opts = existsSync(MW) && existsSync(join(REPO, 'play', 'index.html')) ? {} : { skip: 'openmw/ and play/ are not part of the server image' };
const shader = (): string => readFileSync(join(REPO, 'openmw', 'files', 'data', 'shaders', 'eyeadapt.omwfx'), 'utf8');
const def = (name: string): number => Number(new RegExp(`uniform_float ${name} \\{\\s*default = ([0-9.]+);`).exec(shader())![1]);

/** eyeHigh of the engine, [off, on]; null without a host compiler. */
function edges(): [number, number] | null {
  const dir = mkdtempSync(join(tmpdir(), 'snoweye-'));
  try {
    writeFileSync(join(dir, 'f.cpp'), `#include "${join(MW, 'webscene.hpp')}"\n#include <cstdio>\nint main(){ std::printf("%.6f %.6f\\n", MWRender::WebScene::eyeHigh(false), MWRender::WebScene::eyeHigh(true)); }\n`);
    const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-o', join(dir, 'f'), join(dir, 'f.cpp')], { encoding: 'utf8' });
    if (cc.error) return null;
    assert.equal(cc.status, 0, cc.stderr);
    const [off, on] = spawnSync(join(dir, 'f'), { encoding: 'utf8' }).stdout.trim().split(' ').map(Number);
    return [off!, on!];
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('open snow at noon and a clear sky are left alone; clouds and lightning still close the eye, less; the dark side is the same', opts, (t) => {
  const e = edges();
  if (!e) return t.skip('no host C++ compiler');
  const [off, on] = e, low = def('uLow'), darken = def('uDarken');
  assert.ok(Math.abs(off - def('uHigh')) < 1e-6, 'off is the pass\'s own edge: nothing changes');
  // lumadapt of eyeadapt.omwfx: how far a picture of this mean brightness is dimmed or brightened, in stops
  const stops = (mean: number, high: number): number => Math.max(-darken, Math.min(def('uBrighten'), mean < low ? Math.log2(low / mean) : mean > high ? Math.log2(high / mean) : 0));
  for (const [what, mean, was] of [['open snow at noon, the middle one', 0.66, -0.5], ['looking up at a clear sky', 0.69, -0.6]] as const) {
    assert.ok(stops(mean, off) < was, `${what}: ${stops(mean, off)} today`);
    assert.equal(stops(mean, on), 0, what);
  }
  assert.ok(stops(0.79, off) < -0.8 && stops(0.79, on) > -0.1, 'the brightest snow of the Moesring Mountains');
  assert.ok(stops(0.91, off) === -1 && stops(0.91, on) < -0.2 && stops(0.91, on) > -0.35, 'a sky white with clouds');
  assert.ok(stops(1.2, on) < -0.6, 'lightning');
  for (const mean of [0.01, 0.05, 0.08, 0.2, 0.45]) assert.equal(stops(mean, on), stops(mean, off), `${mean}: an ordinary or a dark picture`);
});

test('the engine gives the pass the edge; off by default, by request on medium and high; the shader is the one there was', opts, () => {
  const pp = readFileSync(join(MW, 'postprocessor.cpp'), 'utf8');
  srcMatch(pp, /sEyeAdaptationTechnique\)\s*\{[^}]*setUniform\(technique, "uHigh", WebScene::eyeHigh\(Settings::postProcessing\(\)\.mWebSnowEye\.get\(\)\)\);/);
  assert.match(shader(), /uniform_float uHigh \{[^}]*static = false;/, 'a uniform, not a constant: the engine can set it');
  assert.match(readFileSync(join(REPO, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web snow eye = false$/m);
  for (const tier of ['low', 'mid', 'high'])
    assert.deepEqual(['', '&snoweye=1'].map((q) => bootPage(`?stream&tier=${tier}${q}`).cfg.get('Post Processing/web snow eye')), [undefined, 'true'], tier);
});
