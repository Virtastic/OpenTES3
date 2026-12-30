// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-2576: the WebGPU engine rebuild's depth-only drawing (wasm-build/webgpu/gen/gen_depth*), first used for the still casters of the sun's
// shadow maps. What needs no card is in test/gen_depth_test.cpp (run by webgpu-logic.test.ts); here is the device side against a played one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const WG = join(ROOT, 'wasm-build', 'webgpu');
const CXX = process.env['CXX'] || 'c++';
// webgpu.h comes with the toolchain's emdawnwebgpu port and is not in the repository.
const HEADER = process.env['OMW_WEBGPU_INCLUDE'] || join(homedir(), 'opentes3-work', 'syn-inc', 'webgpu-include');

test('depth-only drawing against a played card (gen_depth_mock.cpp)', {
  skip: !existsSync(WG) ? 'wasm-build/ is not part of the server image' : spawnSync(CXX, ['--version']).status !== 0 ? `no host C++ compiler (${CXX})`
    : !existsSync(join(HEADER, 'webgpu', 'webgpu.h')) ? 'no webgpu.h here (OMW_WEBGPU_INCLUDE)' : false,
}, () => {
  const dir = tmpDir('omw-gendepth-');
  try {
    const exe = join(dir, 'depth');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-fsanitize=address,undefined', '-I', HEADER, '-o', exe, join(WG, 'test', 'gen_depth_mock.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const r = spawnSync(exe, { encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, `${r.stdout.slice(0, 1500)}${r.stderr.slice(0, 2500)}`);
    assert.match(r.stdout, /^\d+ checks, 0 failed$/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const TECHNIQUE = join(ROOT, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp');
const noSource = { skip: existsSync(WG) && existsSync(TECHNIQUE) ? false : 'openmw/ or wasm-build/ is not part of the server image' };
const src = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

test('the walk of a shadow map leaves out the claimed groups only where the new path casts for them', {
  skip: noSource.skip || (spawnSync(CXX, ['--version']).status !== 0 ? `no host C++ compiler (${CXX})` : false),
}, () => {
  const cls = /^class SunWalk[\s\S]*?^};/m.exec(src('openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp'))?.[0];
  assert.ok(cls, 'class SunWalk not found');
  const dir = tmpDir('omw-sunwalk-');
  try {
    const exe = join(dir, 'sun');
    writeFileSync(join(dir, 'sun.cpp'), String.raw`
#include <cstdio>
namespace osg {
    class Node { public: typedef unsigned int NodeMask; };
    struct Matrixd { bool good = true; };
    struct Camera { Matrixd v, p; const Matrixd& getViewMatrix() const { return v; } const Matrixd& getProjectionMatrix() const { return p; } };
    struct Polytope {};
}
namespace osgUtil { struct CullVisitor { unsigned mask = 0x00ffffffu; unsigned getTraversalMask() const { return mask; } void setTraversalMask(unsigned m) { mask = m; } }; }
namespace Misc { bool usableMatrix(const osg::Matrixd& m) { return m.good; } }
namespace WGen {
    struct Hooks {
        unsigned answer = 1u << 21, mask = 0; int asked = 0, walked = 0; float factor = 0, units = 0;
        unsigned sunBegins(float f, float u) { ++asked; factor = f; units = u; return answer; }
        void sunWalked(const osg::Camera&, const osg::Polytope&, unsigned m) { ++walked; mask = m; }
    };
    Hooks* sHooks = nullptr;
    Hooks* hooks() { return sHooks; }
}
${cls}
int bad = 0;
void is(bool ok, const char* what) { if (!ok) { ++bad; std::printf("FAIL %s\n", what); } }
int main() {
    osgUtil::CullVisitor cv; osg::Camera camera; WGen::Hooks path;
    const unsigned all = 0x00ffffffu, bit = 1u << 21, casting = bit | 6u;
    const auto walk = [&](bool main, bool back) { SunWalk sun(cv, main, 1.5f, 4.f, back); const unsigned m = cv.mask; sun.end(camera, osg::Polytope(), casting); is(cv.mask == all, "mask back"); return m; };
    is(walk(true, false) == all, "switch off: as today");
    WGen::sHooks = &path;
    is(walk(true, false) == (all & ~bit) && path.asked == 1 && path.factor == 1.5f && path.units == 4.f, "ours: the bit is off");
    is(path.walked == 1 && path.mask == casting, "told once, with the kinds that cast");
    is(walk(false, false) == all && path.asked == 1, "the water's and the map's cameras are not asked for");
    is(walk(true, true) == all && path.asked == 1, "back faces only: today's path");
    path.answer = 0;
    is(walk(true, false) == all && path.asked == 2 && path.walked == 1, "not ready: today's path, and nothing is tested");
    path.answer = bit; camera.p.good = false;
    walk(true, false);
    is(path.walked == 1, "a view that is not a number draws nothing on either path");
    return bad != 0;
}
`);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, join(dir, 'sun.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 3000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(run.status, 0, (run.stdout || '').slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the hooks of the shadow maps, and nothing of them without the switch', noSource, () => {
  const technique = src('openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp');
  // round the casting walk alone, with the planes and the kinds that walk is made with
  assert.match(technique, /SunWalk sun\(cv, walk\.isMain\(\), _polygonOffsetFactor, _polygonOffsetUnits, _useFrontFaceCulling\);[^\n]*\n\s*cullShadowCastingScene\(&cv, camera\.get\(\)\);\s*sun\.end\(\*camera, local_polytope, settings->getCastsShadowTraversalMask\(\)\);/);
  assert.equal(technique.split('cullShadowCastingScene(&cv').length, 2);
  const glue = src('wasm-build', 'webgpu', 'osg', 'gen_glue.cpp');
  assert.ok(glue.includes('/[?&]wgenshadow=1(&|#|$)/.test(location.search)'));
  assert.equal(glue.split('mSun.emplace(').length, 2);
  assert.match(glue, /if \(mSunWanted\)\s*\{(?:\s*SurfaceGroups surfaces;|\s*surfaces\.[^\n]*)*\s*mSun\.emplace\(\*scene, std::move\(surfaces\)\);/);
  // every use asks first, or stands in a hook that is called only after sunBegins() has answered
  for (const line of glue.split('\n')) if (line.includes('setStage(')) assert.ok(glue.indexOf(line) > glue.indexOf('mSun.emplace('));
  const bridge = src('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  const draws = bridge.indexOf('gStageDraw(info);'), old = bridge.indexOf('bin->drawImplementation(info, previous);', draws);
  assert.ok(bridge.includes('if (gStageWants && ') && draws > 0 && old - draws < 80, 'ours first in the pass, today\'s casters right after');
});

test('naga accepts the depth-only shaders, and a leaf is tested as in today\'s shadow pass', noSource, async (t) => {
  const header = src('wasm-build', 'webgpu', 'gen', 'gen_depth.hpp');
  const texts = [...header.matchAll(/constexpr std::string_view (k\w+Wgsl) = R"\(([\s\S]*?)\)";/g)].map((m) => [m[1]!, m[2]!] as const);
  assert.deepEqual(texts.map(([n]) => n), ['kDepthWgsl', 'kTestedDepthWgsl']);
  // The comparisons against lib/material/alpha.glsl: there each one says what is thrown away, here what stays.
  const alpha = src('openmw', 'files', 'shaders', 'lib', 'material', 'alpha.glsl'), regular = alpha.slice(alpha.lastIndexOf('#else'));
  const gone: Record<string, string> = { '>=': '<', '!=': '==', '>': '<=', '<=': '>', '==': '!=', '<': '>=' };
  const ours = Object.fromEntries([...texts[1]![1].matchAll(/case (0x0\w+)u: \{ passes = a (\S+) r; \}/g)].map((m) => [Number(m[1]), m[2]]));
  const theirs = Object.fromEntries([...regular.matchAll(/FUNC_(\w+)\s+if \(alpha (\S+) ref\)\s+discard;/g)].map((m) => [Number(new RegExp(`FUNC_${m[1]}\\s+(\\d+)`).exec(alpha)![1]), gone[m[2]!]]));
  assert.equal(Object.keys(theirs).length, 6);
  assert.deepEqual(ours, theirs);
  // and that pass neither adds a limit of its own for these casters nor scales the alpha
  assert.match(src('openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp'), /_shadowCastingStateSet->addUniform\(new osg::Uniform\("alphaTestShadows", false\)\);/);
  assert.ok(!src('openmw', 'files', 'shaders', 'compatibility', 'shadowcasting.frag').includes('coveragePreservingAlphaScale'));
  const { findTools } = await import(pathToFileURL(join(WG, 'wgsl-bake.mjs')).href) as { findTools: () => { naga?: string } };
  const { naga } = findTools();
  if (!naga) { t.diagnostic('naga is not here (fetch-shader-tools.sh)'); return; }
  const dir = tmpDir('omw-depthwgsl-');
  try {
    for (const [name, text] of texts) {
      writeFileSync(join(dir, `${name}.wgsl`), text);
      const v: { status: number | null; stderr: string } = spawnSync(naga, [join(dir, `${name}.wgsl`)], { encoding: 'utf8' });
      assert.equal(v.status, 0, `${name}: ${v.stderr.slice(0, 1500)}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
