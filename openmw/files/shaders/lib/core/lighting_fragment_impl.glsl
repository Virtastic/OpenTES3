// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OMW_GUARD_LIB_CORE_LIGHTING_FRAGMENT_IMPL_GLSL
#define OMW_GUARD_LIB_CORE_LIGHTING_FRAGMENT_IMPL_GLSL
#if @useGPUShader4
    #extension GL_EXT_gpu_shader4: require
#endif

#if @lightingMethodClustered
    #include "lib/light/bindings.glsl"
#else
    #include "lib/light/bindings-legacy.glsl"
#endif

#include "lib/light/util.glsl"
#include "lib/light/clamp.glsl"
#if @weatherLight
#include "lib/light/skylight.glsl"
// OT3-1175: the weather's share of the sun that is a direct beam (1 outdoors on a sunny day and in
// interiors), and the view matrix to find the sky overhead in view space.
uniform float sunDirectness;
uniform mat4 osg_ViewMatrix;
#endif

uniform float near;
uniform vec2 screenRes;
uniform vec3 gridSize;

void doLighting(vec2 screenCoord, vec3 viewPos, vec3 viewNormal, float shininess, float shadowing, out vec3 diffuseLight, out vec3 ambientLight, out vec3 specularLight) {
    vec3 viewDir = normalize(viewPos);
    shininess = max(shininess, 1e-4);

    diffuseLight = vec3(0.0);
    ambientLight = vec3(0.0);
    specularLight = vec3(0.0);

    calcDirectionalLighting(sun, viewDir, viewNormal, shininess, diffuseLight, ambientLight, specularLight);

#if @weatherLight
    // The shadow map only shades the direct share; the sky share is unshadowed (specular already follows sunVis).
    vec3 viewUp = (osg_ViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
    diffuseLight = sunSkySplit(diffuseLight, sun.diffuse.xyz, shadowing, sunDirectness, viewNormal, viewUp);
#else
    diffuseLight *= shadowing;
#endif
    specularLight *= shadowing;
    // OT3-1269: the shadowed sun plus ambient, before the point lights add to diffuseLight.
    vec3 sunDiffuse = diffuseLight;
    vec3 sunBase = diffuseLight + ambientLight;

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

        calcPointLighting(light, viewDir, viewPos, viewNormal, shininess, diffuseLight, ambientLight, specularLight);
    }
    diffuseLight = sunDiffuse + dayCapPoint(diffuseLight - sunDiffuse, sunBase);
}

#if @pbrLite
// ---- OT3-1199 PBR-lite (begin) ----------------------------------------------------------------
// doLighting's loop with lib/light/pbrlite_brdf.glsl's GGX highlight in place of Blinn-Phong: the
// highlight is f0-coloured and scaled by `painted` (M2), widened per point light as a sphere (G1),
// and `glassLight` gathers the light coming through glass toward the eye (G2, OT3-1243; only when
// `glass` > 0, a per-draw uniform branch).
#include "lib/light/pbrlite_brdf.glsl"

void doLightingPbr(vec2 screenCoord, vec3 viewPos, vec3 viewNormal, vec3 f0, float alpha, float painted, float glass, float shadowing, out vec3 diffuseLight, out vec3 ambientLight, out vec3 specularLight, out vec3 glassLight) {
    vec3 viewDir = normalize(viewPos);

    diffuseLight = vec3(0.0);
    ambientLight = vec3(0.0);
    specularLight = vec3(0.0);
    glassLight = vec3(0.0);

    vec3 sunDir = normalize(sun.position.xyz);
    ambientLight += sun.ambient.xyz;
    vec3 sunDiffuse = sun.diffuse.xyz * lambert(viewNormal, sunDir, viewDir);
#if @weatherLight
    // OT3-1175 as in doLighting: only the direct share is shadowed (OT3-1065 integration).
    vec3 viewUp = (osg_ViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
    diffuseLight += sunSkySplit(sunDiffuse, sun.diffuse.xyz, shadowing, sunDirectness, viewNormal, viewUp);
#else
    diffuseLight += sunDiffuse * shadowing;
#endif
    specularLight += sun.specular.xyz * pbrSpecular(f0, alpha, viewNormal, viewDir, sunDir) * shadowing;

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
        vec3 lightPos = light.position.xyz - viewPos;
        float lightDistance = length(lightPos);
#if !@classicFalloff
        if (lightDistance > light.radius)
            continue;
#endif
        vec3 lightDir = lightPos / lightDistance;
        float attenuation = calcAttenuation(light, lightDistance) * clusterFade(viewPos, light.radius);
        diffuseLight += light.diffuse.xyz * lambert(viewNormal, lightDir, viewDir) * attenuation;
        ambientLight += light.ambient.xyz * attenuation;
        specularLight += light.specular.xyz * pbrSpecular(f0, pbrSphereAlpha(alpha, lightDistance), viewNormal, viewDir, lightDir) * attenuation;
        if (glass > 0.0)
        {
            float through = max(dot(viewDir, lightDir), 0.0);
            through *= through;
            glassLight += light.diffuse.xyz * (through * through) * attenuation;
        }
    }
    specularLight *= painted;
}
// ---- OT3-1199 PBR-lite (end) ------------------------------------------------------------------
#endif

#if @lightingMethodClustered
vec3 doSpecularLighting(vec2 screenCoord, vec3 viewPos, vec3 viewNormal) {
    vec3 specular = vec3(0.0);
    vec3 viewDir = normalize(viewPos);
    float shininess = 50.0;

    LightGrid grid = lightGrid[getClusterTileIndex(screenRes, gridSize, near, screenCoord, viewPos.z)];
    for (uint i = 0u; i < grid.count; ++i) {
        PointLight light = pointLight[lightIndexList[grid.offset + i]];

        vec3 lightPos = light.position.xyz - viewPos;
        float lightDistance = length(lightPos);
        vec3 lightDir = lightPos / lightDistance;
        float attenuation = calcAttenuation(light, lightDistance) * clusterFade(viewPos, light.radius);
        specular += light.specular.xyz * specularIntensity(viewNormal, viewDir, shininess, lightDir) * attenuation;
    }

    return specular;
}
#else
vec3 doSpecularLighting(vec2 screenCoord, vec3 viewPos, vec3 viewNormal) { return vec3(0.0); }
#endif
#endif
