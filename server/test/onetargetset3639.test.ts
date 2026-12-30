// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3639: the web keeps one set of the scene's full-screen pictures (WebGL2 held one for even and one for odd frames), and an
// effects' work picture is made when a pass first draws into it. The choice of the work pictures is compiled and run here; that the
// engine uses it is read in the source (it only builds in a bake). The same picture, and the memory: a run in the game.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const RENDER = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const SHADERS = join(ROOT, 'openmw', 'files', 'data', 'shaders');
const WG = join(ROOT, 'wasm-build', 'webgpu');
const here = existsSync(RENDER) && existsSync(WG);
const opts = here ? {} : { skip: 'openmw/ and wasm-build/ are not part of the server image' };
const CXX = process.env.CXX || 'c++';
const compiled = !here ? opts : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]): string => readFileSync(join(...p), 'utf8').replace(/\/\/.*$/gm, '');

/** Compiles `main` with the engine's header and WebGPU's plan, and runs it once for each environment. */
function run(main: string, define: string[], envs: Record<string, string>[]): string[] {
  const dir = tmpDir('omw-oneset-');
  try {
    writeFileSync(join(dir, 'm.cpp'), `#include "${join(RENDER, 'workpictures.hpp')}"\n#include "${join(WG, 'wg_post.hpp')}"\n#include <cstdio>\n${main}`);
    const cc = spawnSync(CXX, ['-std=c++17', '-Wall', '-Wextra', '-Werror', ...define, '-o', join(dir, 'm'), join(dir, 'm.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 3000));
    const { OPENMW_TWO_SETS: _a, OPENMW_ALL_WORK_PICTURES: _b, ...clean } = process.env;
    return envs.map((e) => {
      const r = spawnSync(join(dir, 'm'), [], { encoding: 'utf8', timeout: 60_000, env: { ...clean, ...e } });
      assert.equal(r.status, 0, (r.stdout + r.stderr).slice(0, 1000));
      return r.stdout.trim();
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('OT3-3639: WebGL2 makes the work pictures that the drawing loop draws into, in every chain', compiled, () => {
  // Against WebGPU's plan of the same loop (webgpu-logic.test.ts holds that to pingpongcanvas.cpp): up to 4 effects of up to 3 passes.
  const [out] = run(`
using namespace omw::wg::post;
int main() {
  std::vector<std::vector<PassDesc>> shapes;
  for (int n = 1; n <= 3; ++n) for (int m = 0; m < 1 << n; ++m) { std::vector<PassDesc> v(n); for (int i = 0; i < n; ++i) v[i].hasRenderTarget = m >> i & 1; shapes.push_back(v); }
  const std::size_t S = shapes.size(); long chains = 0, wrong = 0, third = 0;
  for (std::size_t len = 1, all = S; len <= 4; ++len, all *= S) for (std::size_t c = 0; c < all; ++c) {
    std::vector<std::vector<PassDesc>> t; for (std::size_t k = 0, r = c; k < len; ++k, r /= S) t.push_back(shapes[r % S]);
    const unsigned got = MWRender::WorkPictures::needed(t.size(), [&](std::size_t i) { return t[i].size(); },
      [&](std::size_t i, std::size_t p) { return t[i][p].hasRenderTarget; }, [&](std::size_t i, std::size_t p) { return resolvePassIndex(t[i]) == p; });
    ++chains; wrong += got != workMask(planPingPong(t)); third += got >> 2 & 1;
  }
  std::printf("%ld %ld %d\\n", chains, wrong, third > 0);
}`, [], [{}]);
  assert.equal(out, `${14 + 14 ** 2 + 14 ** 3 + 14 ** 4} 0 1`, 'chains, wrong ones, and some chain does need the third');
});

test('OT3-3639: on by itself in the browser, off elsewhere, and each has its word to go back', compiled, () => {
  const main = 'int main() { std::printf("%d%d", MWRender::WorkPictures::oneSet(), MWRender::WorkPictures::onDemand()); }';
  const envs: Record<string, string>[] = [{}, { OPENMW_TWO_SETS: '1' }, { OPENMW_ALL_WORK_PICTURES: '1' }];
  assert.deepEqual(run(main, ['-D__EMSCRIPTEN__'], envs), ['11', '01', '10']);
  assert.deepEqual(run(main, [], envs), ['00', '00', '00'], 'the simulator and the desktop stay as they were');
  const page = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  for (const [word, env] of [['oneset', 'OPENMW_TWO_SETS'], ['lazywork', 'OPENMW_ALL_WORK_PICTURES']])
    assert.ok(page.includes(`if (/[?&]${word}=0(?:&|$)/.test(location.search)) ENV.${env} = '1';`), word);
});

test('OT3-3639: no effect we ship draws two full-size passes, leaves pixels out or blends: none sees what a work picture held before', opts, () => {
  const files = readdirSync(SHADERS).filter((f) => f.endsWith('.omwfx'));
  assert.ok(files.length >= 9, `${files.length} effects`);
  for (const f of files) {
    const s = read(SHADERS, f), passes = /passes\s*=\s*([^;]+);/.exec(s)![1]!.split(',').map((p) => p.trim());
    const own = passes.map((p) => /\btarget\s*=/.test(new RegExp(`fragment\\s+${p}\\s*(?:\\(([^)]*)\\))?`).exec(s)![1] ?? ''));
    assert.deepEqual(own.flatMap((o, i) => (o ? [] : [i])), [passes.length - 1], `${f}: only the last pass is without a target of its own`);
    assert.doesNotMatch(s, /\bdiscard\b|\bblend\s*=\s*\(/, f);
  }
});

test('OT3-3639: the scene has one set of targets, and each frame is drawn to its end before the next', opts, () => {
  srcMatch(read(RENDER, '..', 'engine.cpp'), /#ifdef __EMSCRIPTEN__\s*mViewer->setThreadingModel\(osgViewer::ViewerBase::SingleThreaded\);/, 'what makes one set enough');
  const h = read(RENDER, 'postprocessor.hpp'), c = read(RENDER, 'postprocessor.cpp');
  srcMatch(h, /size_t slot\(size_t frameId\) const \{ return mOneSet \? 0 : frameId; \}/);
  srcMatch(c, /, mOneSet\(WorkPictures::oneSet\(\)\)/);
  // Every use names the slot, is the first one, or stands where there are two sets.
  const at = c.indexOf('void PostProcessor::createObjectsForFrame('), make = c.slice(at, c.indexOf('\n    }\n', at)), rest = c.replace(make, '');
  srcMatch(make, /^[^{]*\{\s*frameId = slot\(frameId\);/, 'createObjectsForFrame');
  const bare = [...rest.matchAll(/\bm(?:Canvases|Fbos|Textures)\[(?!slot\(|0\])/g)].map((m) => rest.lastIndexOf('if (!mOneSet)', m.index) > m.index! - 160
    || rest.lastIndexOf('if (mDirty && mDirtyFrameId == frameId)', m.index) > m.index! - 260 ? '' : rest.slice(m.index!, m.index! + 40)).filter(Boolean);
  assert.deepEqual(bare, []);
  assert.deepEqual([...h.matchAll(/\bm(?:Fbos|Textures)\[(?!slot\()/g)].length, 0, 'the header');
  assert.equal(rest.match(/\bmDirty = !mOneSet;/g)?.length, 3, 'nothing is left over for a next frame');
  assert.equal(rest.match(/\bmDirty = true;/g), null);
  assert.equal(rest.match(/if \(!mOneSet\)\s*createObjectsForFrame\(1\);/g)?.length, 2, 'the second set is not made');
});

test('OT3-3639: both renderers make only the work pictures asked for, before the passes', opts, () => {
  const c = read(RENDER, 'pingpongcanvas.cpp');
  srcMatch(c, /if \(\(\(needed & ~mMadeFbos\) >> i & 1\) == 0\)\s*continue;\s*mFbos\[i\]->apply\(state\);/);
  assert.ok(c.indexOf('mMadeFbos |= 1u << i;') < c.indexOf('for (const size_t& index : filtered)'), 'before the first pass');
  const post = read(WG, 'wg_post.cpp'), at = post.indexOf('bool createPostTargets(');
  assert.ok(at > 0 && !post.slice(at, post.indexOf('\n    }\n', at)).includes('PostPingPong'), 'WebGPU makes none with the scene');
  srcMatch(read(WG, 'osg', 'osg_wgpu_bridge.cpp'), /plan = post::planPingPong\(techniques, smoothFirst \? &smoothed : nullptr\);\s*scene\.ensurePostWork\(post::workMask\(plan\)\);/);
});
