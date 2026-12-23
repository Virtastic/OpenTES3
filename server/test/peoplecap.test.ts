// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2871 (?peoplecap=1): indoors a held torch does not burn out its holder. The engine's own functions
// (sceneutil/webclamps.hpp) are compiled for the host; the rest pins where the uniform goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const opts = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(OMW, ...p), 'utf8');

/** Prints of `body` with webclamps.hpp; null without a host compiler. */
function host(body: string): number[] | null {
  const dir = mkdtempSync(join(tmpdir(), 'peoplecap-'));
  try {
    writeFileSync(join(dir, 'f.cpp'), `#include "${join(OMW, 'components', 'sceneutil', 'webclamps.hpp')}"\n#include <cstdio>\nusing namespace SceneUtil::WebClamps;\nint main(){ ${body} }\n`);
    const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-o', join(dir, 'f'), join(dir, 'f.cpp')], { encoding: 'utf8' });
    if (cc.error) return null;
    assert.equal(cc.status, 0, cc.stderr);
    return spawnSync(join(dir, 'f'), [], { encoding: 'utf8' }).stdout.trim().split(/\s+/).map(Number);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('people have the lamps\' roll-off in every place, and outdoors what the place has', opts, (t) => {
  const got = host('for (float s : { 0.f, 1.f, 2.f }) std::printf("%g ", actorCapLevel(s));');
  if (!got) return t.skip('no host C++ compiler');
  assert.deepEqual(got, [1, 1, 2]);
});

test('a torch in the hand: over full light without it, never above with it; a lamp across the room is as good as unchanged', opts, (t) => {
  // The torches and lanterns one can carry: radius 256, red 245/255, dimmed to 0.625 on average by the flicker, 3/radius falloff.
  const base = 0.25, lamp = (d: number) => (245 / 255) * 0.625 / ((3 / 256) * d), at = [17, 25, 30, 250];
  const got = host(at.map((d) => `std::printf("%.5f ", dayCapPoint(${lamp(d)}f, ${base}f));`).join(' '));
  if (!got) return t.skip('no host C++ compiler');
  for (const i of [0, 1, 2]) {
    assert.ok(base + lamp(at[i]!) > 1.9, `${at[i]} units: ${base + lamp(at[i]!)}`);
    assert.ok(base + got[i]! <= 1.0001 && base + got[i]! > 0.9, `${at[i]} units: still lit by fire, ${base + got[i]!}`);
  }
  assert.ok(lamp(250) - got[3]! < 0.03, `${lamp(250)} -> ${got[3]}`);
});

test('one uniform on what each body stands on in the world, off by default, and it follows the scene\'s', opts, () => {
  const lm = read('components', 'sceneutil', 'lightmanager.cpp'), rm = read('apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(lm, /new osg::Uniform\("webDayCap", WebClamps::actorCapLevel\(0\.f\)\)/);
  // Off: not even an empty state set. A body with one of its own no longer shares a branch of the draw graph with others in the same armour.
  srcMatch(lm, /void capActorLight\(\[\[maybe_unused\]\] osg::Node& body\)\s*\{\s*#ifdef __EMSCRIPTEN__\s*if \(Settings::shaders\(\)\.mWebPeopleCap\)\s*body\.getOrCreateStateSet\(\)->addUniform\(actorLightCap\(\)\);/);
  srcMatch(rm, /void RenderingManager::setWebDayCap\(float level\)[\s\S]{0,260}SceneUtil::setActorLightCap\(level\);/);
  srcMatch(rm, /mSceneRoot->addChild\(mPlayerNode\);\s*SceneUtil::capActorLight\(\*mPlayerNode\);/);
  const objects = read('apps', 'openmw', 'mwrender', 'objects.cpp');
  for (const fn of ['insertCreature', 'insertNPC'])
    srcMatch(objects, new RegExp(`void Objects::${fn}\\([\\s\\S]{0,260}SceneUtil::capActorLight\\(\\*ptr\\.getRefData\\(\\)\\.getBaseNode\\(\\)\\);`));
  srcMatch(read('files', 'settings-default.cfg'), /\nweb people cap = false\n/);
});
