// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1275 (?treeshade=1): the round shade painted on the land under a tree lay as a dark spot in full sunshine, beside the
// tree's real shadow, for the paint was multiplied into the sun's light too. Now it is told apart from the paint and taken
// from the light of the sky; from the sun's only where no real shadow is drawn. The engine's own header and shader function run on the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), OMW = join(ROOT, 'openmw'), CXX = process.env.CXX || 'g++';
const TREES = [join(OMW, 'files', 'shaders'), join(ROOT, 'fsroot', 'resources', 'shaders')];
const engine = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(OMW) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]): string => readFileSync(join(...p), 'utf8');

/** Compiles and runs `body` as main(); returns the lines it prints. */
function run(head: string, body: string): string[] {
  const dir = tmpDir('omw-treeshade-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, `#include <cstdio>\n#include <initializer_list>\n${head}\nint main() {\n${body}\n}\n`);
  const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-I', OMW, '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const r = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, (r.stderr || '').slice(0, 500));
  return r.stdout.trim().split('\n');
}

// The land round one tree as measured over 1,461 that stand alone: 0.42 at the trunk, 0.81 from 384 units on, a little warm.
const LAND = `#include "components/esmterrain/treeshade.hpp"
#include <vector>
using namespace ESMTerrain::TreeShade;
struct Land { float x, y; bool shade = true; float seaWestOf = -1e9f;
  float luma(int px, int py) const { static const float at[] = { 0.42f, 0.46f, 0.66f, 0.81f };
    const float d = std::hypot(px - x, py - y); if (!shade || d >= 3.f) return 0.81f; const int i = int(d); return at[i] + (at[i + 1] - at[i]) * (d - i); }
  std::array<std::uint8_t, 3> colour(int px, int py) const { const float l = luma(px, py) * 255.f;
    return { std::uint8_t(l * 1.03f), std::uint8_t(l), std::uint8_t(l * 0.96f) }; }
  Paint operator()(int px, int py) const { const auto c = colour(px, py); return { ESMTerrain::TreeShade::luma(c[0], c[1], c[2]), px >= seaWestOf }; } };`;

test('the shade of one tree comes out whole, colour times share is the paint again, and nothing else is touched', host, () => {
  const [wrong, trunk, freed, darkest] = run(LAND, `
    const Land land{ 3 * 64 + 20.3f, -64 + 30.6f }; const std::vector<Tree> trees{ { land.x, land.y, 1.f } };
    const Shade shade = build(3, -1, trees, land);
    int wrong = 0, trunk = 0; float freed = 1.f, darkest = 1.f;
    for (int y = 0; y < 64; ++y) for (int x = 0; x < 64; ++x) {
      const int gx = 192 + x, gy = -64 + y; const auto paint = land.colour(gx, gy); auto c = paint; std::uint8_t a = 255;
      split(c[0], c[1], c[2], a, shade[y * 64 + x]);
      for (int i = 0; i < 3; ++i) if (std::abs(c[i] * a / 255.f - paint[i]) > 1.f) ++wrong; // the game's paint again
      const float d = std::hypot(gx - land.x, gy - land.y);
      if (d >= 3.f && (a != 255 || c != paint)) ++wrong;
      if (d < 0.7f) trunk = a;
      if (d < 3.f) freed = std::min(freed, luma(c[0], c[1], c[2])); darkest = std::min(darkest, land.luma(gx, gy));
    }
    std::printf("%d\\n%d\\n%.3f\\n%.3f\\n", wrong, trunk, freed, darkest);`).map(Number);
  assert.equal(wrong, 0);
  assert.ok(trunk! > 0.5 * 255 && trunk! < 0.6 * 255, `about half of the sky at the trunk: ${trunk}`);
  assert.ok(darkest! < 0.5 && freed! > 0.74, `the paint without the shade is as light as the ground round it: ${freed} (was ${darkest})`);
});

test('a tree at the border of two cells: both cells know the same shade, as if there were no border', host, () => {
  const out = run(LAND, `
    int wrong = 0;
    const Land inside{ 30.2f, 30.4f }, corner{ 64.2f, 64.4f }; // the same tree 34 vertices further on, over four cells
    const std::vector<Tree> one{ { inside.x, inside.y, 1.f } }, other{ { corner.x, corner.y, 1.f } };
    const Shade whole = build(0, 0, one, inside);
    for (int cy = 0; cy < 2; ++cy) for (int cx = 0; cx < 2; ++cx) { const Shade part = build(cx, cy, other, corner);
      for (int y = 0; y < 64; ++y) for (int x = 0; x < 64; ++x) { const int wx = cx * 64 + x - 34, wy = cy * 64 + y - 34;
        const int want = wx >= 0 && wy >= 0 && wx < 64 && wy < 64 ? whole[wy * 64 + wx] : 255;
        if (std::abs(part[y * 64 + x] - want) > 1) ++wrong; } }
    std::printf("%d\\n", wrong);`);
  assert.deepEqual(out, ['0']);
});

test('no shade where none is painted, under the dirt far from a tree, or where half the ring lies under water', host, () => {
  const out = run(LAND, `
    const auto shaded = [](const Shade& s) { int n = 0; for (const auto v : s) n += v != 255; return n; };
    const std::vector<Tree> tree{ { 30.f, 30.f, 1.f } }, away{ { 50.f, 50.f, 1.f } };
    std::printf("%d\\n%d\\n%d\\n%d\\n", shaded(build(0, 0, tree, Land{ 30.f, 30.f, false })), shaded(build(0, 0, away, Land{ 30.f, 30.f })),
      shaded(build(0, 0, tree, Land{ 30.f, 30.f, true, 29.f })), shaded(build(0, 0, tree, Land{ 30.f, 30.f })));
    std::uint8_t r = 250, g = 240, b = 230, a = 255; split(r, g, b, a, 100); std::printf("%d %d %d %d\\n", r, g, b, a);`);
  assert.deepEqual(out.slice(0, 3), ['0', '0', '0']);
  assert.ok(Number(out[3]) > 12, `the control: ${out[3]} vertices`);
  assert.equal(out[4], '255 245 235 250', 'light ground is not pushed over white: less is taken out');
});

test('trees and parasols have a crown; stumps, fallen branches, bushes and street lights have none', host, () => {
  const names = ['f\\Flora_tree_ai_05.nif', 'f/flora_bc_tree_01.nif', 'x\\flora_ashtree_03.nif', 'f\\Flora_emp_parasol_02.nif', 'f\\flora_tree_bm_snow_01.nif',
    'f\\flora_treestump_wg_01.nif', 'f\\flora_bm_treebranch_01.nif', 'l\\light_de_streetlight_01.nif', 'f\\flora_bc_fern_01.nif', 'f\\act_bm_tree_01.nif'];
  const out = run('#include "components/esmterrain/treeshade.hpp"', names.map((n) => `std::printf("%d\\n", ESMTerrain::TreeShade::isTree(R"(${n})"));`).join('\n'));
  assert.equal(out.join(''), '1111100000');
});

test('the light: in the sun the spot is nearly gone, in the shadow, far away and under clouds all is as before', host, () => {
  for (const tree of TREES) {
    const glsl = read(tree, 'lib', 'material', 'treeshade.glsl').replace(/@(shadows_enabled|limitShadowMapDistance|weatherLight)/g, '1');
    const n = run(`#define uniform static\n#define SHADOWS 1\nstatic float shadowFadeStart = 1843.f, maximumShadowMapDistance = 4096.f;
      static float clamp(float v, float a, float b) { return v < a ? a : v > b ? b : v; }\nstatic float max(float a, float b) { return a > b ? a : b; }\n${glsl}`, `
      const float paint = 0.42f, ring = 0.80f, sky = 0.55f, sun = 0.6f, share = paint / ring;
      const auto lit = [&](float shadow, float far) { return ring * (sun * shadow * sunOpenShare(share, far) + sky * share); };
      const float open = ring * (sun + sky);
      sunDirectness = 1.f;
      std::printf("%.4f\\n%.4f\\n%.4f\\n%.4f\\n", paint * (sun + sky) / open, lit(1.f, 900.f) / open, lit(0.f, 900.f) / (paint * sky), lit(1.f, 5000.f) / (paint * (sun + sky)));
      std::printf("%.4f\\n", sunOpenShare(share, 0.5f * (1843.f + 4096.f)));
      std::printf("%d\\n", sunOpenShare(1.f, 0.f) == 1.f && sunOpenShare(1.f, 3000.f) == 1.f && sunOpenShare(1.f, 9000.f) == 1.f);
      sunDirectness = 0.f; std::printf("%.4f\\n%d\\n", lit(1.f, 900.f) / (paint * (sun + sky)), sunOpenShare(1.f, 0.f) == 1.f);`).map(Number);
    assert.ok(n[0]! < 0.54 && n[1]! > 0.76 && n[1]! < 0.79, `the spot in the sun, against the ground beside it: was ${n[0]}, is ${n[1]}`);
    assert.deepEqual([n[2], n[3], n[6]], [1, 1, 1], 'in the shadow, past the shadows, under clouds: the game\'s paint');
    assert.ok(Math.abs(n[4]! - (1 + 0.525) / 2) < 0.001, `half way through the band where the shadows fade: ${n[4]}`);
    assert.deepEqual([n[5], n[7]], [1, 1], 'without the switch the share is 1, and 1 stays exactly 1');
  }
});

test('the ground\'s shaders: both trees alike, the alpha is no opacity any more, and no shader name or uniform is new', engine, () => {
  for (const tree of TREES) {
    for (const f of ['terrain.frag', 'terrain_layers.frag']) {
      const s = read(tree, 'compatibility', f);
      assert.ok(!/gl_FragData\[0\]\.a \*= diffuseColor\.a/.test(s), `${f}: a share under 1 would darken the blend of the layers`);
      const lit = s.match(/lighting = diffuseColor\.xyz \* diffuseLight \* sunOpenShare\(diffuseColor\.a, euclideanDepth\)\n\s+\+ getAmbientColor\(\)\.xyz \* ambientLight \* diffuseColor\.a \+/g);
      assert.equal(lit?.length, 2, `${f}: with and without PBR-lite`);
      assert.ok(s.indexOf('#include "shadows_fragment.glsl"') < s.indexOf('#include "lib/material/treeshade.glsl"'), f);
    }
    srcMatch(read(tree, 'compatibility', 'terrain.vert'), /getDiffuseColor\(\)\.rgb \* skyShare;[^]*?getAmbientColor\(\)\.rgb \* skyShare;/); // lit by the vertex: the paint as it is
    // one declaration on the web, where the linked parts become one shader
    for (const f of [['lib', 'material', 'treeshade.glsl'], ['lib', 'core', 'lighting_fragment_impl.glsl']])
      srcMatch(read(tree, ...f), /#ifndef OMW_SUN_DIRECTNESS\n#define OMW_SUN_DIRECTNESS\nuniform float sunDirectness;\n#endif/);
    assert.ok(!/uniform (?!float sunDirectness;)/.test(read(tree, 'lib', 'material', 'treeshade.glsl')));
  }
  assert.equal(read(TREES[0]!, 'lib', 'material', 'treeshade.glsl'), read(TREES[1]!, 'lib', 'material', 'treeshade.glsl'));
  srcMatch(read(TREES[0]!, 'CMakeLists.txt'), /lib\/material\/treeshade\.glsl/);
});

test('the engine: only with the switch and with real shadows of trees, near ground only, after the colours of a border are settled', engine, () => {
  const storage = read(OMW, 'components', 'esmterrain', 'storage.cpp'), app = read(OMW, 'apps', 'openmw', 'mwrender', 'terrainstorage.cpp');
  srcMatch(app, /mTreeShade\(Settings::shaders\(\)\.mWebTreeShade && Settings::shadows\(\)\.mEnableShadows\s+&& Settings::shadows\(\)\.mObjectShadows && std::getenv\("OPENMW_HEADLESS"\) == nullptr\)/);
  srcMatch(app, /if \(!mTreeShade \|\| ESM::isEsm4Ext\(cellLocation\.mWorldspace\)\)\s+return nullptr;/);
  srcMatch(storage, /if \(lodLevel != 0 \|\|/);
  srcMatch(storage, /fixColour\(color, cellLocation[^;]*;\s+splitTreeShade\(color, cellLocation, col, row\);\s+colours\[vertIndex\] = color;/);
  srcMatch(read(OMW, 'files', 'settings-default.cfg'), /\nweb tree shade = false\n/);
});

test('OT3-1278 (?wetshade=1): under a tree the ground\'s mirror of the sky takes the open share; ?dryroof reads the same number and sees none', host, () => {
  for (const tree of TREES) {
    const lib = read(tree, 'lib', 'light', 'pbrlite.glsl'), open = /float pbrOpenSky\(float skyShare\)\n\{\n[^}]*\}/.exec(lib)?.[0];
    assert.ok(open, 'lib/light/pbrlite.glsl has pbrOpenSky');
    const n = run(`struct { float x, y, z, w; } pbrState;\n${open}`, 'for (const float w : { 0.f, 1.f, -1.f, 2.f }) { pbrState.w = w; std::printf("%.2f %.2f %d\\n", pbrOpenSky(0.4f), pbrOpenSky(1.f), w > 0.f); }');
    // without, dry under roofs alone (OT3-1238), this alone, both
    assert.deepEqual(n, ['1.00 1.00 0', '1.00 1.00 1', '0.40 1.00 0', '0.40 1.00 1']);
    for (const f of ['terrain.frag', 'terrain_layers.frag'])
      srcMatch(read(tree, 'compatibility', f), /specular \+= pbrAmbientSpecular\([^;]*\)\s+\* pbrOpenSky\(diffuseColor\.a\);/, f);
  }
  const rendering = read(OMW, 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(rendering, /const bool treeShade = Settings::shaders\(\)\.mWebWetTreeShade;[^\n]*\n\s*const osg::Vec4f state\([^;]*dryRoofs \? \(treeShade \? 2\.f : 1\.f\) : \(treeShade \? -1\.f : 0\.f\)\);/);
  srcMatch(read(OMW, 'files', 'settings-default.cfg'), /\nweb wet tree shade = false\n/);
});
