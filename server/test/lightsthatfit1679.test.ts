// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1679: Options, "max lights" goes to 64. That is 256 uniform vectors, and WebGL2 promises 224 for a
// fragment shader: on a machine with no more than that nothing that is lit links. The engine keeps the lights to
// what fits. Runs the engine's own header. openmw/ is not in the peer image's server/ copy: the test skips there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..', 'openmw');
const HPP = join(ROOT, 'components', 'sceneutil', 'webclamps.hpp');
const opts = existsSync(HPP) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');

/** [vertex vectors, fragment vectors] -> lights, from the header itself; null without a compiler. */
function fit(limits: [number, number][]): number[] | null {
  const dir = mkdtempSync(join(tmpdir(), 'lights-'));
  try {
    writeFileSync(join(dir, 'm.cpp'), `#include "${HPP}"\n#include <cstdio>\nint main(){int v,f;while(std::scanf("%d %d",&v,&f)==2)std::printf("%d\\n",SceneUtil::WebClamps::lightsThatFit(v,f));}\n`);
    const cc = spawnSync('g++', ['-std=c++20', '-o', join(dir, 'm'), join(dir, 'm.cpp')], { encoding: 'utf8' });
    if (cc.error) return null;
    assert.equal(cc.status, 0, cc.stderr.slice(0, 800));
    return spawnSync(join(dir, 'm'), { input: limits.map((l) => l.join(' ')).join('\n'), encoding: 'utf8' }).stdout.trim().split('\n').map(Number);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('1679: the lights fit beside what else a shader holds, on the least WebGL2 allows', opts, (t) => {
  const got = fit([[256, 224], [1024, 224], [256, 1024], [1024, 1024], [4096, 4096], [0, 0]]);
  if (!got) return t.skip('no g++');
  // counted over every shader of the release: 51 vectors besides the lights in objects.vert, 57 in objects.frag
  assert.ok(got[0]! * 4 + 57 <= 224 && got[0]! * 4 + 51 <= 256, `${got[0]} lights on the minimum`);
  assert.ok(got[0]! >= 32, "the page's 32, the only number WebGPU has shaders for, is never cut");
  assert.deepEqual(got.slice(1), [40, 48, 64, 64, 64], 'a desktop keeps all 64');
});

test('1679: the engine asks the machine before the first light manager, and every way to set the number is held to it', opts, () => {
  const engine = read('apps', 'openmw', 'engine.cpp');
  srcMatch(engine, /glGetIntegerv\(0x8DFB, &vertexVectors\);\s*glGetIntegerv\(0x8DFD, &fragmentVectors\);\s*SceneUtil::LightManager::setLightsThatFit\(\s*SceneUtil::WebClamps::lightsThatFit\(vertexVectors, fragmentVectors\)\);/, 'asked');
  const lm = read('components', 'sceneutil', 'lightmanager.cpp');
  srcMatch(lm, /mMaxLights = std::min\(value, sLightsThatFit\);/, 'held');
  assert.equal(lm.match(/\bmMaxLights = /g)?.length, 1, 'set in one place');
});
