// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-252 (WG10): ping-pong target selection (the pingpongcanvas.cpp rules) and the MSAA-under-post
// plan (WebGL2 keeps its rule, WebGPU resolves colour in the pass and depth with a shader).

#include "../wg_post.hpp"
#include "check.hpp"

using namespace omw::wg::post;

static std::vector<PassDesc> tech(int passes, int rtMask = 0)
{
    std::vector<PassDesc> v(passes);
    for (int i = 0; i < passes; ++i)
        v[i].hasRenderTarget = (rtMask >> i) & 1;
    return v;
}

static void singleTechnique()
{
    // One technique, one pass: reads the scene, writes the canvas.
    auto p = planPingPong({ tech(1) });
    CHECK(p.size() == 1);
    CHECK(p[0].lastShader == Scene && p[0].lastPass == Scene && p[0].dst == Canvas);

    // One technique, three passes: two intermediates ping-pong, the last goes to the canvas.
    p = planPingPong({ tech(3) });
    CHECK(p[0].dst == PingPong1 && p[0].lastPass == Scene);
    CHECK(p[1].dst == PingPong2 && p[1].lastPass == PingPong1);
    CHECK(p[2].dst == Canvas && p[2].lastPass == PingPong2 && p[2].lastShader == Scene);
}

static void chain()
{
    // adjustments (1 pass) -> bloomlinear (render-target passes, then a composite) -> a 2-pass tail.
    auto p = planPingPong({ tech(1), tech(4, 0b0111), tech(2) });
    CHECK(p.size() == 7);
    // adjustments: not the last technique, its last pass ends in buffer[0] = 1.
    CHECK(p[0].dst == PingPong1 && p[0].lastShader == Scene);
    // bloom: RT passes write their own targets and see adjustments' output as last shader.
    for (int i = 1; i <= 3; ++i)
    {
        CHECK(p[i].dst == OwnRenderTarget);
        CHECK(p[i].lastShader == PingPong1);
    }
    // bloom's composite is its last pass: buffers[1] = {0, 2} -> writes 0.
    CHECK(p[4].dst == PingPong0 && p[4].lastShader == PingPong1 && p[4].lastPass == PingPong1);
    // the tail: buffers[0] = {1, 2}; first pass writes 1, last (resolve of the last technique) the canvas.
    CHECK(p[5].dst == PingPong1 && p[5].lastShader == PingPong0);
    CHECK(p[6].dst == Canvas && p[6].lastPass == PingPong1 && p[6].lastShader == PingPong0);
}

static void resolveRules()
{
    // The resolve is the LAST pass without a render target (Fx::Technique::compile).
    CHECK(resolvePassIndex(tech(3, 0b100)) == 1);
    CHECK(resolvePassIndex(tech(3, 0b111)) == 3);
    // A trailing render-target pass after the resolve still writes its own target.
    auto p = planPingPong({ tech(3, 0b100) });
    CHECK(p[1].dst == Canvas && p[2].dst == OwnRenderTarget);
    // Exactly one pass reaches the canvas when the last technique has a resolve.
    p = planPingPong({ tech(2), tech(1), tech(3, 0b001) });
    int canvas = 0;
    for (const PassIO& io : p)
        canvas += io.dst == Canvas;
    CHECK(canvas == 1);
}

// WebGPU rule: a pass may not sample the texture it renders into. Every chain shape up to
// 4 techniques of up to 4 passes with any render-target mask.
static void noFeedbackAnyChain()
{
    int chains = 0;
    for (int nt = 1; nt <= 4; ++nt)
        for (int shape = 0; shape < 4096; shape += 7)
        {
            std::vector<std::vector<PassDesc>> t;
            int s = shape;
            for (int k = 0; k < nt; ++k)
            {
                const int passes = 1 + (s & 3);
                s >>= 2;
                t.push_back(tech(passes, (s * 5 + k) & ((1 << passes) - 1)));
            }
            auto p = planPingPong(t);
            for (const PassIO& io : p)
            {
                if (io.dst >= 0)
                {
                    CHECK(io.dst != io.lastPass);
                    CHECK(io.dst != io.lastShader);
                }
                CHECK(io.dst != Scene); // the scene colour is never overwritten by post
            }
            ++chains;
        }
    CHECK(chains > 1000);
}

static void msaa()
{
    // WebGL2: the existing rule, byte for byte: single-sample under post, no normals target.
    MsaaPlan gl = planMsaa(Renderer::WebGL2, 4, true, true, false);
    CHECK(gl.sceneSamples == 1 && !gl.colourResolve && gl.depth == DepthResolve::None && !gl.normalsTarget);
    MsaaPlan glNoPost = planMsaa(Renderer::WebGL2, 4, false, false, false);
    CHECK(glNoPost.sceneSamples == 4 && glNoPost.colourResolve && glNoPost.depth == DepthResolve::None);

    // WebGPU: MSAA and post together; depth resolved by shader; nearest under reversed Z = max.
    MsaaPlan gpu = planMsaa(Renderer::WebGPU, 4, true, true, true);
    CHECK(gpu.sceneSamples == 4 && gpu.colourResolve && gpu.depth == DepthResolve::NearestMax && gpu.normalsTarget);
    CHECK(planMsaa(Renderer::WebGPU, 4, true, false, false).depth == DepthResolve::NearestMin);
    // No MSAA requested: no resolve of anything, depth straight to the sampled texture.
    MsaaPlan one = planMsaa(Renderer::WebGPU, 0, true, false, true);
    CHECK(one.sceneSamples == 1 && !one.colourResolve && one.depth == DepthResolve::None);
    // No post: colour resolve only, depth is never sampled.
    CHECK(planMsaa(Renderer::WebGPU, 8, false, false, true).depth == DepthResolve::None);
    // Sample counts WebGPU accepts: 1 and 4 only.
    const int settings[] = { 0, 1, 2, 4, 8, 16 };
    for (int s : settings)
    {
        const int n = webgpuSamples(s);
        CHECK(n == 1 || n == 4);
        CHECK((s > 1) == (n == 4));
    }
}

int main()
{
    singleTechnique();
    chain();
    resolveRules();
    noFeedbackAnyChain();
    msaa();
    return CHECK_DONE();
}
