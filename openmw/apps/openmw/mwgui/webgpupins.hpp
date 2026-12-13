// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_MWGUI_WEBGPUPINS_H
#define OPENMW_MWGUI_WEBGPUPINS_H

// OT3-1794: the Options controls whose value becomes a shader define. The WebGPU renderer draws only
// with the WGSL modules baked for the page's values (wasm-build/webgpu/permutations.mjs), so any other
// value leaves every scene shader without a module and the world undrawn. On WebGPU the settings window
// disables these controls, and the page strips their saved values at boot (play/index.html
// omwPinnedUserSettings). Header-only and engine-free so the host test (server/test/webgpupins.test.ts)
// compiles it.

#include <string_view>

namespace MWGui::WebGpuPins
{
    // [category, setting] pairs a player could change in Options that feed a global or water define.
    inline constexpr std::string_view sPinned[][2] = {
        { "Shaders", "max lights" }, // maxLights
        { "Shaders", "clustered lighting" }, // lightingMethodClustered, useGPUShader4
        { "Shaders", "force per pixel lighting" }, // forcePPL
        { "Shaders", "classic falloff" }, // classicFalloff
        { "Shaders", "clamp lighting" }, // clamp
        { "Shaders", "particle point lighting" }, // particlePointLighting
        { "Water", "sunlight scattering" }, // sunlightScattering
        { "Water", "wobbly shores" }, // wobblyShores
        { "Water", "rain ripple detail" }, // rainRippleDetail
    };

    inline bool isPinned(std::string_view category, std::string_view name)
    {
        for (const auto& p : sPinned)
            if (p[0] == category && p[1] == name)
                return true;
        return false;
    }

    // The page's lighting values (play/index.html [Shaders] block), which the Lighting "Reset to defaults"
    // restores on the web instead of settings-default.cfg (max lights 16 there: fewer lamps than the page,
    // and on WebGPU a value the bundle has no modules for).
    inline constexpr int sPageMaxLights = 32;
    inline constexpr bool sPageForcePerPixelLighting = true;
    inline constexpr bool sPageClampLighting = false;
    inline constexpr bool sPageMatchSunlightToSun = true;
    inline constexpr float sPageMinimumInteriorBrightness = 0.25f;
}

#endif
