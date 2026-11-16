// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// OT3-252 (WG10): post-processing on WebGPU, the renderer-independent part. Pure C++17, no
// webgpu.h (host test: wasm-build/webgpu/test/wg_post_test.cpp).
//
// 1. The ping-pong plan: which texture each omwfx pass reads as omw_SamplerLastShader /
//    omw_SamplerLastPass and which it writes. It restates the selection in
//    openmw/apps/openmw/mwrender/pingpongcanvas.cpp (three FBOs, the `buffers` table, lastDraw /
//    lastShader, the resolve pass of the last technique) so the WebGPU recording draws the same
//    chain the GL path does. WebGPU makes one property a hard rule that GL tolerated: a pass may
//    not sample the texture it renders into (a usage conflict fails validation), so the host
//    test checks it over every chain shape.
// 2. The MSAA plan: WebGL2 keeps its rule (single-sample scene under post-processing, because it
//    cannot resolve multisampled depth). WebGPU renders the scene multisampled under post too:
//    colour (and normals) resolve in the pass through resolveTarget, depth through a small
//    shader pass that reads texture_depth_multisampled_2d (wg_post.cpp).

#pragma once

#include <array>
#include <cstddef>
#include <utility>
#include <vector>

namespace omw::wg::post
{
    // ---- ping-pong -----------------------------------------------------------------------------

    // A texture in the chain: the scene colour, one of the three ping-pong targets, the canvas
    // (the final output), or the pass's own render target (an omwfx `render_target`).
    enum Target : int
    {
        Scene = -1,
        Canvas = -2,
        OwnRenderTarget = -3,
        PingPong0 = 0,
        PingPong1 = 1,
        PingPong2 = 2,
    };

    struct PassDesc
    {
        bool hasRenderTarget = false; // SubPass::mRenderTarget
    };

    struct PassIO
    {
        int lastShader; // omw_SamplerLastShader: output of the previous technique
        int lastPass;   // omw_SamplerLastPass: output of the previous pass
        int dst;        // where this pass draws
    };

    // Fx::Technique::compile: the last pass without a render target is the technique's resolve.
    inline std::size_t resolvePassIndex(const std::vector<PassDesc>& passes)
    {
        for (std::size_t i = passes.size(); i-- > 0;)
            if (!passes[i].hasRenderTarget)
                return i;
        return passes.size(); // none
    }

    // The plan for the enabled techniques (PingPongCanvas::drawImplementation's `filtered`), in
    // order. One PassIO per pass, techniques concatenated.
    inline std::vector<PassIO> planPingPong(const std::vector<std::vector<PassDesc>>& techniques)
    {
        // `buffers` in pingpongcanvas.cpp: for the FBO a technique ended in, the other two.
        constexpr std::array<std::array<int, 2>, 3> buffers = { { { 1, 2 }, { 0, 2 }, { 0, 1 } } };
        std::array<int, 2> buffer = buffers[0];
        int lastDraw = Scene;
        int lastShader = Scene;
        std::vector<PassIO> out;
        for (std::size_t t = 0; t < techniques.size(); ++t)
        {
            const std::vector<PassDesc>& passes = techniques[t];
            const std::size_t resolve = resolvePassIndex(passes);
            const bool lastTechnique = t + 1 == techniques.size();
            for (std::size_t p = 0; p < passes.size(); ++p)
            {
                PassIO io{ lastShader, lastDraw, Scene };
                const bool lastPass = p + 1 == passes.size();
                if (passes[p].hasRenderTarget)
                    io.dst = OwnRenderTarget;
                else if (p == resolve && lastTechnique)
                    io.dst = Canvas;
                else if (lastPass)
                {
                    lastDraw = buffer[0];
                    lastShader = buffer[0];
                    io.dst = buffer[0];
                    buffer = buffers[lastShader];
                }
                else
                {
                    io.dst = buffer[0];
                    lastDraw = buffer[0];
                    std::swap(buffer[0], buffer[1]);
                }
                out.push_back(io);
            }
        }
        return out;
    }

    // ---- MSAA under post -----------------------------------------------------------------------

    enum class Renderer
    {
        WebGL2,
        WebGPU,
    };

    enum class DepthResolve
    {
        None,       // single-sample scene: depth goes straight to the sampled texture
        NearestMin, // standard Z: the nearest sample is the smallest depth
        NearestMax, // reversed Z (the WebGPU scene, wg_shadows.hpp): the nearest is the largest
    };

    struct MsaaPlan
    {
        int sceneSamples;       // sample count of the scene colour/depth attachments
        bool colourResolve;     // resolve colour (and normals) through resolveTarget in the scene pass
        DepthResolve depth;     // how the multisampled depth reaches the post-processing depth texture
        bool normalsTarget;     // a second colour attachment for omw_SamplerNormals
    };

    // WebGPU core supports sample counts 1 and 4 only. The [Video] antialiasing setting is
    // 0/2/4/8/16; anything above 1 becomes 4 (the nearest count every adapter has).
    inline int webgpuSamples(int requested)
    {
        return requested > 1 ? 4 : 1;
    }

    inline MsaaPlan planMsaa(Renderer r, int requestedSamples, bool postProcessing, bool normalsRequested,
        bool reversedZ)
    {
        MsaaPlan p{ 1, false, DepthResolve::None, false };
        if (r == Renderer::WebGL2)
        {
            // Unchanged web rule (postprocessor.cpp createObjectsForFrame): single-sample under
            // post-processing; normals MRT off (the indexed-blend bug, postprocessor.cpp:208).
            p.sceneSamples = postProcessing ? 1 : (requestedSamples > 1 ? requestedSamples : 1);
            p.colourResolve = !postProcessing && p.sceneSamples > 1;
            return p;
        }
        p.sceneSamples = webgpuSamples(requestedSamples);
        p.colourResolve = p.sceneSamples > 1;
        if (postProcessing && p.sceneSamples > 1)
            p.depth = reversedZ ? DepthResolve::NearestMax : DepthResolve::NearestMin;
        // WebGPU has per-attachment blend state and writeMask in the pipeline, so the indexed-blend
        // problem that turned normals off on WebGL2 does not exist: give omwfx the target when a
        // technique asks for it.
        p.normalsTarget = postProcessing && normalsRequested;
        return p;
    }
}
