// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3651 (?softrim=1): the game blends the leaves of its trees; here they are drawn cut out, so that they can be merged, and
// looked punched out of a sheet. Near the player the same shapes are drawn once more, blended, only where the leaf was cut
// away. The engine's own rules run on the host; the draw itself is held to what makes it cheap and keeps it off the leaf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), OMW = join(ROOT, 'openmw'), CXX = process.env.CXX || 'g++';
const engine = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(OMW) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');

function run(body: string): string[] {
  const dir = tmpDir('omw-softrim-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, `#include <cmath>\n#include <cstdio>\n#include "components/sceneutil/softrimrules.hpp"\nusing namespace SceneUtil::SoftRims;\nint main() {\n${body}\n}\n`);
  const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-I', OMW, '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const r = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, (r.stderr || '').slice(0, 500));
  return r.stdout.trim().split('\n');
}

test('the whole rim near by, none from 2,048 units on, and between them it only grows thinner, in small steps', host, () => {
  const [near, far, nan, back, jump, last] = run(`
    int back = 0; float jump = 0.f, was = threshold(0, 0.5f), last = 0.f;
    for (float d = 0.f; d < sReach; d += 1.f) { const int s = step(d); if (s < 0 || s >= sSteps) return 1;
      const float t = threshold(s, 0.5f); if (t < was) ++back; jump = std::max(jump, t - was); was = last = t; }
    std::printf("%d %d\\n%d %d\\n%d\\n%d\\n%.3f\\n%.3f\\n", step(0.f), step(sWhole), step(sReach), step(1e9f), step(std::nanf("")), back, jump, last);`);
  assert.equal(near, '0 0');
  assert.equal(far, '-1 -1');
  assert.equal(nan, '-1', 'a distance that is no number draws nothing');
  assert.equal(back, '0');
  assert.ok(Number(jump) < 0.5 / 7, `no step takes more than an eighth of the rim: ${jump}`);
  assert.ok(Number(last) > 0.4 && Number(last) < 0.5, `only a hair is left before it ends: ${last}`);
});

test('the rim ends where the leaf begins, whatever the leaf\'s cut, and only plants have one', host, () => {
  const [cuts, plants] = run(`
    for (float cut : { 1.f / 255.f, 64.f / 255.f, 128.f / 255.f, 160.f / 255.f }) for (int s = 0; s < sSteps; ++s)
      if (!(threshold(s, cut) <= cut)) return 1;
    std::printf("%d\\n", threshold(0, 0.5f) < 0.02f);
    std::printf("%d%d%d%d\\n", isPlant("meshes/f/flora_bc_tree_01.nif"), isPlant("flora_kelp_01.nif"), isPlant("meshes/x/ex_de_ship.nif"), isPlant("meshes/f/furn_flora_01.nif"));`);
  assert.equal(cuts, '1');
  assert.equal(plants, '1100');
});

test('only what a mesh fix cut out has a rim, by a shader the WebGPU bake has', engine, async () => {
  srcMatch(read('openmw/components/nif/meshfixes.cpp'), /void makeAlphaTested\([^{]*\{[^}]*mWasBlended = true;/, 'the mesh fix leaves its mark');
  srcMatch(read('openmw/components/nifosg/nifloader.cpp'), /if \(alphaprop->mWasBlended\)\s*node->getOrCreateStateSet\(\)->setUserValue\(Misc::OsgUserValues::sWasBlended, true\);/, 'the mark reaches the shape');
  const visitor = read('openmw/components/shader/shadervisitor.cpp');
  srcMatch(visitor, /if \(softRims && reqs\.mWasBlended && reqs\.mAlphaFunc == osg::AlphaFunc::GREATER && !reqs\.mAlphaBlend/, 'behind the switch, marked shapes only');
  srcMatch(visitor, /rimDefines = defineMap;\s*rimDefines\["alphaToCoverage"\] = "0";\s*rimDefines\["adjustCoverage"\] = "0";/, 'the leaf\'s own defines but for the two of a cut');
  const file = join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs');
  if (!existsSync(file)) return;
  const { materialDefines, permutations } = await import(file);
  const baked = new Set(permutations().filter((p: any) => p[0] === 'objects.frag').map((p: any) => JSON.stringify(Object.entries(p[1]).sort())));
  for (const maps of [{ diffuseMap: 0 }, { diffuseMap: 0, normalMap: 1 }, { diffuseMap: 0, normalMap: 1, specularMap: 2 }]) {
    const leaf = { maps, alphaFunc: 516, reconstructNormalZ: 'normalMap' in maps };
    const rim = { ...materialDefines(leaf), alphaToCoverage: '0', adjustCoverage: '0' };
    assert.deepEqual(rim, materialDefines({ ...leaf, alphaBlend: true }), 'the defines are those of a blended shape that is tested too');
    assert.ok(baked.has(JSON.stringify(Object.entries(rim).sort())), `baked: ${Object.keys(maps).join('+')}`);
  }
});

test('the rim is drawn after everything solid, refused where the leaf is, for the player\'s eye only, and nothing is uploaded twice', engine, () => {
  const rim = read('openmw/components/sceneutil/softrim.cpp');
  srcMatch(rim, /new AutoDepth\(osg::Depth::LESS, 0\.0, 1\.0, false\)/, 'in front of what is there, by either direction of the depth, and no depth written');
  srcMatch(rim, /setRenderingHint\(osg::StateSet::TRANSPARENT_BIN\)/, 'after everything solid');
  srcMatch(rim, /getName\(\) != Constants::SceneCamera\)\s*return;/, 'no shadow, no mirror, no map');
  srcMatch(rim, /cv->addDrawableAndDepth\(mLeaf\.get\(\), place, depth\);/, 'the leaf\'s own shape, not a copy');
  const paging = read('openmw/apps/openmw/mwrender/objectpaging.cpp');
  srcMatch(paging, /const bool softRims = activeGrid && Settings::shaders\(\)\.mWebSoftRim;/, 'near cells only, and only with the switch');
  srcMatch(paging, /if \(!leaves\.empty\(\) && SceneUtil::addSoftRims\(\*group, leaves, Mask_Effect\)/, 'out of reach of picking and of the shadow pass');
  assert.ok(paging.indexOf('optimizer.optimize(mergeGroup') < paging.indexOf('addSoftRims('), 'after the merging');
});
