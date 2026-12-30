// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWRENDER_WEBSCENE_H
#define OPENMW_MWRENDER_WEBSCENE_H

namespace MWRender::WebScene
{
    // OT3-1110: the web scene's colour target. Upstream (and the web until now) renders the scene
    // into Tex_Scene as 8-bit RGBA, so everything above 1.0 clips (lamp pools, the sun on light
    // stone) and the gamma pass lifts quantized dark levels (OT3-1104). [Post Processing] web float
    // scene (default false) asks for RGBA16F instead. It is used only where it can work:
    //  - the WebGL2 context renders to float targets (EXT_color_buffer_float; the page fetches it
    //    at context creation, play/index.html), else the RGBA8 target stays;
    //  - or the WebGPU renderer, where rgba16float is a core render target format (no extension):
    //    the bridge creates its post targets in Tex_Scene's format (wgpu_scene.cpp ensurePostTargets,
    //    scene_logic renderTargetFormat: GL_RGBA16F -> rgba16float) and the scene pipelines take the
    //    target's format (beginPostScenePass), so both renderers draw the same float scene.
    // With the float target on, the scene dither (OT3-1104, @sceneDither) is off: the 16-bit target
    // keeps the dark levels the dither exists to spread, and the white point of the adjustments
    // pass's shoulder curve (uWhite) is [Post Processing] web white point instead of 1 (identity).
    inline bool floatScene(bool setting, bool hasColorBufferFloat, bool webGpuRenderer)
    {
        return setting && (hasColorBufferFloat || webGpuRenderer);
    }

    // OT3-1110 step 2: the filmic curve (adjustments.omwfx adjFilmic: Khronos PBR Neutral on
    // linearised values with its toe off, E4 of docs/graphics-overhaul fog-exterior-aerial-weather,
    // and the exposure from the sun and ambient colours). Only on a float scene: on 8 bits nothing
    // exceeds 1, and the vanilla look stays exactly as it was.
    /// OT3-2529: how strongly a scene lit above 1 is dimmed before the curve (adjustments' uKeyStrength): a clear noon to
    /// 0.90, or to 0.96 with [Post Processing] web day colour. The sky is never lit above 1, and 0.90 greys it.
    inline float keyStrength(bool dayColour)
    {
        return dayColour ? 0.1f : 0.3f;
    }

    /// OT3-2898: adjustments' uFilmic: 0 = no curve, 1 = the curve, 2 = the curve with lamplight gold and not pink
    /// ([Post Processing] web lamp colour).
    inline float filmicMode(bool curve, bool lampColour)
    {
        return !curve ? 0.0f : lampColour ? 2.0f : 1.0f;
    }

    inline bool filmic(bool setting, bool floatSceneActive)
    {
        return setting && floatSceneActive;
    }

    // OT3-1110 step 3: eye adaptation (shaders/eyeadapt.omwfx, an internal technique before the
    // chain): the log-average luminance of the frame, adapted over time and clamped. Only on a
    // float scene, where the brightened darks keep their levels and the dimmed highlights exist.
    inline bool eyeAdaptation(bool setting, bool floatSceneActive)
    {
        return setting && floatSceneActive;
    }

    // OT3-3770 (?snoweye=1): the mean brightness above which the eye closes (eyeadapt.omwfx uHigh). Open snow at noon has 0.52 to
    // 0.79, a clear sky one looks up at 0.69, both by count: at 0.45 they are dimmed by up to a stop, and everything with them.
    inline float eyeHigh(bool snowEye)
    {
        return snowEye ? 0.75f : 0.45f;
    }

    // The scene dither's define: on when the setting asks for it and the target is 8-bit.
    inline bool sceneDither(bool ditherSetting, bool floatSceneActive)
    {
        return ditherSetting && !floatSceneActive;
    }

    // The adjustments pass's white point: the scene value the shoulder curve maps to 1.0. 1.0 (the
    // identity) on an 8-bit scene, where nothing exceeds 1; else the setting, never below 1.
    inline float whitePoint(float setting, bool floatSceneActive)
    {
        if (!floatSceneActive || !(setting > 1.0f))
            return 1.0f;
        return setting > 16.0f ? 16.0f : setting;
    }
}

#ifdef __EMSCRIPTEN__
#include <emscripten.h>

#include <components/debug/debuglog.hpp>
#include <components/settings/values.hpp>

namespace MWRender::WebScene
{
    // Whether this boot renders the scene to RGBA16F: decided once (the first call, after the GL
    // context exists) and logged as "[pp] scene target rgba16f|rgba8 (...)".
    inline bool floatSceneActive()
    {
        static const bool active = [] {
            const bool setting = Settings::postProcessing().mWebFloatScene;
            // clang-format off
            const int probe = EM_ASM_INT({
                var r = 0;
                try {
                    var w = (typeof window !== 'undefined') ? window.__omwRenderer : null;
                    if (w && w.chosen === 'webgpu') r |= 2;
                    // OT3-2730: the page's contexts, current or not. GLctx is undefined here: osgViewer's realize()
                    // releases the context after its operations and the first question comes before the first frame,
                    // so WebGL2 was told no on every machine.
                    for (var h in GL.contexts)
                        if (GL.contexts[h] && GL.contexts[h].GLctx.getExtension('EXT_color_buffer_float')) r |= 1;
                } catch (e) {}
                return r;
            });
            // clang-format on
            const bool hasExt = (probe & 1) != 0;
            const bool webGpu = (probe & 2) != 0;
            const bool on = floatScene(setting, hasExt, webGpu);
            Log(Debug::Info) << "[pp] scene target " << (on ? "rgba16f" : "rgba8") << " (web float scene "
                             << (setting ? "on" : "off") << ", EXT_color_buffer_float "
                             << (hasExt ? "yes" : "no") << ", renderer " << (webGpu ? "webgpu" : "webgl2") << ")";
            return on;
        }();
        return active;
    }
}
#endif

#endif
