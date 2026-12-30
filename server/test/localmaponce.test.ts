// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1526: each piece of the local map was drawn three frames in a row, the whole cell from above, three to eight pieces
// at a cell border. It is drawn once now, and "once" means once and whole: the camera stays on while a loading screen or a
// hidden tab draws nothing, while WebGPU has no device, and while a pipeline of the picture is still compiling
// (OT3-2084). mwrender/untildrawn.hpp is compiled with the host c++ and run; the wiring is read from the source. What a
// frame of WebGPU lacks: scene_logic_test.cpp (webgpu-logic.test.ts).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const CXX = process.env.CXX || 'c++';
const here = existsSync(join(MW, 'localmap.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]) => readFileSync(join(...p), 'utf8');

// A frame is: the update (done?), then, if the camera is on and the frame reaches it, the draw.
const DRIVER = `
#include "untildrawn.hpp"
#include <cstdio>
#include <functional>
// How often it is drawn, and the frame in which it goes off (-1: never), over a hundred seconds.
static void run(const char* name, std::function<bool(int)> reached, std::function<bool(int)> lacks)
{
    MWRender::UntilDrawn u;
    int drawn = 0, last = -1;
    for (int frame = 0; frame < 6000; ++frame)
    {
        if (u.done(last < 0 || lacks(last))) { std::printf("%s %d %d\\n", name, drawn, frame); return; }
        if (reached(frame)) { u.onDraw(); ++drawn; last = frame; }
    }
    std::printf("%s %d -1\\n", name, drawn);
}
int main()
{
    const auto yes = [](int) { return true; }; const auto no = [](int) { return false; };
    run("border", yes, no);
    run("loadingscreen", [](int f) { return f >= 500; }, no);
    run("pipeline", yes, [](int f) { return f < 90; });
    run("both", [](int f) { return f >= 2000; }, [](int f) { return f < 2100; });
    run("broken", yes, yes);
    run("unseen", no, no);
}
`;

test('OT3-1526: a piece of the map is drawn once; more only while something is missing in it, and never given up in a frame that draws nothing', host, () => {
  const dir = tmpDir('untildrawn-');
  writeFileSync(join(dir, 't.cpp'), DRIVER);
  const c = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MW, join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr);
  const got = Object.fromEntries(spawnSync(join(dir, 't'), { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ')).map(([k, n, f]) => [k!, [Number(n), Number(f)]]));
  assert.deepEqual(got.border, [1, 1], 'one picture, off in the next frame');
  assert.deepEqual(got.loadingscreen, [1, 501], 'eight seconds behind a loading screen');
  assert.deepEqual(got.pipeline, [91, 91], 'a second and a half until the last pipeline is there');
  assert.deepEqual(got.both, [101, 2101]);
  assert.deepEqual(got.broken, [1201, 1201], 'a picture that is never whole does not cost for ever');
  assert.deepEqual(got.unseen, [0, -1]);
});

test('OT3-1526: the map\'s camera says when it was drawn, and goes off by that and by what WebGPU lacks', here, () => {
  const src = read(MW, 'localmap.cpp');
  srcMatch(src, /class MapDrawn : public osg::Camera::DrawCallback[\s\S]{0,200}void operator\(\)\(osg::RenderInfo& [^)]*\) const override\s*\{\s*mUntil\.onDraw\(\);/);
  srcMatch(src, /camera->setName\("LocalMap"\);\s*#ifdef __EMSCRIPTEN__\s*camera->setFinalDrawCallback\(mMapDrawn\);/);
  const cb = src.slice(src.indexOf('void CameraLocalUpdateCallback::operator()(LocalMapRenderToTexture* node, osg::NodeVisitor* nv)\n    {'));
  const once = cb.slice(cb.indexOf('if (drawnOnce())'), cb.indexOf('return;', cb.indexOf('if (drawnOnce())')));
  srcMatch(once, /const bool lacks = MWRender::WebGpu::rttTextureWaiting\(node->getColorTexture\(nullptr\)\);/);
  srcMatch(once, /if \(node->mMapDrawn->mUntil\.done\(lacks\)\)\s*\{\s*node->setNodeMask\(0\);\s*node->mActive = false;\s*\}\s*traverse\(node, nv\);/);
  const order = ['hiddenDraw().drawn()', 'if (drawnOnce())', 'node->mFramesLeft--'].map((s) => cb.indexOf(s));
  assert.ok(order[0]! > 0 && order[0]! < order[1]! && order[1]! < order[2]!, 'a hidden tab first (finding 828), the count of frames last');
});

test('OT3-1526: ?mapdraw=4 and ?mapmsaa=1 bring back the frames and the samples', here, () => {
  const src = read(MW, 'localmap.cpp');
  const web = src.slice(src.indexOf('bool drawnOnce()'), src.indexOf('class LocalMapRenderToTexture'));
  const said = (name: string) => {
    const at = web.slice(web.indexOf(`bool ${name}()`));
    const m = /new RegExp\('([^']+)'\)\.test\(location\.search\) \? (\d) : (\d)/.exec(at)!;
    return (search: string) => Number(new RegExp(m[1]!).test(search) ? m[2] : m[3]);
  };
  for (const [name, own, usual] of [['drawnOnce', '?a=1&mapdraw=4', 1], ['multisampled', '?mapmsaa=1&b=2', 0]] as const) {
    assert.equal(said(name)(own), 1 - usual, name);
    for (const s of ['', '?mapdraw=45&mapmsaa=10', '?xmapdraw=4&xmapmsaa=1']) assert.equal(said(name)(s), usual, `${name} ${s}`);
  }
  srcMatch(web, /return on && shouldAddMSAAIntermediateTarget\(\);/);
  srcMatch(src, /RTTNode\(res, res, 0, false, 0, StereoAwareness::Unaware_MultiViewShaders, multisampled\(\)\)/);
});

test('OT3-1526: a land that waits for a layer keeps the tiles that show it from being whole', existsSync(join(ROOT, 'wasm-build', 'webgpu')) ? {} : { skip: 'wasm-build/ is not part of the server image' }, () => {
  const bridge = read(ROOT, 'wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  const rec = bridge.slice(bridge.indexOf('void Recorder::recordCompositeMap('), bridge.indexOf('void Recorder::recordCompositeRenderer('));
  srcMatch(rec, /if \(scene\.waitingDraws\(\) != waiting\)\s*\{[\s\S]{0,500}oneShots\.frameWaits\(\);[^\n]*\s*break;/);
  // The premise: the composite maps are drawn before the map's camera (pre-render, order 0).
  srcMatch(read(ROOT, 'openmw', 'components', 'terrain', 'world.cpp'), /compositeCam->setRenderOrder\(osg::Camera::PRE_RENDER, -1\);/);
});

test('OT3-1526: the count of the map\'s pictures is for test builds: a release that names it is refused', existsSync(join(ROOT, 'deploy')) ? here : { skip: 'deploy/ absent' }, () => {
  srcMatch(read(ROOT, 'deploy', 'lib', 'verify-images.sh'), /if grep -q "[^"]*__omwLocalMap[^"]*" "\$d\/openmw\.js"; then echo "FAIL/);
  const src = read(MW, 'localmap.cpp');
  const at = [...src.matchAll(/globalThis\.__omwLocalMap/g)].map((m) => src.slice(0, m.index));
  assert.equal(at.length, 1);
  for (const before of at) assert.ok(before.lastIndexOf('#ifdef OMW_TEST_HOOKS') > before.lastIndexOf('#endif'));
});

// CompositeMapRenderer::drawImplementation's own text, run on maps of one layer whose pipeline arrives in frame 3 and whose
// painting takes 2 ms each: 20 of them are far more than the timed queue may take in a frame.
const QUEUES = `
#include <algorithm>
#include <chrono>
#include <cstddef>
#include <cstdio>
#include <mutex>
#include <set>
#include <thread>
#include <vector>
namespace osg
{
    template <class T> struct ref_ptr
    {
        T* p = nullptr;
        ref_ptr(T* t = nullptr) : p(t) {}
        T& operator*() const { return *p; }
        T* operator->() const { return p; }
        bool operator<(const ref_ptr& o) const { return p < o.p; }
    };
    struct RenderInfo {};
    struct Timer { double time_s() const { return 1; } void setStartTick() {} };
}
struct CompositeMap { std::vector<int> mDrawables{ 1 }; std::size_t mCompiled = 0; bool mWaits = false; bool gone = false; };
struct CompositeMapRenderer
{
    float mTargetFrameRate = 120;
    double mMinimumTimeAvailable = 0.0025;
    mutable osg::Timer mTimer;
    typedef std::set<osg::ref_ptr<CompositeMap>> CompileSet;
    mutable CompileSet mCompileSet, mImmediateCompileSet;
    mutable std::mutex mMutex;
    mutable bool pipeline = true, framebuffer = true, waited = false;
    mutable int calls = 0;
    void compile(CompositeMap& m, osg::RenderInfo&) const
    {
        ++calls;
        m.mWaits = false;
        if (m.gone) { m.mCompiled = 1; return; }
        if (!framebuffer) return; // WebGL 2's own trouble: no progress, and nothing to wait for
        if (!pipeline) { waited = m.mWaits = true; return; }
        std::this_thread::sleep_for(std::chrono::milliseconds(2));
        m.mCompiled = 1;
    }
    void drawImplementation(osg::RenderInfo& renderInfo) const;
};
@BODY@
int main()
{
    osg::RenderInfo info;
    {
        CompositeMapRenderer r;
        std::vector<CompositeMap> maps(20);
        for (CompositeMap& m : maps) r.mImmediateCompileSet.insert(&m);
        int silent = 0;
        for (int frame = 0; frame < 6; ++frame)
        {
            r.pipeline = frame >= 3;
            r.waited = false;
            r.drawImplementation(info);
            const auto open = std::count_if(maps.begin(), maps.end(), [](const CompositeMap& m) { return !m.mCompiled; });
            if (open && !r.waited) ++silent;
        }
        std::printf("silent %d\\nleft %d\\n", silent, int(r.mImmediateCompileSet.size() + r.mCompileSet.size()));
    }
    {
        CompositeMapRenderer r;
        CompositeMap m;
        r.mImmediateCompileSet.insert(&m);
        r.pipeline = false;
        r.drawImplementation(info);
        m.gone = true;
        r.drawImplementation(info);
        std::printf("gone %d\\n", int(r.mImmediateCompileSet.size() + r.mCompileSet.size()));
    }
    {
        CompositeMapRenderer r;
        CompositeMap m;
        r.mImmediateCompileSet.insert(&m);
        r.framebuffer = false;
        r.drawImplementation(info);
        std::printf("webgl %d %d\\n", int(r.mImmediateCompileSet.size()), int(r.mCompileSet.size()));
    }
}
`;

test('OT3-1526: far land that waits for a pipeline is finished in the frame the pipeline arrives, so no frame shows it unfinished and says nothing', host, () => {
  const src = read(ROOT, 'openmw', 'components', 'terrain', 'compositemaprenderer.cpp');
  const from = src.indexOf('void CompositeMapRenderer::drawImplementation('), to = src.indexOf('void CompositeMapRenderer::compile(');
  assert.ok(from > 0 && to > from);
  const dir = tmpDir('compositequeues-');
  writeFileSync(join(dir, 't.cpp'), QUEUES.replace('@BODY@', () => src.slice(from, to)));
  const c = spawnSync(CXX, ['-std=c++20', '-pthread', join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr.slice(0, 2000));
  const out = spawnSync(join(dir, 't'), { encoding: 'utf8', timeout: 60_000 }).stdout.trim().split('\n');
  assert.deepEqual(out, ['silent 0', 'left 0', 'gone 0', 'webgl 0 1']);
  // What the stand-in for compile() above does is what the real one does.
  const compile = src.slice(to);
  srcMatch(compile, /^[^{]*\{\s*compositeMap\.mWaits = false;/);
  srcMatch(compile, /if \(WebGpu::compileCompositeMap\(compositeMap, renderInfo\)\)\s*\{\s*compositeMap\.mWaits = compositeMap\.mCompiled < compositeMap\.mDrawables\.size\(\);/);
});
