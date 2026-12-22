// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1253: plants bend in the wind. Which models do and how far (windswayrules.hpp) and the shader's motion
// (lib/util/windsway.glsl) are run on the host; the rest pins how the two meet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';

const ROOT = join(import.meta.dirname, '..', '..');
const COMP = join(ROOT, 'openmw', 'components');
const SHADERS = [join(ROOT, 'openmw/files/shaders'), join(ROOT, 'fsroot/resources/shaders')];
const here = existsSync(COMP) && existsSync(SHADERS[1]!);
const opts = here ? {} : { skip: 'openmw/ and fsroot/ are not part of the server image' };
const host = here && hasGpp ? {} : { skip: 'no openmw/ or no g++' };

// Retail names (Morrowind, Bloodmoon) and heights. Trees, dead wood, soft plants, and what must stand still.
const TREES = ['meshes/f/flora_tree_ai_01.nif', 'meshes/f/flora_bc_tree_05.nif', 'meshes/f/flora_tree_gl_08.nif', 'meshes/f/flora_tree_bm_snow_03.nif', 'meshes/f/flora_tree_01.nif'];
const DEAD = ['meshes/x/flora_ashtree_02.nif', 'meshes/f/flora_treedead_mh_01.nif', 'meshes/f/flora_trama_shrub_01.nif'];
const SOFT = ['meshes/f/flora_grass_01.nif', 'meshes/f/flora_bc_fern_02.nif', 'meshes/f/flora_kelp_01.nif', 'meshes/o/flora_saltrice_01.nif', 'meshes/o/flora_wickwheat_01.nif', 'meshes/f/flora_bush_01.nif', 'meshes/o/flora_plant_02.nif', 'meshes/o/flora_hackle-lo_01.nif', 'meshes/f/flora_rm_scathecraw_01.nif'];
const STILL = ['meshes/f/flora_treestump_wg_01.nif', 'meshes/f/flora_bc_log_01.nif', 'meshes/f/flora_root_wg_01.nif', 'meshes/f/flora_bc_mushroom_01.nif', 'meshes/f/flora_emp_parasol_01.nif', 'meshes/f/flora_bc_knee_01.nif', 'meshes/x/flora_t_shelffungus_01.nif',
  'meshes/f/flora_bc_lilypad_01.nif', 'meshes/x/flora_t_podbud_01.nif', 'meshes/o/flora_corkbulb.nif', 'meshes/o/flora_red_lichen_01.nif', 'meshes/f/flora_bc_moss_10.nif', 'meshes/f/flora_bc_vine_01.nif', 'meshes/f/flora_bm_treebranch_01.nif', 'meshes/f/flora_muckpod_01.nif',
  'meshes/x/ex_hlaalu_b_01.nif', 'meshes/f/furn_banner_temple_01.nif', 'meshes/x/terrain_ashtree_flora_tree.nif', 'meshes/f/flora_tree_ai_01'.replace('flora_tree', 'terrain_tree')];

test('plants bend, trees a little, dead wood hardly, and nothing else does', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'windsway-'));
  const all = [...TREES, ...DEAD, ...SOFT, ...STILL];
  writeFileSync(join(dir, 't.cpp'), `#include "${join(COMP, 'sceneutil', 'windswayrules.hpp')}"
#include <cstdio>
using namespace SceneUtil::WindSway;
int main() { for (const char* n : { ${all.map((n) => JSON.stringify(n)).join(', ')} }) std::printf("%g %g %g\\n", amplitude(n, 60), amplitude(n, 1000), amplitude(n, 0));
  std::printf("%g %g %g %g\\n", weight(-5, 100), weight(0, 100), weight(50, 100), weight(120, 100)); }`);
  execFileSync('g++', ['-std=c++20', join(dir, 't.cpp'), '-o', join(dir, 't')]);
  const rows = execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n').map((l) => l.split(' ').map(Number));
  all.forEach((n, i) => {
    const [small, tall, none] = rows[i]!;
    assert.equal(none, 0, `${n}: no height`);
    if (STILL.includes(n)) assert.deepEqual([small, tall], [0, 0], n);
    else if (TREES.includes(n)) assert.ok(tall! >= 11 && tall! <= 14, `${n}: ${tall}`);
    else if (DEAD.includes(n)) assert.ok(tall! > 3 && tall! <= 6, `${n}: ${tall}`);
    else assert.ok(small! > 3 && tall! === 7, `${n}: ${small} ${tall}`);
  });
  assert.deepEqual(rows.at(-1), [0, 0, 0.25, 1]);
});

test('the motion: still without wind and far away, never further than it may, and touching shapes stay together', host, () => {
  const src = readFileSync(join(SHADERS[0]!, 'lib/util/windsway.glsl'), 'utf8');
  const out = runGlsl(`float osg_SimulationTime, windSpeed;\n${glslCut(src, 'const float SWAY_FULL', 'omwWindSway')}`, `
  auto reach = [](float wind, float d) { windSpeed = wind; float most = 0; for (int i = 0; i < 4000; ++i) { osg_SimulationTime = i * 0.37f; most = max(most, length(omwWindSway(vec2(i * 13.f, i * 7.f - 60000.f), 1.f, d))); } return most; };
  std::printf("%g %g %g %g %g\\n", reach(0, 500), reach(0.1f, 500), reach(0.5f, 500), reach(0.9f, 500), reach(0.9f, 6500));
  windSpeed = 0.9f; float jump = 0, tear = 0; // a 60th of a second, and one unit apart
  for (int i = 0; i < 4000; ++i) { vec2 p(i * 13.f, i * 7.f); osg_SimulationTime = i * 0.37f; vec2 a = omwWindSway(p, 1.f, 500); tear = max(tear, length(omwWindSway(p + vec2(1.f, 0.f), 1.f, 500) - a)); osg_SimulationTime += 1 / 60.f; jump = max(jump, length(omwWindSway(p, 1.f, 500) - a)); }
  std::printf("%g %g\\n", jump, tear);`);
  const [still, clear, storm, blight, far] = out[0]!.split(' ').map(Number) as [number, number, number, number, number];
  assert.equal(still, 0);
  assert.equal(far, 0);
  assert.ok(clear > 0.25 && clear < 0.45, `clear ${clear}`);
  assert.ok(storm > 2 * clear && blight >= storm && blight < 1.6, `storm ${storm} blight ${blight}`);
  const [jump, tear] = out[1]!.split(' ').map(Number) as [number, number];
  assert.ok(jump < 0.04 && tear < 0.02, `jump ${jump} tear ${tear}`);
});

test('the sway rides in the third texture coordinate, and the merger keeps it from other shapes', opts, () => {
  for (const f of ['compatibility/objects.vert', 'lib/util/windsway.glsl']) {
    const [a, b] = SHADERS.map((d) => readFileSync(join(d, f), 'utf8').replace(/^(\/\/ (?:Modified by|See WASM).*\n)+/, ''));
    assert.equal(a, b, `${f}: the two shader trees match`);
  }
  const vert = readFileSync(join(SHADERS[0]!, 'compatibility/objects.vert'), 'utf8');
  srcMatch(vert, /if \(gl_MultiTexCoord0\.z > 0\.0\)/);
  for (const m of vert.matchAll(/gl_MultiTexCoord@?\w*\)(\.\w+)/g)) assert.equal(m[1], '.xy', 'no other reader takes the third number');
  srcMatch(readFileSync(join(COMP, 'resource/scenemanager.cpp'), 'utf8'), /if \(mWindSway\)\s*SceneUtil::addWindSway\(\*loaded, path\.value\(\)\);\s*if \(compile/);
  srcMatch(readFileSync(join(COMP, 'sceneutil/optimizer.cpp'), 'utf8'), /if \(t1 && t2 && t1->getType\(\) != t2->getType\(\)\) return false;/);
  srcMatch(readFileSync(join(ROOT, 'openmw/files/shaders/CMakeLists.txt'), 'utf8'), /lib\/util\/windsway\.glsl/);
  srcMatch(readFileSync(join(COMP, 'CMakeLists.txt'), 'utf8'), /textureatlas windsway/);
  srcMatch(readFileSync(join(ROOT, 'openmw/apps/openmw/mwrender/renderingmanager.cpp'), 'utf8'), /mSky->isEnabled\(\) \? mSky->getBaseWindSpeed\(\) : 0\.f/);
});
