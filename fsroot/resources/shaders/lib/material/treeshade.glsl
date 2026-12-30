#ifndef LIB_MATERIAL_TREESHADE
#define LIB_MATERIAL_TREESHADE

// OT3-1275 (?treeshade=1): the round shade painted on the land under a tree is what the crown takes of the sky. The land's
// vertex colour holds the paint without it, and in its alpha the share of the sky left open (components/esmterrain/treeshade.hpp;
// 1 everywhere without the switch, and then all of this changes nothing). Colour x alpha is the paint as the game has it.
// The ambient light takes the whole of it. The sun's light takes none where the sun's beam and the real shadow of the tree
// are both there: in the reach of the shadow map, under a clear sky. Where the shadow fades out, and under a veiled sun,
// it takes it back by the same measure, so the far wood and a grey day look as before.
// Guard: lib/core/lighting_fragment_impl.glsl declares it too, and on the web both end in one merged shader.
#if @weatherLight
#ifndef OMW_SUN_DIRECTNESS
#define OMW_SUN_DIRECTNESS
uniform float sunDirectness;
#endif
#endif

float sunOpenShare(float skyShare, float eyeDistance)
{
    float painted = 1.0;
#if @shadows_enabled
#if @limitShadowMapDistance
    painted = clamp((eyeDistance - shadowFadeStart) / (maximumShadowMapDistance - shadowFadeStart), 0.0, 1.0);
#else
    painted = 0.0;
#endif
#if @weatherLight
    painted = max(painted, 1.0 - sunDirectness);
#endif
#endif
    return 1.0 - (1.0 - skyShare) * painted;
}

#endif
