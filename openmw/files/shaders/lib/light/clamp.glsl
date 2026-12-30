// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OMW_GUARD_LIB_LIGHT_CLAMP_GLSL
#define OMW_GUARD_LIB_LIGHT_CLAMP_GLSL
// Set per cell by RenderingManager: 0 indoors; outdoors 1 = the lamps' cap below, 2 = the whole sum's too (OT3-2456), 1.25 = the
// lamps' and snowLight's (OT3-1317). A spell effect or a flame carries its own: 2, or 3 and more = it glows (objects.frag, OT3-1213).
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
// OT3-1213: a flame that glows (from 4 on) is no lamp's level: its light is what it is indoors, and clampLighting stops the sum at 1.
vec3 dayCapPoint(vec3 point, vec3 sunBase)
{
    if (webDayCap > 3.5)
        return point;
    vec3 head = max(vec3(0.0), vec3(1.0) - sunBase);
    vec3 capped = head * (vec3(1.0) - exp(-max(point, vec3(0.0)) / max(head, vec3(1e-3))));
    return mix(point, capped, min(webDayCap, 1.0));
}

// OT3-1317 (?snowsoft=1, Solstheim): sun and sky together reach 1.4 to 1.55 by day, and the display curve pressed all of the
// snow's paint into its last steps: a white sheet. On pale paint the light above 1 is held within SNOW_ROOM, so the paint stays
// under the curve's bend. By the paint's darkest channel: snow is pale in all three; wood, rock and grass keep their light.
// The colour of the light stays. Scalar twin: SceneUtil::WebClamps::snowLight.
const float SNOW_ROOM = 0.25;
vec3 snowLight(vec3 paint, vec3 lighting)
{
    float most = max(max(lighting.r, lighting.g), lighting.b);
    if (webDayCap < 1.1 || webDayCap > 1.5 || most <= 1.0)
        return lighting;
    float pale = smoothstep(0.40, 0.75, min(min(paint.r, paint.g), paint.b));
    float held = 1.0 + SNOW_ROOM * (1.0 - exp((1.0 - most) / SNOW_ROOM));
    return lighting * mix(1.0, held / most, pale);
}
#endif
