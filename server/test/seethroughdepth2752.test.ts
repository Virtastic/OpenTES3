// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2752: see-through bodies stay out of the depth of the screen effects when less than half of them is there, as in
// desktop OpenMW. The rule (mwrender/animation.cpp keepOutOfDepth) runs here as it is, on stand-ins for OSG's classes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasGpp } from './glslhost';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const RENDER = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender');
const engine = existsSync(RENDER) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = existsSync(RENDER) && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' };
const read = (f: string): string => readFileSync(join(RENDER, f), 'utf8');

const STANDINS = String.raw`
#include <cstdio>
#include <initializer_list>
namespace osg {
  struct StateAttribute { enum { DEPTH = 7, ON = 1, OVERRIDE = 2 }; };
  struct Depth { enum Function { LEQUAL }; bool write = true; };
  template <class T> struct ref_ptr { T* p; ref_ptr(T* q) : p(q) {} operator T*() const { return p; } };
  struct StateSet { Depth* depth = nullptr; int flags = 0, sets = 0;
    Depth* getAttribute(int) { return depth; }
    void setAttribute(Depth* d, int f) { depth = d; flags = f; ++sets; }
    void removeAttribute(int) { depth = nullptr; ++sets; } };
}
namespace SceneUtil { struct AutoDepth : osg::Depth { AutoDepth(osg::Depth::Function, double, double, bool w) { write = w; } }; }
`;

test('a body writes depth from half solid up, and none below; back again when it is solid; own arms always do', host, () => {
  const src = read('animation.cpp'), at = src.indexOf('static void keepOutOfDepth('), end = src.indexOf('\n        }\n', at);
  assert.ok(at > 0 && end > at, 'the rule is there');
  const dir = tmpDir('omw-seethrough-'), cpp = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(cpp, `${STANDINS}\n${src.slice(at, end)}\n}\nint main() {
    osg::StateSet s; for (float a : { 1.f, .75f, .51f, .5f, .49f, .25f, .05f, .05f, .49f, .5f, 1.f }) { keepOutOfDepth(s, a, false);
      std::printf("%g:%d/%d ", a, s.depth ? (int)s.depth->write : 1, s.depth ? s.flags : 0); }
    std::printf("%d | ", s.sets);
    for (bool arms : { true, false, true }) { keepOutOfDepth(s, .25f, arms); std::printf("%d", s.depth ? (int)s.depth->write : 1); } }`);
  execFileSync(process.env.CXX || 'g++', ['-std=c++20', '-o', exe, cpp]);
  assert.equal(execFileSync(exe, { encoding: 'utf8' }),
    '1:1/0 0.75:1/0 0.51:1/0 0.5:1/0 0.49:0/3 0.25:0/3 0.05:0/3 0.05:0/3 0.49:0/3 0.5:1/0 1:1/0 2 | 101', 'writes/flags (3: on, over the parts\' own), and set twice in all | own arms, a turn to third person and back');
});

test('it is asked every frame, and draws the line where desktop does', engine, () => {
  srcMatch(read('animation.cpp'), /void apply\(osg::StateSet\* stateset, osg::NodeVisitor\* nv\) override\s*\{[^}]*?setAlpha\(osg::Material::FRONT_AND_BACK, mAlpha\);[\s\S]{0,300}?keepOutOfDepth\(\*stateset, mAlpha, own && own->getBinNumber\(\) == RenderBin_FirstPerson\);\s*\}/);
  srcMatch(read('npcanimation.cpp'), /mObjectRoot->getOrCreateStateSet\(\)->setRenderBinDetails\(\s*RenderBin_FirstPerson, "DepthClear"/);
  srcMatch(read('animation.cpp'), /constexpr float solidEnough = 0\.5f;/);
  srcMatch(read('transparentpass.cpp'), /getDiffuse\(osg::Material::FRONT\)\.a\(\) < 0\.5\)\s*continue;/);
});
