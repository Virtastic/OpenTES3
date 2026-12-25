// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2246 (finding 715): ShadowsBin draws every opaque caster under one state (mNoTestStateSet below the scene root), so
// what the casting shader reads must be answered above it: a name left out keeps what another caster put
// in the program, and WebGPU keeps no draw that reads such a value (osg_wgpu_bridge.cpp completeKeep, wgpu_scene.cpp
// recordKeptTextures). openmw/ is not in the peer image's server/ copy: the test skips there.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const UTIL = join(ROOT, 'openmw', 'components', 'sceneutil');
const SHADERS = join(ROOT, 'openmw', 'files', 'shaders', 'compatibility');
const opts = existsSync(UTIL) && existsSync(SHADERS) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string): string => (existsSync(p) ? readFileSync(p, 'utf8') : '');

/** What a web build of the shader asks the state for: its uniforms, and the whole material once it reads any of it. */
function asked(src: string): string[] {
  const names = [...src.matchAll(/^\s*uniform\s+\w+\s+(\w+)\s*(?:=[^;]*)?;/gm)].map((m) => m[1]!);
  if (/gl_FrontMaterial\b/.test(src))
    names.push(...['emission', 'ambient', 'diffuse', 'specular', 'shininess'].map((m) => `osg_FrontMaterial_${m}`));
  return names;
}
const given = (src: string): string[] => [...src.matchAll(/addUniform\(new osg::Uniform\("(\w+)"/g)].map((m) => m[1]!);

test('OT3-2246: the state every shadow caster is drawn under answers all the casting shader reads', opts, () => {
  const names = [...new Set(['shadowcasting.vert', 'shadowcasting.frag'].flatMap((f) => asked(read(join(SHADERS, f)))))];
  assert.ok(names.includes('diffuseMap') && names.includes('colorMode') && names.includes('osg_FrontMaterial_diffuse'), names.join(' '));
  const technique = read(join(UTIL, 'mwshadowtechnique.cpp'));
  const start = technique.indexOf('_shadowCastingStateSet = new osg::StateSet;');
  const casting = technique.slice(start, technique.indexOf('\n}\n', start));
  const answered = new Set([
    ...given(casting),
    ...(/addShadowCasterUniforms\(\*_shadowCastingStateSet\);/.test(casting) ? given(read(join(UTIL, 'shadowcasteruniforms.hpp')).replace(/stateset\./g, '')) : []),
    ...given(read(join(UTIL, 'stateupdater.cpp')).replace(/stateset->/g, '')), // at the root of everything drawn
  ]);
  assert.deepEqual(names.filter((n) => !answered.has(n)), [], 'names no value is given');
});

test('OT3-2246: an opaque caster stays opaque, and an object\'s own values win over the defaults', opts, () => {
  const bin = read(join(UTIL, 'shadowsbin.cpp'));
  srcMatch(bin, /mNoTestStateSet->addUniform\(new osg::Uniform\("useDiffuseMapForShadowAlpha", false\)\);\s*mNoTestStateSet->addUniform\(new osg::Uniform\("alphaTestShadows", false\)\);/);
  const helper = read(join(UTIL, 'shadowcasteruniforms.hpp'));
  assert.ok(helper, 'shadowcasteruniforms.hpp');
  assert.ok(!/osg::StateAttribute::(OVERRIDE|PROTECTED)/.test(helper), 'no default overrides an object\'s value');
  srcMatch(helper, /"diffuseMap", 0\)/); // the unit of the caster state's own white texture
  srcMatch(helper, /"osg_FrontMaterial_diffuse", osg::Vec4f\([\d.f]+, [\d.f]+, [\d.f]+, 1\.f\)\)/); // opaque
});
