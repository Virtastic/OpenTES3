// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OMW_GUARD_LIB_LIGHT_CLAMP_GLSL
#define OMW_GUARD_LIB_LIGHT_CLAMP_GLSL
// Set per cell by RenderingManager: 0 indoors; outdoors 1 = the lamps' cap below, 2 = the whole sum's too (OT3-2456).
uniform float webDayCap;

void clampLighting(inout vec3 lighting)
{
#if @clamp
    lighting = clamp(lighting, vec3(0.0), vec3(1.0));
#elif @particle && @webParticleClamp
    // OT3-1188 FL1: a flame or spell sprite never draws brighter than its texture.
    lighting = clamp(lighting, vec3(0.0), vec3(1.0));
#else
    lighting = max(lighting, 0.0);
    // OT3-2456: the original stops the sum at 1, painted shade included, so a shaded place keeps its light.
    if (webDayCap > 1.5)
        lighting = min(lighting, vec3(1.0));
#endif
}

// OT3-1269 MD3+LE1: outdoors (webDayCap 1 or more) the point lights' sum
// rolls off into the headroom the sun and ambient leave below 1 instead of adding on top of full
// daylight: a lamp's pool fades by day and shows at dusk, as in the original's clamped sum. Soft knee
// (about the sum while it is small, at most the headroom). Indoors webDayCap is 0: unchanged.
// Scalar twin: SceneUtil::WebClamps::dayCapPoint (components/sceneutil/webclamps.hpp).
vec3 dayCapPoint(vec3 point, vec3 sunBase)
{
    vec3 head = max(vec3(0.0), vec3(1.0) - sunBase);
    vec3 capped = head * (vec3(1.0) - exp(-max(point, vec3(0.0)) / max(head, vec3(1e-3))));
    return mix(point, capped, min(webDayCap, 1.0));
}
#endif
