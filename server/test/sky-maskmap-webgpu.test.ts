// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1788: live WebGPU sessions logged "textures missing maskMap" (missingTextures=12) every
// second. maskMap is sky.frag's moon-circle sampler, active in every sky draw (one program, a
// `pass` uniform) but bound only by the moon (MoonUpdater, unit 1): clouds and the night
// atmosphere sampled an imageless 0x0 texture there. The web build binds a 1x1 default on the sky
// root's unit 1 (no OVERRIDE, so the moon's own wins) with maskMap = 1.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const skyPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');
const skyutilPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'skyutil.cpp');
const fragPath = join(root, 'openmw', 'files', 'shaders', 'compatibility', 'sky.frag');
const opts = existsSync(skyPath) && existsSync(fragPath) ? {} : { skip: 'openmw/ is not part of the server image' };

test('OT3-1788: sky.frag reads maskMap only in the moon pass, and only the moon binds it', opts, () => {
  const frag = readFileSync(fragPath, 'utf8');
  assert.match(frag, /uniform sampler2D maskMap;/);
  const uses = frag.split('\n').filter((l) => /texture2D\(maskMap/.test(l));
  assert.equal(uses.length, 1, 'one read of maskMap (paintMoon)');
  const util = readFileSync(skyutilPath, 'utf8');
  assert.match(util, /setTextureAttribute\(1, mCircleTex\);/);
  assert.match(util, /new osg::Uniform\("maskMap", 1\)/);
});

test('OT3-1788: the web sky root binds a default texture on unit 1 with maskMap = 1, without OVERRIDE', opts, () => {
  const sky = readFileSync(skyPath, 'utf8');
  const i = sky.indexOf('omw-sky-maskmap-default');
  assert.ok(i > 0, 'sky.cpp names the maskMap default texture');
  const block = sky.slice(sky.lastIndexOf('#ifdef __EMSCRIPTEN__', i), sky.indexOf('#endif', i));
  assert.match(block, /allocateImage\(1, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE\)/, 'a real 1x1 image (WebGPU uploads it)');
  assert.match(block, /mEarlyRenderBinRoot->getOrCreateStateSet\(\)->setTextureAttribute\(1, maskDefault\);/,
    'unit 1 on the sky root, no OVERRIDE: the moon stateset still wins');
  assert.match(block, /addUniform\(new osg::Uniform\("maskMap", 1\)\)/);
  assert.doesNotMatch(block, /StateAttribute::OVERRIDE/);
});

test('OT3-3486: the sky root answers every name the sky shader asks for, so that no sky draw depends on the one before it', opts, () => {
  const read = (f: string) => readFileSync(join(root, 'openmw', 'files', 'shaders', 'compatibility', f), 'utf8');
  const src = read('sky.vert') + read('sky.frag');
  const names = [...new Set([...src.matchAll(/^uniform\s+\w+\s+(\w+);/gm)].map((m) => m[1]!))];
  if (/gl_TextureMatrix\[0\]/.test(src)) names.push('osg_TextureMatrix0');
  for (const n of ['pass', 'diffuseMap', 'opacity', 'skyMaterialDiffuse', 'osg_TextureMatrix0']) assert.ok(names.includes(n), n);
  const sky = readFileSync(skyPath, 'utf8'), from = sky.indexOf('void SkyManager::create()');
  const create = sky.slice(from, sky.indexOf('void SkyManager::createRain()', from));
  const given = new Set([...create.matchAll(/(?:mEarlyRenderBinRoot->getOrCreateStateSet\(\)|\bsky)->addUniform\(new osg::Uniform\("(\w+)"/g)].map((m) => m[1]!));
  assert.match(create, /osg::StateSet\* sky = mEarlyRenderBinRoot->getOrCreateStateSet\(\);/);
  given.add('osg_ViewMatrix').add('osg_ViewMatrixInverse'); // OSG's own, at the head of every frame's state (OT3-1209)
  assert.deepEqual(names.filter((n) => !given.has(n)), [], 'names an earlier sky draw answers');
  // diffuseMap has an answer now: with nothing on its unit WebGPU would count a missing texture for the dome
  assert.match(create, /sky->setTextureAttribute\(0, maskDefault\);/);
});

test('OT3-3486: the engine names, once each, the values that keep a draw from being kept', opts, (t) => {
  const p = join(root, 'wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  if (!existsSync(p)) return t.skip('wasm-build/ is not in this build context');
  assert.match(readFileSync(p, 'utf8'), /if \(!top \|\| level < 0\)\s*\{\s*noteUnanswered\(s\.name\);/);
});
