// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1801 (coverage gap 7): a scene program whose exact WGSL modules the bake lacks draws with the
// nearest baked key of the same template pair and global define set instead of drawing nothing.
// The chooser (FallbackIndex, fallbackDefineSets) is host-tested by scene_logic_test.cpp
// (webgpu-logic.test.ts compiles it); the device code, the bridge and the engine tag only build in an
// OMW_WEBGPU=1 bake, so these guards read their source. Skips when wasm-build/ or openmw/ is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const SM = join(ROOT, 'openmw', 'components', 'shader', 'shadermanager.cpp');
const opts = existsSync(join(DIR, 'wgpu_scene.cpp')) && existsSync(SM) ? {} : { skip: 'wasm-build/ or openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(DIR, p), 'utf8');

test('OT3-1801: ShaderManager tags each web shader with its permutation key; the bridge reads it for unvaried shaders', opts, () => {
  const sm = readFileSync(SM, 'utf8');
  srcMatch(sm, /#ifdef __EMSCRIPTEN__[\s\S]{0,400}shader->setUserValue\("omwKey", key\);/);
  const br = read('osg/osg_wgpu_bridge.cpp');
  srcMatch(br, /if \(defineStr\.empty\(\)\)\s*sh->getUserValue\("omwKey", info\.key\);/);
  srcMatch(br, /s\.key = info\.key;/);
});

test('OT3-1801: a draw miss tries the nearest key before skipping; missingModules counts true misses only', opts, () => {
  const sc = read('wgpu_scene.cpp');
  srcMatch(sc, /auto fb = I\.fallbackPair\(draw\.vertex, draw\.fragment, clipHw\);\s*if \(!fb\.first\)\s*\{\s*\+\+I\.stats\.missingModules;\s*return skip\(\);\s*\}\s*\+\+I\.stats\.fallbackDraws;/);
  // the miss line the page turns into a WebGL2 reload (OT3-1787) is printed only when no fallback exists
  srcMatch(sc, /if \(!out\.first\)\s*\{\s*if \(!moduleFor\(v, clipDistances, true\)\)\s*logMiss\(v\);/);
  srcMatch(sc, /logOnce\("fallback:" \+ std::string\(f\.key\),\s*"\[gpu\] wgsl fallback: "/);
  srcMatch(sc, /readFile\(wgslRoot \+ "\/fallback\.idx", text\)/);
  srcMatch(sc, /I\.fallbackByPair\.erase\(it\)/); // forgetObject: a new shader may come back at a freed address
  const page = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  srcMatch(page, /\/\^\\\[gpu\\\] wgsl miss: \(\\S\*\) \(\[0-9a-f\]\{16\}\)\\b\//);
});

test('OT3-1801: the corpus carries [set, hash, key] and the bake writes the translated ones to fallback.idx', opts, async () => {
  const bake = await import(join(DIR, 'wgsl-bake.mjs'));
  const text = bake.fallbackIndexText([[0, 'aaaaaaaaaaaaaaaa', 'compatibility/objects.vert|x=1'], [1, 'bbbbbbbbbbbbbbbb', 'compatibility/objects.vert|x=1'],
    [0, 'aaaaaaaaaaaaaaaa', 'compatibility/objects.vert|x=1']], [{ hash: 'aaaaaaaaaaaaaaaa' }]);
  assert.equal(text, '0\taaaaaaaaaaaaaaaa\tcompatibility/objects.vert|x=1\n');
  assert.equal(bake.fallbackIndexText([], []), '');
  srcMatch(read('permutations.mjs'), /if \(!osgDefines\) keyIndex\.push\(\[set, hash, key\]\);/);
});
