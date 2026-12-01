#ifndef LIB_LIGHT_PBRLITE_BRDF
#define LIB_LIGHT_PBRLITE_BRDF

// OT3-1199 (PBR-lite item 2), OT3-1227 (glass G1): one light's GGX highlight with Smith-Schlick
// visibility and Schlick Fresnel, a sphere light's widening. Line for line
// components/sceneutil/pbrmath.hpp (the host test checks the maths there and the constants here).

const float PBR_PI = 3.14159265;
const float PBR_LIGHT_RADIUS = 8.0;

// pi * D * V * F * NdotL for a light of unit colour; viewDir runs from the eye to the surface.
vec3 pbrSpecular(vec3 f0, float alpha, vec3 viewNormal, vec3 viewDir, vec3 lightDir)
{
    float NdotL = dot(viewNormal, lightDir);
    if (NdotL <= 0.0)
        return vec3(0.0);
    vec3 halfVec = normalize(lightDir - viewDir);
    float NdotH = max(dot(viewNormal, halfVec), 0.0);
    float NdotV = max(dot(viewNormal, -viewDir), 1e-4);
    float VdotH = clamp(dot(-viewDir, halfVec), 0.0, 1.0);
    float a2 = alpha * alpha;
    float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
    float D = a2 / (PBR_PI * d * d);
    float k = alpha * 0.5;
    float vis = 0.25 / max((NdotL * (1.0 - k) + k) * (NdotV * (1.0 - k) + k), 1e-4);
    float m = 1.0 - VdotH;
    float m2 = m * m;
    vec3 F = f0 + (vec3(1.0) - f0) * (m2 * m2 * m);
    return F * (PBR_PI * D * vis * NdotL);
}

// G1 sphere lights (Karis 2013): a lamp makes a glint, not a sub-pixel needle.
float pbrSphereAlpha(float alpha, float lightDistance)
{
    return min(1.0, alpha + PBR_LIGHT_RADIUS / (2.0 * max(lightDistance, 1.0)));
}

#endif
