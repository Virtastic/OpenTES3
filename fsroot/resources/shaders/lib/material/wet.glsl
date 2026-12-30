#ifndef LIB_MATERIAL_WET
#define LIB_MATERIAL_WET

// OT3-1238 (?dryroof=1): what stands under a roof does not get wet in rain. The place in the world is looked up in a map of the
// roofs around the camera, so it is the same from every side and on both renderers. The part of OT3-1250's wet.glsl (branch
// ot3-fan-b6-weather) that concerns roofs; at that merge the branch's file replaces this one.
uniform sampler2D wetCoverMap; // mwrender/raincover.cpp: the height of the roof above each point, 0 = open sky

const float WET_COVER_SIZE = 128.0; // components/sceneutil/wetground.hpp sCoverSize, sCoverStep, sCoverLowest
const float WET_COVER_STEP = 64.0;
const float WET_COVER_LOWEST = 8192.0;

float wetRoof(vec2 point)
{
#if @useGLES
    vec2 code = textureLod(wetCoverMap, (point + 0.5) / WET_COVER_SIZE, 0.0).xy;
    return dot(code, vec2(255.0, 65280.0)) - WET_COVER_LOWEST;
#else
    return -WET_COVER_LOWEST;
#endif
}

// 1 under the sky, 0 under a roof; soft over the step of the map, open where the map ends.
float wetOpenSky(vec3 worldPos, float eyeDistance)
{
    if (eyeDistance > 3700.0)
        return 1.0;
    vec2 at = worldPos.xy / WET_COVER_STEP;
    vec2 i = floor(at);
    vec2 f = at - i;
    f = f * f * (3.0 - 2.0 * f);
    vec4 roofs = vec4(wetRoof(i), wetRoof(i + vec2(1.0, 0.0)), wetRoof(i + vec2(0.0, 1.0)), wetRoof(i + vec2(1.0, 1.0)));
    vec4 open = smoothstep(vec4(-130.0), vec4(-70.0), vec4(worldPos.z) - roofs);
    return mix(mix(mix(open.x, open.y, f.x), mix(open.z, open.w, f.x), f.y), 1.0, smoothstep(3000.0, 3700.0, eyeDistance));
}

#endif
