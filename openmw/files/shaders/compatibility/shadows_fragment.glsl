// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#define SHADOWS @shadows_enabled

#if SHADOWS
    uniform float maximumShadowMapDistance;
    uniform float shadowFadeStart;
    // OT3-1065 SW2 (r3): frame uniforms (FRAME_BLOCK), never defines: 4 = 4-tap PCF on cascade 0,
    // anything else (1, or 0 when unset) one tap. shadowMapTexel = 1 / map resolution.
    uniform float shadowPcfTaps;
    uniform float shadowMapTexel;
    @foreach shadow_texture_unit_index @shadow_texture_unit_list
        uniform sampler2DShadow shadowTexture@shadow_texture_unit_index;
        varying vec4 shadowSpaceCoords@shadow_texture_unit_index;

#if @perspectiveShadowMaps
        varying vec4 shadowRegionCoords@shadow_texture_unit_index;
#endif
    @endforeach
#endif // SHADOWS

// distance: the fragment's distance from the eye (OT3-1042: every caller passes the radial distance,
// so the fade is a circle round the player that turning does not move).
float unshadowedLightRatio(float distance)
{
    float shadowing = 1.0;
#if SHADOWS
#if @limitShadowMapDistance
    float fade = clamp((distance - shadowFadeStart) / (maximumShadowMapDistance - shadowFadeStart), 0.0, 1.0);
    if (fade == 1.0)
        return shadowing;
#endif
    // OT3-1048: cascades with a blend band. Upstream took the first cascade whose inner 90% held the
    // fragment (the min with the ones before it in their outer 5%), so a spot switched resolution
    // in one pixel: the seam that "swam" as the camera moved and put the web on one cascade. Each
    // cascade now takes the share of the fragment that lies in its inner region, ramping from 0 at
    // the inner edge (5% from the map's border) to 1 one band (CASCADE_BLEND of the map) further
    // in; the rest goes to the next cascade, and what no inner region takes, to the last cascade
    // sampled (so one cascade shades exactly as before). Deep inside cascade 0 that is one sample;
    // in the band, two, mixed by the distance to the edge.
    const float CASCADE_BLEND = 0.1;
    float remaining = 1.0;
    float blended = 0.0;
    float lastSample = 1.0;
    @foreach shadow_texture_unit_index @shadow_texture_unit_list
        if (remaining > 0.0)
        {
            vec3 shadowXYZ = shadowSpaceCoords@shadow_texture_unit_index.xyz / shadowSpaceCoords@shadow_texture_unit_index.w;
#if @perspectiveShadowMaps
            vec3 shadowRegionXYZ = shadowRegionCoords@shadow_texture_unit_index.xyz / shadowRegionCoords@shadow_texture_unit_index.w;
#endif
            if (all(lessThan(shadowXYZ.xy, vec2(1.0, 1.0))) && all(greaterThan(shadowXYZ.xy, vec2(0.0, 0.0))))
            {
#if @shadow_texture_unit_index == 0
                // OT3-1065 SW2: cascade 0 only (the near band, where the stair-stepped edge is seen),
                // four compare taps on a +-0.5 texel grid, each a hardware 2x2 bilinear compare: an
                // effective 3x3 soft edge. Far cascades and low (pcf taps = 1) keep one tap. A uniform
                // branch (shadowPcfTaps is the same for every pixel of the draw).
                if (shadowPcfTaps > 3.5)
                {
                    float pcfOff = 0.5 * shadowMapTexel;
                    lastSample = 0.25 * (
                        shadow2D(shadowTexture@shadow_texture_unit_index, vec3(shadowXYZ.xy + vec2(-pcfOff, -pcfOff), shadowXYZ.z)).r
                        + shadow2D(shadowTexture@shadow_texture_unit_index, vec3(shadowXYZ.xy + vec2(pcfOff, -pcfOff), shadowXYZ.z)).r
                        + shadow2D(shadowTexture@shadow_texture_unit_index, vec3(shadowXYZ.xy + vec2(-pcfOff, pcfOff), shadowXYZ.z)).r
                        + shadow2D(shadowTexture@shadow_texture_unit_index, vec3(shadowXYZ.xy + vec2(pcfOff, pcfOff), shadowXYZ.z)).r);
                }
                else
#endif
                lastSample = shadow2DProj(shadowTexture@shadow_texture_unit_index, shadowSpaceCoords@shadow_texture_unit_index).r;

                vec2 edge2 = min(shadowXYZ.xy - vec2(0.05, 0.05), vec2(0.95, 0.95) - shadowXYZ.xy);
                float weight = clamp(min(edge2.x, edge2.y) / CASCADE_BLEND, 0.0, 1.0);
                if (shadowXYZ.z >= 1.0 || shadowXYZ.z <= 0.0)
                    weight = 0.0;
#if @perspectiveShadowMaps
                if (!(all(lessThan(shadowRegionXYZ, vec3(1.0, 1.0, 1.0))) && all(greaterThan(shadowRegionXYZ.xy, vec2(-1.0, -1.0)))))
                    weight = 0.0;
#endif
                blended += remaining * weight * lastSample;
                remaining *= 1.0 - weight;
            }
        }
    @endforeach
    shadowing = blended + remaining * lastSample;
#if @limitShadowMapDistance
    shadowing = mix(shadowing, 1.0, fade);
#endif
#endif // SHADOWS
    return shadowing;
}

void applyShadowDebugOverlay()
{
#if SHADOWS && @useShadowDebugOverlay
    bool doneOverlay = false;
    float colourIndex = 0.0;
    @foreach shadow_texture_unit_index @shadow_texture_unit_list
        if (!doneOverlay)
        {
            vec3 shadowXYZ = shadowSpaceCoords@shadow_texture_unit_index.xyz / shadowSpaceCoords@shadow_texture_unit_index.w;
#if @perspectiveShadowMaps
            vec3 shadowRegionXYZ = shadowRegionCoords@shadow_texture_unit_index.xyz / shadowRegionCoords@shadow_texture_unit_index.w;
#endif
            if (all(lessThan(shadowXYZ.xy, vec2(1.0, 1.0))) && all(greaterThan(shadowXYZ.xy, vec2(0.0, 0.0))))
            {
                colourIndex = mod(@shadow_texture_unit_index.0, 3.0);
                if (colourIndex < 1.0)
                    gl_FragData[0].x += 0.1;
                else if (colourIndex < 2.0)
                    gl_FragData[0].y += 0.1;
                else
                    gl_FragData[0].z += 0.1;

                doneOverlay = all(lessThan(shadowXYZ, vec3(0.95, 0.95, 1.0))) && all(greaterThan(shadowXYZ, vec3(0.05, 0.05, 0.0)));
#if @perspectiveShadowMaps
                doneOverlay = doneOverlay && all(lessThan(shadowRegionXYZ.xyz, vec3(1.0, 1.0, 1.0))) && all(greaterThan(shadowRegionXYZ.xy, vec2(-1.0, -1.0)));
#endif
            }
        }
    @endforeach
#endif // SHADOWS
}
