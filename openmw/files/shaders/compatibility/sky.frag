// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

#include "lib/sky/passes.glsl"
#include "lib/util/dither.glsl"
#include "lib/sky/horizon.glsl"

uniform int pass;
uniform sampler2D diffuseMap;
uniform sampler2D maskMap;      // PASS_MOON
uniform float opacity;          // PASS_CLOUDS, PASS_ATMOSPHERE_NIGHT
uniform vec4 moonBlend;         // PASS_MOON
uniform vec4 atmosphereFade;    // PASS_MOON

varying vec2 diffuseMapUV;
varying vec4 passColor;

// GLES/WebGL2 has no fixed-function material; the struct-uniform bridge is not
// reliably fed for the sky's hand-built state. Use plain uniforms set by the sky updaters.
uniform vec4 skyMaterialEmission;
uniform vec4 skyMaterialDiffuse;

// OT3-2068: a field of small stars and a faint Milky Way over the vanilla night sky, on a dome of their
// own (sky.cpp createStarDome): the retail night dome's constellation patches overlap its base, so drawn
// with them every star there would double. starLayer is 1 on that dome only, 2 where it is a mesh. No texture, no asset.
uniform float starLayer;
varying vec3 passSkyDir;
varying vec3 passSkyLook;
#if @useGLES
uniform mat4 osg_ViewMatrixInverse;
#endif

const float STAR_GRID = 64.0;      // cells along half a cube face, at most one star in each
const float STAR_SHARE = 0.035;    // cells with a star: about 1700 above the horizon
const float STAR_RADIUS = 0.0015;  // radians: 1.5 pixels at 1080p

float omwStarHash(vec3 p)
{
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
}

// dir: the unit view direction in the dome's space. pixel: the angle one pixel covers there.
vec3 omwStarField(vec3 dir, float pixel)
{
    vec3 a = abs(dir);
    vec3 star = vec3(0.0);

    // a 2D grid on the cube face the direction goes through, so a star never leaves its own cell
    float side = a.z >= max(a.x, a.y) ? (dir.z < 0.0 ? 0.0 : 1.0) : a.x >= a.y ? (dir.x < 0.0 ? 2.0 : 3.0) : (dir.y < 0.0 ? 4.0 : 5.0);
    vec2 uv = side < 1.5 ? dir.xy / a.z : side < 3.5 ? dir.yz / a.x : dir.xz / a.y;
    vec2 cell = floor(uv * STAR_GRID);
    vec3 key = vec3(cell + 97.0, side * 41.0 + 13.0);
    float h = omwStarHash(key);
    if (h < STAR_SHARE)
    {
        vec2 at = (cell + 0.5 + 0.6 * (vec2(omwStarHash(key + 17.0), omwStarHash(key + 43.0)) - 0.5)) / STAR_GRID;
        float up = mod(side, 2.0) < 0.5 ? -1.0 : 1.0;
        vec3 centre = normalize(side < 1.5 ? vec3(at, up) : side < 3.5 ? vec3(up, at) : vec3(at.x, up, at.y));
        // never narrower than a pixel and a half, or it would blink as the view turns; fainter instead
        float radius = max(STAR_RADIUS, 1.4 * pixel);
        float dim = min(1.5 * STAR_RADIUS / radius, 1.0);
        float bright = omwStarHash(key + 71.0);
        float s = (1.0 - smoothstep(0.0, radius, distance(dir, centre))) * (0.18 + 0.82 * bright * bright * bright * bright) * dim * dim;
        star = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.72), omwStarHash(key + 5.0)) * s;
    }

    // the Milky Way: a soft band along one great circle, broken by slow waves of dust
    float off = dot(dir, vec3(0.349, 0.549, 0.759)) / 0.16;
    float band = exp(-off * off);
    float drift = sin(dot(dir, vec3(6.0, -4.0, 3.0)) + 2.4 * sin(dot(dir, vec3(-5.0, 9.0, 4.0))));
    float dust = 0.6 + 0.4 * drift * sin(dot(dir, vec3(11.0, 5.0, -8.0)) + 1.9 * drift);
    return star + vec3(0.55, 0.6, 0.75) * (band * dust * 0.06);
}

// OT3-3716 (?starlite=1), starLayer 2: the same field as a mesh (mwrender/starfield.hpp). colour: the star's, or the Milky Way's
// at this point; at: star radii from the star's middle, 0 all over the Milky Way; pixel: the radii one pixel covers there.
vec3 omwStarQuad(vec3 colour, vec2 at, float pixel)
{
    float radius = max(1.0, 1.4 * pixel);
    float dim = min(1.5 / radius, 1.0);
    return colour * ((1.0 - smoothstep(0.0, radius, length(at))) * dim * dim);
}

void paintAtmosphere(inout vec4 color)
{
#if @useGLES
    if (gl_Fog.density != 0.0) // OT3-1209
    {
        color = vec4(airAlong(passSkyLook, osg_ViewMatrixInverse), 1.0);
        return;
    }
#endif
    color = skyMaterialEmission;
    color.a *= passColor.a;
}

void paintAtmosphereNight(inout vec4 color)
{
    if (starLayer > 1.5)
    {
        float pixel = max(length(dFdx(diffuseMapUV)), length(dFdy(diffuseMapUV)));
        color = vec4(omwStarQuad(passColor.rgb, diffuseMapUV, pixel), passColor.a * opacity);
        return;
    }
    if (starLayer > 0.5)
    {
        vec3 dir = normalize(passSkyDir);
        color = vec4(omwStarField(dir, max(length(dFdx(dir)), length(dFdy(dir)))), passColor.a * opacity);
        return;
    }
    color = texture2D(diffuseMap, diffuseMapUV);
    color.a *= passColor.a * opacity;
}

void paintClouds(inout vec4 color)
{
    color = texture2D(diffuseMap, diffuseMapUV);
    float thin = 1.0 - color.a;
    color.a *= passColor.a * opacity;
    color.xyz = clamp(color.xyz * skyMaterialEmission.xyz, 0.0, 1.0);

#if @useGLES
    if (gl_Fog.density != 0.0)
    {
        // OT3-1218: the sun shines through where the cloud is thin, so its edges toward the sun are bright.
        float rim = (1.0 - sun_diffuse.w) * skyGlow(airToSun(normalize(passSkyLook))) * thin * thin;
        color.xyz += sun_diffuse.xyz * (vec3(1.0) - color.xyz) * (0.6 * rim);
        // The lowest rows go over into the sky behind them, whatever colour it has there.
        color = mix(vec4(airAlong(passSkyLook, osg_ViewMatrixInverse), color.a), color, passColor.a);
        return;
    }
#endif

    // ease transition between clear color and atmosphere/clouds
    color = mix(vec4(gl_Fog.color.xyz, color.a), color, passColor.a);
}

void paintMoon(inout vec4 color)
{
    vec4 phase = texture2D(diffuseMap, diffuseMapUV);
    vec4 mask = texture2D(maskMap, diffuseMapUV);

    // Morrowind does this in two passes

    // First pass: moon shadow, normal blending (src alpha, 1 - src alpha)
    // dst.rgb = mask.rgb * mask.a + dst.rgb * (1 - mask.a)
    // Second pass: moon phase, additive blending (src alpha, 1)
    // dst.rgb += phase.rgb * phase.a

    // The same is doable in a single pass through premultiplied alpha blending
    // color.rgb = mask.rgb * mask.a + phase.rgb * phase.a
    // color.a = mask.a
    // dst.rgb = color.rgb + dst.rgb * (1 - color.a)

    vec3 maskTinted = mask.rgb * atmosphereFade.rgb;
#if @useGLES
    if (gl_Fog.density != 0.0) // OT3-1209: a moon's dark part hides the stars and has the colour of the sky around it
        maskTinted = mask.rgb * airAlong(passSkyLook, osg_ViewMatrixInverse);
#endif
    float maskAlpha = mask.a * atmosphereFade.a;
    vec3 phaseTinted = phase.rgb * moonBlend.rgb;
    float phaseAlpha = phase.a * atmosphereFade.a;

    color.rgb = maskTinted * maskAlpha + phaseTinted * phaseAlpha;
    color.a = maskAlpha;
}

void paintSun(inout vec4 color)
{
    color = texture2D(diffuseMap, diffuseMapUV);
    color.a *= skyMaterialDiffuse.a;
}

void paintSunglare(inout vec4 color)
{
    color = skyMaterialEmission;
    color.a = skyMaterialDiffuse.a;
}

void processSunflashQuery()
{
    const float threshold = 0.8;

    if (texture2D(diffuseMap, diffuseMapUV).a <= threshold)
        discard;
}

void main()
{
    vec4 color = vec4(0.0);

    if (pass == PASS_ATMOSPHERE)
        paintAtmosphere(color);
    else if (pass == PASS_ATMOSPHERE_NIGHT)
        paintAtmosphereNight(color);
    else if (pass == PASS_CLOUDS)
        paintClouds(color);
    else if (pass == PASS_MOON)
        paintMoon(color);
    else if (pass == PASS_SUN)
        paintSun(color);
    else if (pass == PASS_SUNGLARE)
        paintSunglare(color);
    else if (pass == PASS_SUNFLASH_QUERY)
    {
        processSunflashQuery();
        return;
    }

#if @sceneDither
    // OT3-1104: half an 8-bit step of screen-fixed noise before the 8-bit scene write (lib/util/dither.glsl):
    // the night sky's gradient is the darkest one in the frame.
    color.rgb += omw_dither(gl_FragCoord.xy);
#endif

    gl_FragData[0] = color;
}
