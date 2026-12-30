// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

#if @useGPUShader4
    #extension GL_EXT_gpu_shader4: require
#endif

#if @diffuseMap
varying vec2 diffuseMapUV;
#endif

#if @darkMap
varying vec2 darkMapUV;
#endif

#if @detailMap
varying vec2 detailMapUV;
#endif

#if @decalMap
varying vec2 decalMapUV;
#endif

#if @emissiveMap
varying vec2 emissiveMapUV;
#endif

#if @normalMap
varying vec2 normalMapUV;
#endif

#if @envMap || @glowMap
varying vec2 envMapUV;
#endif

#if @bumpMap
varying vec2 bumpMapUV;
#endif

#if @specularMap
varying vec2 specularMapUV;
#endif

#if @glossMap
varying vec2 glossMapUV;
#endif

#define PER_PIXEL_LIGHTING (@normalMap || @specularMap || @forcePPL)

#if !PER_PIXEL_LIGHTING
centroid varying vec3 shadedLighting;
centroid varying vec3 shadedSpecular;
centroid varying vec3 passLighting;
centroid varying vec3 passSpecular;
uniform float emissiveMult;
uniform float specStrength;
#include "lib/light/clamp.glsl"
#endif
varying vec3 passViewPos;
varying vec3 passNormal;
#if @normalMap || @diffuseParallax
varying vec4 passTangent;
#endif
#if @useGLES
// GLES has no gl_ClipVertex: emulate the water reflection/refraction clip plane by passing a
// world-space signed distance to the fragment shader, which discards clipped fragments.
varying float passClipDist;
uniform vec4 clipPlane;
#if !@particleOcclusion
uniform mat4 osg_ViewMatrixInverse;
#endif
#endif

#include "lib/core/vertex.h.glsl"

#include "vertexcolors.glsl"
#include "shadows_vertex.glsl"
#include "compatibility/normals.glsl"
#include "lib/view/depth.glsl"
#if @useGLES && !@particleOcclusion
#include "lib/util/windsway.glsl"
#endif

#if @particleOcclusion
varying vec3 orthoDepthMapCoord;

uniform mat4 depthSpaceMatrix;
uniform mat4 osg_ViewMatrixInverse;
#endif

uniform vec2 screenRes;

// OT3-1185 (FP1): the first-person arms and weapon draw in the front 1% of the depth range, so the
// world can never hide them (a claymore no longer sinks into the wall the player stands against).
// (0, 0), the scene root's default, changes nothing; NpcAnimation::setRenderBin sets (0.99, -0.99)
// on the first-person root with a standard depth buffer (window depth [0, 0.01]) or (0.99, 0.99)
// with reverse-Z (window depth [0.99, 1]): z' = z + y * w - x * z.
uniform vec2 viewmodelDepth;
#if (@shadows_enabled)
// OT3-1211: how much nearer to the light the first-person arms look their shade up; 0 for everything else.
uniform float viewmodelShade;
#endif
// OT3-1199: PBR-lite needs world up in view space (wetness, the hemisphere reflection).
#if @pbrLite && PER_PIXEL_LIGHTING
varying vec3 passPbrUp;
#if !@useGLES && !@particleOcclusion
uniform mat4 osg_ViewMatrixInverse;
#endif
#endif

void main(void)
{
#if @particleOcclusion
    mat4 model = osg_ViewMatrixInverse * gl_ModelViewMatrix;
    orthoDepthMapCoord = ((depthSpaceMatrix * model) * vec4(gl_Vertex.xyz, 1.0)).xyz;
#endif

    gl_Position = modelToClip(gl_Vertex);

    vec4 viewPos = modelToView(gl_Vertex);
#if @useGLES && !@particleOcclusion
    // OT3-1253: a plant's vertex bends with the wind (a move along the ground, turned into view space).
    if (gl_MultiTexCoord0.z > 0.0)
    {
        vec2 sway = omwWindSway((osg_ViewMatrixInverse * viewPos).xy, gl_MultiTexCoord0.z, length(viewPos.xyz));
        viewPos.xyz += vec3(sway, 0.0) * mat3(osg_ViewMatrixInverse);
        gl_Position = viewToClip(viewPos);
    }
#endif
#if @useGLES
    passClipDist = dot((osg_ViewMatrixInverse * viewPos).xyz, clipPlane.xyz) + clipPlane.w;
#else
    gl_ClipVertex = viewPos;
#endif
#if @pbrLite && PER_PIXEL_LIGHTING
    passPbrUp = vec3(osg_ViewMatrixInverse[0][2], osg_ViewMatrixInverse[1][2], osg_ViewMatrixInverse[2][2]);
#endif
    passColor = gl_Color;
    passViewPos = viewPos.xyz;
    passNormal = gl_Normal.xyz;
    normalToViewMatrix = gl_NormalMatrix;

#if @normalMap || @diffuseParallax
    passTangent = gl_MultiTexCoord7.xyzw;
    normalToViewMatrix *= generateTangentSpace(passTangent, passNormal);
#endif

#if @envMap || @glowMap || !PER_PIXEL_LIGHTING || @shadows_enabled
    vec3 viewNormal = normalize(gl_NormalMatrix * passNormal);
#endif

#if @envMap || @glowMap
    // OT3-1170: the enchantment glow (glowMap) takes the same sphere map coordinates.
    vec3 viewVec = normalize(viewPos.xyz);
    vec3 r = reflect( viewVec, viewNormal );
    float m = 2.0 * sqrt( r.x*r.x + r.y*r.y + (r.z+1.0)*(r.z+1.0) );
    envMapUV = vec2(r.x/m + 0.5, r.y/m + 0.5);
#endif

#if @diffuseMap
    diffuseMapUV = (gl_TextureMatrix[@diffuseMapUV] * gl_MultiTexCoord@diffuseMapUV).xy;
#endif

#if @darkMap
    darkMapUV = (gl_TextureMatrix[@darkMapUV] * gl_MultiTexCoord@darkMapUV).xy;
#endif

#if @detailMap
    detailMapUV = (gl_TextureMatrix[@detailMapUV] * gl_MultiTexCoord@detailMapUV).xy;
#endif

#if @decalMap
    decalMapUV = (gl_TextureMatrix[@decalMapUV] * gl_MultiTexCoord@decalMapUV).xy;
#endif

#if @emissiveMap
    emissiveMapUV = (gl_TextureMatrix[@emissiveMapUV] * gl_MultiTexCoord@emissiveMapUV).xy;
#endif

#if @normalMap
#if @normalMapFollowsDiffuse
    // OT3-1242 (WF0): a normal map the ShaderVisitor added for a diffuse that scrolls (a NIF
    // UVController: waterfalls, lava, force fields) has no TexMat of its own: it reads the
    // diffuse's animated coordinates, so the relief flows with the colour.
    normalMapUV = diffuseMapUV;
#else
    normalMapUV = (gl_TextureMatrix[@normalMapUV] * gl_MultiTexCoord@normalMapUV).xy;
#endif
#endif

#if @bumpMap
    bumpMapUV = (gl_TextureMatrix[@bumpMapUV] * gl_MultiTexCoord@bumpMapUV).xy;
#endif

#if @specularMap
#if @specularMapFollowsDiffuse
    specularMapUV = diffuseMapUV; // OT3-1242: an added specular map scrolls with its diffuse
#else
    specularMapUV = (gl_TextureMatrix[@specularMapUV] * gl_MultiTexCoord@specularMapUV).xy;
#endif
#endif

#if @glossMap
    glossMapUV = (gl_TextureMatrix[@glossMapUV] * gl_MultiTexCoord@glossMapUV).xy;
#endif

#if !PER_PIXEL_LIGHTING
    vec3 emissionColor = getEmissionColor().rgb;
    if (skipLighting())
    {
        shadedLighting = passLighting = emissionColor * emissiveMult;
        shadedSpecular = passSpecular = vec3(0.0);
    }
    else
    {
        // Handles edge case of off-screen vertices with clustered shading not being lit due to not mapping to any cluster
        vec2 screenCoord = clamp(clipToScreen(gl_Position), vec2(0.0), screenRes - vec2(1.0));
        float shininess = max(1e-4, gl_FrontMaterial.shininess);
        vec3 viewDir = normalize(passViewPos);
        vec3 diffuseColor = getDiffuseColor().rgb;
        vec3 ambientColor = getAmbientColor().rgb;
        vec3 specularColor = getSpecularColor().rgb;

        vec3 sunDiffuse, sunAmbient, sunSpecular, pointDiffuse, pointAmbient, pointSpecular;
        directionalLighting(viewDir, viewNormal, shininess, sunDiffuse, sunAmbient, sunSpecular);
        pointLighting(screenCoord, viewDir, passViewPos, viewNormal, shininess, pointDiffuse, pointAmbient, pointSpecular);
        pointDiffuse = dayCapPoint(pointDiffuse, sunDiffuse + sunAmbient); // OT3-1269 (unshadowed per vertex)
        shadedLighting = diffuseColor * pointDiffuse + ambientColor * (pointAmbient + sunAmbient) + emissionColor * emissiveMult;
        shadedSpecular = specularColor * pointSpecular * specStrength;
        passLighting = shadedLighting + diffuseColor * sunDiffuse;
        passSpecular = shadedSpecular + specularColor * sunSpecular * specStrength;
    }
    clampLighting(shadedLighting);
    clampLighting(passLighting);
#endif

#if (@shadows_enabled)
    vec4 shadePos = viewPos;
    // OT3-1211: the arms of first person look their shade up nearer to the light, past the player's own body, which casts one.
    if (viewmodelShade > 0.0)
    {
        vec3 away = vec3(shadowSpaceMatrix0[0].z, shadowSpaceMatrix0[1].z, shadowSpaceMatrix0[2].z); // from the light
        shadePos.xyz -= away * (viewmodelShade * inversesqrt(max(dot(away, away), 1e-20)));
    }
    setupShadowCoords(shadePos, viewNormal);
#endif

    // OT3-1185: last, after every use of gl_Position (clipToScreen above reads the unmoved one).
    gl_Position.z += viewmodelDepth.y * gl_Position.w - viewmodelDepth.x * gl_Position.z;
}
