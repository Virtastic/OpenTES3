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
    //  - the WebGL2 renderer: the WebGPU renderer's post targets are fixed at rgba8 today
    //    (wasm-build/webgpu/wg_post.cpp), so a WebGPU boot keeps RGBA8 (the WG10 mirror is open work).
    // With the float target on, the scene dither (OT3-1104, @sceneDither) is off: the 16-bit target
    // keeps the dark levels the dither exists to spread, and the white point of the adjustments
    // pass's shoulder curve (uWhite) is [Post Processing] web white point instead of 1 (identity).
    inline bool floatScene(bool setting, bool hasColorBufferFloat, bool webGpuRenderer)
    {
        return setting && hasColorBufferFloat && !webGpuRenderer;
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
                    if (typeof GLctx !== 'undefined' && GLctx && GLctx.getExtension('EXT_color_buffer_float')) r |= 1;
                    var w = (typeof window !== 'undefined') ? window.__omwRenderer : null;
                    if (w && w.chosen === 'webgpu') r |= 2;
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
