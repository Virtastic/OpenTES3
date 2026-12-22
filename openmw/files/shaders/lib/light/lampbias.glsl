// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef LIB_LIGHT_LAMPBIAS
#define LIB_LIGHT_LAMPBIAS

// OT3-1178: indoors the room's light comes from Morrowind's fixed diagonal and the shadow map from the lamps
// (components/sceneutil/lampaim.hpp). Where a body turns from the lamp it stands in its own shade, but the room's light
// may fall on that side in full, so the shade ended in a hard line across it. Under one light it never shows: there the
// light itself has faded out by then. So a side turned from the lamp is looked up nearer to the lamp, past its own body
// (reach units), and keeps the room's light; what faces the lamp by 3 degrees or more is looked up where it is, and all
// shadows on it stay. Moving along the light changes no position in the map.
// depthRow: the way from the lamp, any length. Plain arithmetic: wasm-build/lampbias-hosttest compiles this file.
vec3 lampShadowOffset(vec3 normal, vec3 depthRow, float reach)
{
    vec3 away = depthRow * inversesqrt(max(dot(depthRow, depthRow), 1e-20)); // 0 where no map was ever cast
    return away * (-reach * clamp((dot(normal, away) + 0.05) * 8.0, 0.0, 1.0));
}

#endif
