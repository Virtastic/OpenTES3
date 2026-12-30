// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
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
    // `smoothed` (OT3-3672, PingPongCanvas::smoothsFirst): the pass that would draw the canvas draws the free ping-pong
    // target instead, named here; the caller then stretches that over the canvas.
    inline std::vector<PassIO> planPingPong(
        const std::vector<std::vector<PassDesc>>& techniques, int* smoothed = nullptr)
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
                else if (p == resolve && lastTechnique && smoothed)
                    io.dst = *smoothed = buffer[0];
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

    // OT3-3639: the ping-pong textures the plan draws into, bit 0 to 2. Only these are made.
    inline unsigned workMask(const std::vector<PassIO>& plan)
    {
        unsigned mask = 0;
        for (const PassIO& io : plan)
            if (io.dst >= PingPong0 && io.dst <= PingPong2)
                mask |= 1u << io.dst;
        return mask;
    }
    constexpr unsigned kAllWork = 7;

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
        NearestMax, // reversed Z (the engine's in the browser, OT3-922): the nearest is the largest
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

    // The plan of the WebGPU scene pass that renders into the post targets. Its depth carries the
    // ENGINE's convention, not one the bridge imposes (OT3-922: the bridge leaves a ZERO_TO_ONE
    // reversed projection alone, AutoDepth's mirrored compares apply, and the scene camera clears
    // to depth.cpp setCameraClearDepth's value). In the browser the engine runs reverse-Z
    // (Chrome's WebGL2 has EXT_clip_control: SceneUtil::AutoDepth::isReversed()), so the nearest
    // sample is the LARGEST depth and the background is the cleared 0. A resolve that kept the
    // minimum there would hand omwfx the farthest sample of every edge pixel, the sky's 0 along
    // every silhouette (bloomlinear's is_sky test, debug's depth view).
    inline MsaaPlan planPostScene(int requestedSamples, bool normals, bool engineReversedZ)
    {
        return planMsaa(Renderer::WebGPU, requestedSamples, true, normals, engineReversedZ);
    }

    // CPU twin of wg_post.cpp kDepthResolveWgsl (one pixel): the sample the resolve keeps.
    inline float resolveNearest(const float* samples, int n, DepthResolve how)
    {
        float d = samples[0];
        for (int s = 1; s < n; ++s)
            d = how == DepthResolve::NearestMax ? (samples[s] > d ? samples[s] : d)
                                                : (samples[s] < d ? samples[s] : d);
        return d;
    }

    // WebGPU rejects a pipeline with alphaToCoverageEnabled at sample count 1; GL ignores the mode
    // without a multisampled target. So the pipeline gets it only when the pass is multisampled.
    inline bool alphaToCoverageAllowed(bool requested, int samples)
    {
        return requested && samples > 1;
    }

    // ---- the WebGPU frame around the chain (OT3-252, the bridge's recordPostCanvas) --------------

    // PingPongCanvas::drawImplementation: the techniques whose flags the mask does not exclude, in
    // order; with post-processing off or none left, the scene is only copied to the canvas.
    inline std::vector<std::size_t> filterTechniques(const std::vector<unsigned>& flags, unsigned mask)
    {
        std::vector<std::size_t> out;
        for (std::size_t i = 0; i < flags.size(); ++i)
            if (!(mask & flags[i]))
                out.push_back(i);
        return out;
    }

    inline bool copyOnly(bool postProcessing, std::size_t filteredTechniques)
    {
        return !postProcessing || filteredTechniques == 0;
    }

    // omw_wgFlipY for a pass (wgsl-prep.mjs clipFlip): the omwfx vertex stages write clip space
    // with no projection matrix, so the render-texture y flip of wg_conventions.hpp reaches them
    // only through this flag: 1 into a texture (ping-pong, own render target), 0 into the canvas.
    inline float clipFlipFor(int dst)
    {
        return dst == Canvas ? 0.f : 1.f;
    }

    // Where an omwfx sampler unit reads from on WebGPU. The units are PostProcessor::TextureUnits
    // (the bridge static_asserts them).
    enum class UnitSource
    {
        State,       // the pass's own state (technique textures, render targets): as OSG applied it
        White,       // the scene's default texture (no eye adaptation on WebGPU: luminance 1)
        SceneColour, // the post targets (Scene::postTexture)
        Depth,
        Normals,
        PingPong0,
        PingPong1,
        PingPong2,
        Neutral, // 1x1 (0, 0, 0, 1): what DistortionCallback clears its target to (no offset)
        // OT3-963: this frame's Tex_Distortion, which the bridge recorded the distortion bin into
        // (not a post target: the bridge hands the texture itself; Scene::postTexture has no slot).
        Distortion,
    };
    constexpr unsigned kUnitLastShader = 0, kUnitLastPass = 1, kUnitDepth = 2, kUnitEyeAdaptation = 3,
                       kUnitNormals = 4, kUnitDistortion = 5;

    inline UnitSource sourceForTarget(int target)
    {
        if (target == Scene)
            return UnitSource::SceneColour;
        if (target >= PingPong0 && target <= PingPong2)
            return static_cast<UnitSource>(static_cast<int>(UnitSource::PingPong0) + target);
        return UnitSource::White; // the canvas or an own target is never an input (noFeedback test)
    }

    // `distortion`: the distortion bin was recorded into this frame's Tex_Distortion (OT3-963); without
    // it the target holds no draw this frame, which reads exactly as the neutral texture.
    inline UnitSource sourceForUnit(unsigned unit, const PassIO& io, bool normals, bool distortion = false)
    {
        switch (unit)
        {
            case kUnitLastShader:
                return sourceForTarget(io.lastShader);
            case kUnitLastPass:
                return sourceForTarget(io.lastPass);
            case kUnitDepth:
                // GL binds the opaque depth (Tex_OpaqueDepth, copied before the transparent bin);
                // WebGPU binds the scene pass's depth after the whole scene (transparents rarely
                // write depth).
                return UnitSource::Depth;
            case kUnitEyeAdaptation:
                return UnitSource::White;
            case kUnitNormals:
                return normals ? UnitSource::Normals : UnitSource::Neutral;
            case kUnitDistortion:
                // OT3-963: the distortion bin's own target (DistortionCallback's FBO_Distortion) when
                // the bridge recorded the bin into it this frame; else what DistortionCallback clears
                // it to, the neutral (0, 0, 0, 1): no offset, internal_distortion an identity.
                return distortion ? UnitSource::Distortion : UnitSource::Neutral;
            default:
                return UnitSource::State;
        }
    }

    // Load/store of the scene pass that renders into the post targets. The pass can be split
    // (a compute dispatch inside the camera, Scene::dispatch reopens it with load ops), so the
    // multisampled colour is stored, not discarded, and every segment resolves again.
    struct ScenePassOps
    {
        bool colourClear;
        bool depthClear;
        bool multisampled;   // draw into sceneColourMs / depthMs
        bool resolveColour;  // resolveTarget = the single-sample texture post samples
        bool storeMsColour;  // keep the multisampled colour for a reopened segment
        bool resolveDepth;   // encodeDepthResolve before the first post pass
    };

    inline ScenePassOps scenePassOps(const MsaaPlan& p, bool clearColour, bool clearDepth)
    {
        const bool ms = p.sceneSamples > 1;
        return ScenePassOps{ clearColour, clearDepth, ms, ms && p.colourResolve, ms, ms && p.depth != DepthResolve::None };
    }

    // OT3-984: how the scene's depth so far reaches the opaque-depth texture (GL's Tex_OpaqueDepth,
    // which soft particles and the distortion bin sample) at the transparent bin, in the middle of
    // the scene pass. Single-sample: a copyTextureToTexture of the scene depth (both depth32float,
    // one size: WebGPU copies a depth texture only whole and only to the same format and sample
    // count). Multisampled: the depth-resolve pass (texture_depth_multisampled_2d -> frag_depth),
    // keeping the nearest sample under the engine's convention as the post resolve does
    // (opaqueDepthNearest: max under the browser's reverse-Z). None: there is no depth to read.
    enum class OpaqueDepthWrite
    {
        None,
        Copy,
        Resolve,
    };

    inline OpaqueDepthWrite opaqueDepthWrite(const MsaaPlan& p, bool haveDepth, bool haveMsDepth)
    {
        if (p.sceneSamples > 1)
            return haveMsDepth ? OpaqueDepthWrite::Resolve : OpaqueDepthWrite::None;
        return haveDepth ? OpaqueDepthWrite::Copy : OpaqueDepthWrite::None;
    }

    // The resolve keeps the post plan's nearest sample; a multisampled plan always has one
    // (planMsaa), and reverse-Z is what the browser runs if it ever did not.
    inline bool opaqueDepthNearestIsMax(const MsaaPlan& p)
    {
        return p.depth != DepthResolve::NearestMin;
    }
}
