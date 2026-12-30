// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OMW_GUARD_LIB_CORE_LIGHTING_VERTEX_IMPL_GLSL
#define OMW_GUARD_LIB_CORE_LIGHTING_VERTEX_IMPL_GLSL
#if @useGPUShader4
    #extension GL_EXT_gpu_shader4: require
#endif

#if @lightingMethodClustered
    #include "lib/light/bindings.glsl"
#else
    #include "lib/light/bindings-legacy.glsl"
#endif

#include "lib/light/util.glsl"

uniform float near;
uniform vec2 screenRes;
uniform vec3 gridSize;

void directionalLighting(vec3 viewDir, vec3 viewNormal, float shininess, out vec3 diffuseLight, out vec3 ambientLight, out vec3 specularLight)
{
    diffuseLight = vec3(0.0);
    ambientLight = vec3(0.0);
    specularLight = vec3(0.0);

    calcDirectionalLighting(sun, viewDir, viewNormal, shininess, diffuseLight, ambientLight, specularLight);
}

void pointLighting(vec2 screenCoord, vec3 viewDir, vec3 viewPos, vec3 viewNormal, float shininess, out vec3 diffuseLight, out vec3 ambientLight, out vec3 specularLight)
{
    diffuseLight = vec3(0.0);
    ambientLight = vec3(0.0);
    specularLight = vec3(0.0);
    float roomShare = 1.0; // OT3-1249: the room's own light is not in this sum, so only the lamps' bounce is less

#if (@simpleLighting || (@particle && !@particlePointLighting)) && !@rainPointLighting
    return;
#endif

#if @lightingMethodClustered
    LightGrid grid = lightGrid[getClusterTileIndex(screenRes, gridSize, near, screenCoord, viewPos.z)];
    for (uint i = 0u; i < grid.count; ++i) {
        PointLight light = pointLight[lightIndexList[grid.offset + i]];
#else
    for (int i = 0; i < PointLightCount; ++i) {
        PointLight light = PointLight(
            vec4(lcalcPosition(i), 1.0),
            vec4(lcalcDiffuse(i), 0.0),
            vec4(lcalcAmbient(i), 0.0),
            lcalcSpecular(i),
            lcalcConstantAttenuation(i),
            lcalcLinearAttenuation(i),
            lcalcQuadraticAttenuation(i),
            lcalcRadius(i)
        );
#endif

#if @rainPointLighting
        // OT3-1232: a drop has no side that faces the lamp. It throws the light all round, and three times as much onward: rain
        // shines before a lantern, not beside one who holds it.
        vec3 toLight = normalize(light.position.xyz - viewPos), drop = vec3(0.0);
        calcPointLighting(light, viewDir, viewPos, toLight, shininess, drop, ambientLight, specularLight, roomShare);
        diffuseLight += drop * (1.0 + 2.0 * pow(max(dot(viewDir, toLight), 0.0), 8.0));
#else
        calcPointLighting(light, viewDir, viewPos, viewNormal, shininess, diffuseLight, ambientLight, specularLight, roomShare);
#endif
    }
    ambientLight *= roomShare;
}
#endif
