// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1240 (?flamebreath=1): a flame moves with its lamp. The numbers of webclamps.hpp and the line of objects.frag run here on the host;
// that the engine puts them where they belong is read from its source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { glslCut, hasGpp, runGlsl } from './glslhost';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
const TREES = [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']];
const engine = { skip: existsSync(join(ROOT, 'openmw', 'files', 'shaders')) ? false as const : 'openmw/ is not part of the server image' };
const host = { skip: engine.skip || (hasGpp ? false as const : 'no host g++') };
const LINE = /\n    (gl_FragData\[0\]\.xyz \*= 1\.0 \+ flameBreath;)\n/;

test('OT3-1240: a tenth from the darkest lamp to the brightest, around what the flame is today', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'flamebreath-'));
  try {
    writeFileSync(join(dir, 't.cpp'), `#include "${join(ROOT, 'openmw', 'components', 'sceneutil', 'webclamps.hpp')}"\n#include <cstdio>\nint main() { for (float b : { 0.25f, 0.4f, 0.625f, 0.8f, 1.f, 3.f, -1.f }) std::printf("%.5f ", SceneUtil::WebClamps::flameBreath(b)); }\n`);
    execFileSync('g++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', join(dir, 't.cpp'), '-o', join(dir, 't')]);
    assert.deepEqual(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split(' ').map(Number), [-0.05, -0.03, 0, 0.02333, 0.05, 0.05, -0.05], 'and no more than that after a long frame');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-1240: the shader: with 0 every colour is the same to the bit, else brighter or darker and no other hue, also on a flame that glows', host, () => {
  for (const t of TREES) {
    const frag = read(...t, 'compatibility', 'objects.frag'), line = LINE.exec(frag)?.[1]?.replace('gl_FragData[0].xyz', 'c').replace(/1\.0/, '1.0f');
    assert.ok(line, 'the line is there');
    const out = runGlsl(`float webDayCap = 0.0; float flameBreath = 0.0;\n#define ADDITIVE_BLENDING\n${glslCut(frag, 'vec3 glowPaint(', 'glowPaint')}`, `
      int off = 0; for (int i = 0; i < 4096; ++i) { vec3 a(i / 977.f, i / 3001.f, i / 13.f), c = a; ${line} off += c.x != a.x || c.y != a.y || c.z != a.z; }
      printf("%d\\n", off);
      for (float cap : { 0.f, 4.3f }) for (float b : { -0.05f, 0.f, 0.05f }) { webDayCap = cap; flameBreath = b; vec3 c = glowPaint(vec3(0.8f, 0.4f, 0.1f)); ${line} printf("%.6f %.6f\\n", c.x, c.y / c.x); }`);
    assert.equal(out[0], '0', 'off is off');
    const rows = out.slice(1).map((l) => l.split(' ').map(Number));
    for (const [low, mean, high] of [rows.slice(0, 3), rows.slice(3)]) {
      assert.ok(Math.abs(high![0]! / low![0]! - 1.05 / 0.95) < 1e-4, `${low} ${high}`);
      for (const r of [low!, high!]) assert.ok(Math.abs(r[1]! - mean![1]!) < 1e-5, 'the same hue');
    }
  }
});

test('OT3-1240: only flames have it, each lamp its own, and only a lamp that moves', engine, () => {
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb flame breath = false\n/);
  for (const t of TREES) {
    const f = read(...t, 'compatibility', 'objects.frag');
    srcMatch(f, /\nuniform float flameBreath;/);
    assert.ok(f.search(LINE) > f.indexOf('= glowPaint(gl_FragData') && f.search(LINE) < f.indexOf('applyFogAtPos(gl_FragData[0]'), 'on the lit colour, before the fog');
  }
  const su = (f: string): string => read('openmw', 'components', 'sceneutil', f), util = su('lightutil.cpp'), ctrl = su('lightcontroller.cpp');
  srcMatch(read('openmw', 'components', 'nifosg', 'nifloader.cpp'), /WebClamps::isFlame\([^{]*\{\s*partsys->getOrCreateUserDataContainer\(\)->addDescription\("flame"\);/, 'the loader marks a flame, not its smoke');
  srcMatch(util, /if \(controller == nullptr \|\| !controller->moves\(\)\)\s*return;/);
  srcMatch(util, /if \(Settings::shaders\(\)\.mWebFlameBreath\)\s*breatheWithLamp\(\*node, \*lightSource\);/);
  const hang = util.slice(util.indexOf('void breatheWithLamp('), util.indexOf('controller->setBreath(breath);'));
  srcMatch(hang, /new osg::StateSet\(\*shared, osg::CopyOp::SHALLOW_COPY\) : new osg::StateSet;\s*own->addUniform\(breath\);\s*flame->setStateSet\(own\);/, 'a state set of its own: the model\'s is shared by every copy');
  srcNoMatch(hang, /replaceChild|addChild|new osg::Group/, 'a flame keeps its parent: with a node in between, its first particles stand at the origin of the world (InitWorldSpaceParticlesCallback)');
  srcMatch(ctrl, /mBreath->set\(WebClamps::flameBreath\(mBrightness\)\);\s*const float result = mBrightness \* node->getActorFade\(\);/, 'the same number the light gets in the same frame');
  for (const f of ['renderingmanager.cpp', 'characterpreview.cpp']) srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', f), /new osg::Uniform\("flameBreath", 0\.f\)/, f);
});
