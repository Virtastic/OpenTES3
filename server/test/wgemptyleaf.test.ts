// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2367: the WebGPU leaf lets the scene bind the previous draw's groups again (OT3-1514) when the
// previous leaf is under the same StateGraph. A leaf that drew nothing (a particle system without a living
// particle) bound nothing: the groups still there are those of the draw before it, another material's.
// The end of WgRenderLeaf::render is compiled as it stands, against the real gate and record (wg_perf.hpp).
// Skips when wasm-build/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu');
const CXX = process.env.CXX || 'c++';
const opts = !existsSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'))
  ? { skip: 'wasm-build/ is not part of the server image' }
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};

const MAIN = (tail: string): string => `
#include "${join(DIR, 'wg_perf.hpp')}"
#include <cstdio>
#include <vector>
namespace omw::wg::glquiet { std::uint64_t gUniformApplies = 0, gTextureBinds = 0; }
template <class T> struct Ref
{
    T* p = nullptr;
    bool valid() const { return p != nullptr; }
    T* operator->() const { return p; }
    T& operator*() const { return *p; }
    bool operator==(const Ref& o) const { return p == o.p; }
};
struct RenderInfo {};
omw::wg::perf::SameStateGate gSameState;
// The scene: one program; a draw binds the material applied last, or, by the fast path, the slice bound last.
omw::wg::perf::LastBind gLast;
int gApplied = 0, gProgram = 0, gPass = 0;
std::vector<int> gDrawnWith;
struct Drawable
{
    bool empty;
    void draw(RenderInfo&) const
    {
        if (empty)
            return; // recordParticles: scratch.in.empty()
        const omw::wg::perf::LastBind::Key key{ &gProgram, &gPass, 1, 1, 1 };
        const bool fast
            = gSameState.holds(omw::wg::glquiet::gUniformApplies, omw::wg::glquiet::gTextureBinds) && gLast.matches(key);
        if (!fast)
        {
            gLast.begin(1);
            gLast.block(0, 0, true, 0, std::uint64_t(gApplied));
            gLast.commit(key);
        }
        gDrawnWith.push_back(int(gLast.reusableBlock(0, 0)->offset));
        ++omw::wg::perf::gPassBinds;
    }
};
struct Leaf;
const Leaf* gLastDrawnLeaf = nullptr;
struct Leaf
{
    int material;
    Ref<Drawable> _drawable;
    Ref<double> _projection;
    void render(RenderInfo& renderInfo, const Leaf* previous)
    {
        const bool needApply = !previous || previous->material != material;
        if (needApply)
        {
            gApplied = material;
            ++omw::wg::glquiet::gUniformApplies;
        }
${tail}
    }
};
int main()
{
    double projection = 1.0;
    Drawable full{ false }, none{ true };
    // smoke, then three flames of one material: the first has no particle yet
    Leaf leaves[] = { { 1, { &full }, { &projection } }, { 2, { &none }, { &projection } }, { 2, { &full }, { &projection } },
        { 2, { &full }, { &projection } } };
    RenderInfo info;
    const Leaf* previous = nullptr;
    for (Leaf& leaf : leaves)
    {
        leaf.render(info, previous);
        previous = &leaf;
    }
    for (int m : gDrawnWith)
        std::printf("%d ", m);
}
`;

test('OT3-2367: the leaf after one that drew nothing is drawn with its own material, not the one before it', opts, () => {
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  const render = bridge.slice(bridge.indexOf('class WgRenderLeaf final'));
  const from = render.indexOf('const bool sameProjection');
  const to = render.indexOf('gKeepAsk = KeepAsk();', from);
  assert.ok(from > 0 && to > from, 'the end of WgRenderLeaf::render');
  const dir = tmpDir('omw-emptyleaf-');
  try {
    const src = join(dir, 'leaf.cpp');
    const exe = join(dir, 'leaf');
    writeFileSync(src, MAIN(render.slice(from, to)));
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 3000));
    assert.equal(spawnSync(exe, [], { encoding: 'utf8', timeout: 20_000 }).stdout.trim(), '1 2 2');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // The scene counts what the leaf asks: a pass's draw whose groups are bound, fast or in full.
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const bind = scene.slice(scene.indexOf('bool bindResources('));
  srcMatch(bind.slice(0, bind.indexOf('// ---- indices')), /if \(rp\)\s*\+\+omw::wg::perf::gPassBinds;[^\n]*\s*return true;\s*\}\s*$/);
});
