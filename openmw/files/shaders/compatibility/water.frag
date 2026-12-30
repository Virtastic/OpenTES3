// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

#if @useGPUShader4
    #extension GL_EXT_gpu_shader4: require
#endif

#include "lib/core/fragment.h.glsl"

// Inspired by Blender GLSL Water by martinsh ( https://devlog-martinsh.blogspot.de/2012/07/waterundewater-shader-wip.html )

// tweakables -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --

const float VISIBILITY = 2500.0;
const float VISIBILITY_DEPTH = VISIBILITY * 1.5;
const float DEPTH_FADE = 0.15;

const vec2 BIG_WAVES = vec2(0.1, 0.1); // strength of big waves
const vec2 MID_WAVES = vec2(0.1, 0.1); // strength of middle sized waves
const vec2 MID_WAVES_RAIN = vec2(0.2, 0.2);
const vec2 SMALL_WAVES = vec2(0.1, 0.1); // strength of small waves
const vec2 SMALL_WAVES_RAIN = vec2(0.3, 0.3);

const float WAVE_CHOPPYNESS = 0.05;                // wave choppyness
const float WAVE_SCALE = 75.0;                     // overall wave scale

const float BUMP = 0.5;                            // overall water surface bumpiness
const float BUMP_RAIN = 2.5;
const float REFL_BUMP = 0.10;                      // reflection distortion amount
const float REFR_BUMP = 0.07;                      // refraction distortion amount

#if @sunlightScattering
const float SCATTER_AMOUNT = 0.3;                  // amount of sunlight scattering
const vec3 SCATTER_COLOUR = vec3(0.0,1.0,0.95);    // colour of sunlight scattering
const vec3 SUN_EXT = vec3(0.45, 0.55, 0.68);       // sunlight extinction
#endif

const float SUN_SPEC_FADING_THRESHOLD = 0.15;       // visibility at which sun specularity starts to fade
const float SPEC_HARDNESS = 256.0;                 // specular highlights hardness
const float SPEC_BUMPINESS = 5.0;                  // surface bumpiness boost for specular
const float SPEC_BRIGHTNESS = 1.5;                 // boosts the brightness of the specular highlights

const float BUMP_SUPPRESS_DEPTH = 300.0;           // at what water depth bumpmap will be suppressed for reflections and refractions (prevents artifacts at shores)
const float REFR_FOG_DISTORT_DISTANCE = 3000.0;    // at what distance refraction fog will be calculated using real water depth instead of distorted depth (prevents splotchy shores)

const vec2 WIND_DIR = vec2(0.5f, -0.8f);
const float WIND_SPEED = 0.2f;

const vec3 WATER_COLOR = vec3(0.090195, 0.115685, 0.12745);

#if @wobblyShores
const float WOBBLY_SHORE_FADE_DISTANCE = 6200.0;   // fade out wobbly shores to mask precision errors, the effect is almost impossible to see at a distance
#endif

// -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -

// OT3-2066: the sea follows the weather's wind (water.cpp, from waterlook.hpp Sea). x: the sea state, 0 calm
// (Clear, Cloudy) to 1 (Ashstorm, Blight, Blizzard), eased; y: the wave travel the wind added so far, on
// top of the calm drift; z: 1 = the far sea takes a larger octave (mid and high). All 0 = the calm sea.
// The travel is summed on the CPU: a speed that changes, times the clock, would race the whole sea
// sideways for as long as the weather changes.
uniform vec4 waterSea;
const float WAVE_CHOPPYNESS_STORM = 0.12;
const float SEA_FAR_START = 6000.0; // the wave map repeats every 3600 units: from here it reads as a grid
const float SEA_FAR_END = 16000.0;

vec2 normalCoords(vec2 uv, float scale, float speed, float time, float timer1, float timer2, vec3 previousNormal)
{
  return uv * (WAVE_SCALE * scale) + WIND_DIR * ((time * WIND_SPEED + sign(time) * waterSea.y) * speed)
      - (previousNormal.xy/previousNormal.zz) * mix(WAVE_CHOPPYNESS, WAVE_CHOPPYNESS_STORM, waterSea.x) + vec2(time * timer1,time * timer2);
}

uniform sampler2D rippleMap;
uniform vec3 playerPos;

varying vec3 worldPos;

varying vec2 rippleMapUV;

varying vec4 position;
varying float linearDepth;

uniform sampler2D normalMap;

uniform float osg_SimulationTime;

uniform float near;
uniform float far;

uniform float rainIntensity;

uniform vec2 screenRes;

#define PER_PIXEL_LIGHTING 0

#include "lib/water/fresnel.glsl"
#include "lib/water/rain_ripples.glsl"
#include "lib/view/depth.glsl"
#include "lib/light/struct.glsl"

#include "shadows_fragment.glsl"
#include "fog.glsl"
#include "lib/util/dither.glsl"

// ---- OT3 realistic water (OT3-1306, OT3-1315, OT3-1147, OT3-1356): uniforms ----
#if @webWaterRealism
#include "lib/water/caustics.glsl"
#include "lib/water/fallfoam.glsl"
// x caustic strength (setting x the water class's share; 0 = off), y colour (1 = absorption, region
// colour, Snell's ring), z shore foam (0 = off), w shore tint (OT3-2067, 0 = off). Set each frame by
// water.cpp (RainSettingsUpdater).
uniform vec4 waterLook;
uniform vec3 waterAbsorb;      // Beer-Lambert k per unit, per channel (the class's k per metre / 70)
uniform vec3 waterDeep;        // the class's deep (in-scattered) colour, linear
uniform vec3 underwaterColour; // U2's fog colour under water (the depths seen beyond Snell's window)
const float CAUSTIC_SCALE = 1.0 / 180.0;
const float CAUSTIC_FADE_DEPTH = 350.0; // caustics fade by e over 5 m of water above the floor
const float FOAM_DEPTH = 28.0;          // the foam band: vertical water depth under 0.4 m
// OT3-2067: the shallows' tint, by vertical water depth: from the waterline up to NEAR, full to FROM, gone at TO.
const float SHORE_TINT_NEAR = 30.0;
const float SHORE_TINT_FROM = 60.0;
const float SHORE_TINT_TO = 220.0;      // about 3 m
const float SHORE_SOFT_DEPTH = 6.0;     // the waterline fades into the floor over the first 8 cm
#endif
// ---- end OT3 realistic water ----

#if @useGLES
// Guard: the linked-shader merge can pull this block in more than once per compiled unit.
#ifndef OMW_SUN_UNIFORMS
#define OMW_SUN_UNIFORMS
uniform vec4 sun_position;
uniform vec4 sun_diffuse;
uniform vec4 sun_ambient;
uniform vec4 sun_specular;
#define sun DirectionalLight(sun_position, sun_diffuse, sun_ambient, sun_specular)
#endif
#else
uniform DirectionalLight sun;
#endif

// OT3-1517 IW1: interior water. waterInterior 1 drops the fixed interior "sun" glint (and its scattering, via
// sunSpec.a) and lights the surface with the nearest lamps that reach it, picked on the CPU (water.cpp,
// components/sceneutil/waterlamps.hpp). Exterior or [Water] web interior lamp glint = false: 0 and count 0, the
// stock path. Constant bound 4 with an early break: no texture sampling in the loop (WebGL2 and FXC safe).
uniform float waterInterior;
uniform int waterLightCount;
uniform vec4 waterLights[4];      // view-space position .xyz, radius .w
uniform vec4 waterLightColors[4]; // specular .rgb

const float WATER_LAMP_HARDNESS = 200.0;

vec3 waterLampSpecular(vec3 viewPos, vec3 viewNormal)
{
    vec3 sum = vec3(0.0);
    vec3 v = normalize(-viewPos);
    for (int i = 0; i < 4; ++i)
    {
        if (i >= waterLightCount)
            break;
        vec3 toLight = waterLights[i].xyz - viewPos;
        float d = length(toLight);
        float r = waterLights[i].w;
        // the light manager's own edge fade, so a lamp entering or leaving the 4 does not pop at its edge
        float fade = 1.0 - smoothstep(0.75 * r, r, d);
        vec3 h = normalize(toLight / max(d, 0.0001) + v);
        sum += pow(max(dot(viewNormal, h), 0.0), WATER_LAMP_HARDNESS) * fade * waterLightColors[i].rgb;
    }
    return sum;
}

void main(void)
{
    vec2 UV = worldPos.xy / (8192.0*5.0) * 3.0;

    // OT3-1042: the shadow fade is by the fragment's true distance from the eye, not its view depth:
    // by depth, turning in place swept the fade line across the ground (a spot at the screen edge sits
    // ~1.4x nearer in depth than in the centre), so shadows came and went with no one moving.
    float shadow = unshadowedLightRatio(distance(position.xyz, (gl_ModelViewMatrixInverse * vec4(0.0, 0.0, 0.0, 1.0)).xyz));

    vec2 screenCoords = gl_FragCoord.xy / screenRes;

    #define waterTimer osg_SimulationTime

    vec3 normal0 = 2.0 * texture2D(normalMap,normalCoords(UV, 0.05, 0.04, waterTimer, -0.015, -0.005, vec3(0.0,0.0,0.0))).rgb - 1.0;
    vec3 normal1 = 2.0 * texture2D(normalMap,normalCoords(UV, 0.1,  0.08, waterTimer,  0.02,   0.015, normal0)).rgb - 1.0;
    vec3 normal2 = 2.0 * texture2D(normalMap,normalCoords(UV, 0.25, 0.07, waterTimer, -0.04,  -0.03,  normal1)).rgb - 1.0;
    vec3 normal3 = 2.0 * texture2D(normalMap,normalCoords(UV, 0.5,  0.09, waterTimer,  0.03,   0.04,  normal2)).rgb - 1.0;
    vec3 normal4 = 2.0 * texture2D(normalMap,normalCoords(UV, 1.0,  0.4,  waterTimer, -0.02,   0.1,   normal3)).rgb - 1.0;
    vec3 normal5 = 2.0 * texture2D(normalMap,normalCoords(UV, 2.0,  0.7,  waterTimer,  0.1,   -0.06,  normal4)).rgb - 1.0;

    vec4 rainRipple;

    if (rainIntensity > 0.01)
        rainRipple = rainCombined(position.xy/1000.0, waterTimer) * clamp(rainIntensity, 0.0, 1.0);
    else
        rainRipple = vec4(0.0);

    vec3 rippleAdd = rainRipple.xyz * 10.0;

    float distToCenter = length(rippleMapUV - vec2(0.5));
    float blendClose = smoothstep(0.001, 0.02, distToCenter);
    float blendFar = 1.0 - smoothstep(0.3, 0.4, distToCenter);
    float distortionLevel = 2.0;
    vec4 rippleTexel = texture2D(rippleMap, rippleMapUV); // height now, height before, slope
    rippleAdd += distortionLevel * vec3(rippleTexel.ba * blendFar * blendClose, 0.0);

    vec2 bigWaves = BIG_WAVES * (1.0 + 1.5 * waterSea.x);
    vec2 midWaves = mix(MID_WAVES, MID_WAVES_RAIN, rainIntensity) * (1.0 + waterSea.x);
    vec2 smallWaves = mix(SMALL_WAVES, SMALL_WAVES_RAIN, rainIntensity);
    float bump = max(mix(BUMP,BUMP_RAIN,rainIntensity), BUMP * (1.0 + 1.2 * waterSea.x));

    vec3 normal = (normal0 * bigWaves.x + normal1 * bigWaves.y + normal2 * midWaves.x +
                   normal3 * midWaves.y + normal4 * smallWaves.x + normal5 * smallWaves.y + rippleAdd);
    normal = normalize(vec3(-normal.x * bump, -normal.y * bump, normal.z));

    // OT3-2066: far out only the two largest octaves survive the mipmaps, and their repeat shows as rows.
    // Blend them toward one octave four times larger and as steep as they are.
    if (waterSea.z > 0.5)
    {
        vec3 normalFar = 2.0 * texture2D(normalMap, normalCoords(UV, 0.0125, 0.02, waterTimer, -0.004, -0.0015, vec3(0.0, 0.0, 1.0))).rgb - 1.0;
        float seaFar = 0.85 * smoothstep(SEA_FAR_START, SEA_FAR_END, distance(position.xyz, (gl_ModelViewMatrixInverse * vec4(0.0, 0.0, 0.0, 1.0)).xyz));
        normal = normalize(mix(normal, normalize(vec3(-normalFar.xy * bump * 0.35, 1.0)), seaFar));
    }

    vec3 sunWorldDir = normalize((gl_ModelViewMatrixInverse * sun.position).xyz);
    vec3 cameraPos = (gl_ModelViewMatrixInverse * vec4(0,0,0,1)).xyz;
    vec3 viewDir = normalize(position.xyz - cameraPos.xyz);

    float sunFade = length(sun.ambient.xyz);

    // fresnel
    float ior = (cameraPos.z>0.0)?(1.333/1.0):(1.0/1.333); // air to water; water to air
    float fresnel = clamp(fresnel_dielectric(viewDir, normal, ior), 0.0, 1.0);

    vec2 screenCoordsOffset = normal.xy * REFL_BUMP;
#if @waterRefraction
    float depthSample = linearizeDepth(sampleRefractionDepthMap(screenCoords), near, far);
    float surfaceDepth = linearizeDepth(gl_FragCoord.z, near, far);
    float realWaterDepth = depthSample - surfaceDepth;  // undistorted water depth in view direction, independent of frustum
    float depthSampleDistorted = linearizeDepth(sampleRefractionDepthMap(screenCoords - screenCoordsOffset), near, far);
    float waterDepthDistorted = max(depthSampleDistorted - surfaceDepth, 0.0);
    screenCoordsOffset *= clamp(realWaterDepth / BUMP_SUPPRESS_DEPTH, 0.0, 1.0);
#endif
    // reflection
    vec2 reflCoord = screenCoords + screenCoordsOffset;
#if @reflectionBlurEnabled
    // The reflection RTT is single-sampled (it can't be MSAA'd on this GLES build), so reflected
    // geometry edges alias into a boxy stair-step. Average a small 5-tap tent around the sample to
    // antialias those edges while keeping the reflection detailed. Radius (@reflectionBlur) is ~1
    // reflection texel; 0 disables (desktop, where the RTT has real MSAA).
    const float rAA = @reflectionBlur;
    vec3 reflection = sampleReflectionMap(reflCoord).rgb * 0.4
        + sampleReflectionMap(reflCoord + vec2( rAA,  rAA)).rgb * 0.15
        + sampleReflectionMap(reflCoord + vec2(-rAA,  rAA)).rgb * 0.15
        + sampleReflectionMap(reflCoord + vec2( rAA, -rAA)).rgb * 0.15
        + sampleReflectionMap(reflCoord + vec2(-rAA, -rAA)).rgb * 0.15;
#else
    vec3 reflection = sampleReflectionMap(reflCoord).rgb;
#endif

    vec3 waterColor = WATER_COLOR * sunFade;

    // ---- OT3 realistic water: the deep colour and the surface from below (OT3-1306, OT3-1356) ----
#if @webWaterRealism
    if (waterLook.y > 0.5)
    {
        waterColor = waterDeep * sunFade;
        // Under water the total-internal-reflection ring beyond Snell's window (48.6 degrees) mirrors
        // the depths, which are the underwater fog's colour; the reflection RTT holds only the sky.
        if (cameraPos.z < 0.0)
            reflection = underwaterColour;
    }
#endif
    // ---- end OT3 realistic water ----

    vec4 sunSpec = sun.specular;
    // alpha component is sun visibility; we want to start fading lighting effects when visibility is low
    sunSpec.a = min(1.0, sunSpec.a / SUN_SPEC_FADING_THRESHOLD);
    if (waterInterior > 0.5)
        sunSpec.a = 0.0; // OT3-1517 IW1: no fake-sun glint or scattering on interior water

    // specular
    const float SPEC_MAGIC = 1.55; // from the original blender shader, changing it makes the spec vanish or become too bright

    vec3 specNormal = normalize(vec3(normal.x * SPEC_BUMPINESS, normal.y * SPEC_BUMPINESS, normal.z));
    vec3 viewReflectDir = reflect(viewDir, specNormal);
    float phongTerm = max(dot(viewReflectDir, sunWorldDir), 0.0);
    float specular = pow(atan(phongTerm * SPEC_MAGIC), SPEC_HARDNESS) * SPEC_BRIGHTNESS;
    specular = clamp(specular, 0.0, 1.0) * shadow * sunSpec.a;

    // artificial specularity to make rain ripples more noticeable
    vec3 skyColorEstimate = vec3(max(0.0, mix(-0.3, 1.0, sunFade)));
    vec3 rainSpecular = abs(rainRipple.w)*mix(skyColorEstimate, vec3(1.0), 0.05)*0.5;
    float waterTransparency = clamp(fresnel * 6.0 + specular, 0.0, 1.0);

#if @waterRefraction
    // selectively nullify screenCoordsOffset to eliminate remaining shore artifacts, not needed for reflection
    if (cameraPos.z > 0.0 && realWaterDepth <= VISIBILITY_DEPTH && waterDepthDistorted > VISIBILITY_DEPTH)
        screenCoordsOffset = vec2(0.0);

    depthSampleDistorted = linearizeDepth(sampleRefractionDepthMap(screenCoords - screenCoordsOffset), near, far);
    waterDepthDistorted = max(depthSampleDistorted - surfaceDepth, 0.0);

    // fade to realWaterDepth at a distance to compensate for physically inaccurate depth calculation
    waterDepthDistorted = mix(waterDepthDistorted, realWaterDepth, min(surfaceDepth / REFR_FOG_DISTORT_DISTANCE, 1.0));

    // refraction
    vec3 refraction = sampleRefractionMap(screenCoords - screenCoordsOffset).rgb;
    vec3 rawRefraction = refraction;

    // ---- OT3 realistic water: caustics and absorption in the refraction step (OT3-1315, OT3-1306) ----
#if @webWaterRealism
    // the floor's depth under the surface (the vertical estimate the wobbly shore uses)
    float omwFloorDepth = max(realWaterDepth, 0.0) * mix(abs(viewDir.z), 1.0, 0.2);
    if (cameraPos.z >= 0.0 && waterLook.x > 0.0)
    {
        // the floor point along the view, then back up along the sun to where its light entered
        vec2 floorXY = worldPos.xy + viewDir.xy * max(realWaterDepth, 0.0);
        floorXY -= sunWorldDir.xy / max(sunWorldDir.z, 0.2) * omwFloorDepth;
        float sunUp = clamp(sunWorldDir.z * 2.0, 0.0, 1.0);
        float c = omw_caustic(normalMap, floorXY * CAUSTIC_SCALE, waterTimer);
        float strength = waterLook.x * sunUp * sunSpec.a * shadow * exp(-omwFloorDepth / CAUSTIC_FADE_DEPTH)
                       * clamp(omwFloorDepth / 8.0, 0.0, 1.0); // none on the dry edge
        refraction *= 1.0 + c * strength * 1.4 * sun.diffuse.rgb;
    }
#endif
    // ---- end OT3 realistic water ----

    // brighten up the refraction underwater
    if (cameraPos.z < 0.0)
        refraction = clamp(refraction * 1.5, 0.0, 1.0);
#if @webWaterRealism
    else if (waterLook.y > 0.5)
    {
        // ---- OT3 realistic water: Beer-Lambert per colour, down to the floor and back (OT3-1306) ----
        // red goes in the first metres, green and blue far later; what is lost is replaced by the
        // light the water itself scatters (its deep colour, lit by the sun).
        vec3 transmit = exp(-waterAbsorb * (waterDepthDistorted + omwFloorDepth));
        refraction = refraction * transmit + waterColor * (1.0 - transmit);
        // OT3-2067: the shallows are lighter than the deep: the light that reaches the floor and back
        // brings out the water's own colour (this place's class: turquoise coast, olive swamp, slate north).
        if (waterLook.w > 0.0)
        {
            float shallow = smoothstep(0.0, SHORE_TINT_NEAR, omwFloorDepth) * (1.0 - smoothstep(SHORE_TINT_FROM, SHORE_TINT_TO, omwFloorDepth)) * waterLook.w;
            vec3 shoreLight = sun.diffuse.rgb * max(sunWorldDir.z, 0.0) * shadow + sun.ambient.rgb;
            vec3 shoreColour = min(waterDeep * 3.0 + vec3(0.03, 0.06, 0.05), vec3(1.0)) * shoreLight;
            refraction = mix(refraction, shoreColour, shallow * 0.22);
        }
        // ---- end OT3 realistic water ----
    }
#endif
    else
    {
        float depthCorrection = sqrt(1.0 + 4.0 * DEPTH_FADE * DEPTH_FADE);
        float factor = DEPTH_FADE * DEPTH_FADE / (-0.5 * depthCorrection + 0.5 - waterDepthDistorted / VISIBILITY) + 0.5 * depthCorrection + 0.5;
        refraction = mix(refraction, waterColor, clamp(factor, 0.0, 1.0));
    }

#if @sunlightScattering
    vec3 scatterNormal = (normal0 * bigWaves.x * 0.5 + normal1 * bigWaves.y * 0.5 + normal2 * midWaves.x * 0.2 +
                          normal3 * midWaves.y * 0.2 + normal4 * smallWaves.x * 0.1 + normal5 * smallWaves.y * 0.1 + rippleAdd);
    scatterNormal = normalize(vec3(-scatterNormal.xy * bump, scatterNormal.z));
    float sunHeight = sunWorldDir.z;
    vec3 scatterBase = SCATTER_COLOUR;
    // ---- OT3 realistic water: sun scatter in the water's own colour (OT3-1306, A4) ----
#if @webWaterRealism
    if (waterLook.y > 0.5)
        scatterBase = min(waterDeep * 4.0, vec3(1.0)); // teal, olive, slate instead of one cyan
#endif
    // ---- end OT3 realistic water ----
    vec3 scatterColour = mix(scatterBase * vec3(1.0, 0.4, 0.0), scatterBase, max(1.0 - exp(-sunHeight * SUN_EXT), 0.0));
    float scatterLambert = max(dot(sunWorldDir, scatterNormal) * 0.7 + 0.3, 0.0);
    float scatterReflectAngle = max(dot(reflect(sunWorldDir, scatterNormal), viewDir) * 2.0 - 1.2, 0.0);
    float lightScatter = scatterLambert * scatterReflectAngle * SCATTER_AMOUNT * sunFade * sunSpec.a * max(1.0 - exp(-sunHeight), 0.0);
    refraction = mix(refraction, scatterColour, lightScatter);
#endif

    gl_FragData[0].rgb = mix(refraction, reflection, fresnel);
    gl_FragData[0].a = 1.0;
    // no alpha here, so make sure raindrop ripple specularity gets properly subdued
    rainSpecular *= waterTransparency;
#else
    gl_FragData[0].rgb = mix(waterColor, reflection, (1.0 + fresnel) * 0.5);
    gl_FragData[0].a = waterTransparency;
#endif

    vec3 lampViewPos = (gl_ModelViewMatrix * vec4(position.xyz, 1.0)).xyz;
    vec3 lampViewNormal = normalize(gl_NormalMatrix * specNormal);
    vec3 pointSpecular = waterInterior > 0.5 ? waterLampSpecular(lampViewPos, lampViewNormal)
                                             : doSpecularLighting(gl_FragCoord.xy, lampViewPos, lampViewNormal);
    pointSpecular *= SPEC_BRIGHTNESS;

    gl_FragData[0].rgb += specular * sunSpec.rgb + rainSpecular + pointSpecular;

#if @waterRefraction && @wobblyShores
    // wobbly water: hard-fade into refraction texture at extremely low depth, with a wobble based on normal mapping
    vec3 normalShoreRippleRain = texture2D(normalMap,normalCoords(UV, 2.0, 2.7, -1.0*waterTimer,  0.05,  0.1,  normal3)).rgb - 0.5
                               + texture2D(normalMap,normalCoords(UV, 2.0, 2.7,      waterTimer,  0.04, -0.13, normal4)).rgb - 0.5;
    float viewFactor = mix(abs(viewDir.z), 1.0, 0.2);
    float verticalWaterDepth = realWaterDepth * viewFactor; // an estimate
    float shoreOffset = verticalWaterDepth - (normal2.r + mix(0.0, normalShoreRippleRain.r, rainIntensity) + 0.15)*8.0;
    float fuzzFactor = min(1.0, 1000.0 / surfaceDepth) * viewFactor;
    shoreOffset *= fuzzFactor;
    shoreOffset = clamp(mix(shoreOffset, 1.0, clamp(linearDepth / WOBBLY_SHORE_FADE_DISTANCE, 0.0, 1.0)), 0.0, 1.0);
    gl_FragData[0].rgb = mix(rawRefraction, gl_FragData[0].rgb, shoreOffset);
#endif

    // ---- OT3 realistic water: shore foam from the refraction depth (OT3-1147) ----
#if @waterRefraction && @webWaterRealism
    // OT3-2067: the last centimetres of water fade into the floor, so the sea does not end in a cut line
    if (cameraPos.z >= 0.0 && waterLook.w > 0.0)
        gl_FragData[0].rgb = mix(rawRefraction, gl_FragData[0].rgb, mix(1.0, smoothstep(0.0, SHORE_SOFT_DEPTH, omwFloorDepth), waterLook.w));
    if (cameraPos.z >= 0.0 && waterLook.z > 0.0)
    {
        // a band where the water is under FOAM_DEPTH deep, broken and moved by the wave normals
        float foamBand = 1.0 - smoothstep(0.0, FOAM_DEPTH, omwFloorDepth);
        float foamNoise = smoothstep(0.45, 0.8, normal2.x * 0.5 + 0.5 + normal4.y * 0.25);
        float foam = foamBand * foamNoise * waterLook.z * (1.0 - clamp(linearDepth / 6000.0, 0.0, 1.0));
        vec3 foamLight = sun.diffuse.rgb * max(sunWorldDir.z, 0.0) * shadow + sun.ambient.rgb;
        gl_FragData[0].rgb = mix(gl_FragData[0].rgb, 0.85 * foamLight, clamp(foam * 0.7, 0.0, 1.0));
    }
    // OT3-1257: white churn where a waterfall lands. None near: one false branch.
    if (fallFoamCount > 0 && cameraPos.z >= 0.0)
    {
        float fallStep = max(fwidth(worldPos.x), fwidth(worldPos.y));
        vec3 plunge = omw_fallFoamAt(worldPos.xy);
        if (plunge.z > 0.0)
        {
            float crest = smoothstep(0.1, 0.5, abs(rippleTexel.r)) * blendFar * blendClose;
            vec2 seed = fract((worldPos.xy - plunge.xy) * 0.0137); // each fall has a froth of its own
            float froth = omw_fallFroth(normalMap, plunge, seed, fallStep, waterTimer, crest);
            vec3 frothLight = sun.diffuse.rgb * max(sunWorldDir.z, 0.0) * shadow + sun.ambient.rgb;
            gl_FragData[0].rgb = mix(gl_FragData[0].rgb, 0.85 * frothLight, froth);
        }
    }
#endif
    // ---- end OT3 realistic water ----

#if @radialFog
    float radialDepth = distance(position.xyz, cameraPos);
#else
    float radialDepth = 0.0;
#endif

    fogLook = lampViewPos;
    gl_FragData[0] = applyFogAtDistZ(gl_FragData[0], radialDepth, linearDepth, far, 0.0); // OT3-1186: the sea surface

#if @sceneDither
    // OT3-1104: half an 8-bit step of screen-fixed noise before the 8-bit scene write (lib/util/dither.glsl).
    gl_FragData[0].rgb += omw_dither(gl_FragCoord.xy);
#endif

#if !@disableNormals
    gl_FragData[1].rgb = normalize(gl_NormalMatrix * normal) * 0.5 + 0.5;
#endif

    applyShadowDebugOverlay();
}
