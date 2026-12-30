// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

// OT3-1256: see rainsplash.vert. The picture is the raindrop's.

uniform sampler2D diffuseMap;
uniform vec3 splashLight;

varying vec2 diffuseMapUV;
varying float passAlpha;

const float SPLASH_GAIN = 2.5; // the drop's picture is faint, and a splash is small

void main()
{
    vec4 drop = texture2D(diffuseMap, diffuseMapUV);
    gl_FragData[0] = vec4(drop.rgb * splashLight, min(drop.a * SPLASH_GAIN, 1.0) * passAlpha);
}
