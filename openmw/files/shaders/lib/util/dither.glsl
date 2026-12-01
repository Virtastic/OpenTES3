// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef LIB_UTIL_DITHER
#define LIB_UTIL_DITHER

// OT3-1104: the web scene is written to an 8-bit target (Tex_Scene RGBA8, postprocessor.cpp) and
// the post chain's adjustments pass then lifts it with pow(rgb, 1 / gamma) (gamma 1.2 on the web).
// That curve is steeper than 1 in the dark end, so each 8-bit scene step becomes a 2-3 level step
// on screen and night gradients (a lamp's falloff on a wall, moonlight across a hill) break into
// contours that slide as the camera turns. A noise offset of at most half an 8-bit step, added to
// the final colour before it is quantized, turns those steps into grain finer than the eye picks
// out: the local average keeps the exact value the shader computed.
//
// The noise is interleaved gradient noise (Jimenez, "Next Generation Post Processing in Call of
// Duty: Advanced Warfare", SIGGRAPH 2014: a published formula), of the pixel position only, so it
// is fixed on screen (no shimmer from frame to frame) and the same on WebGL2 and WebGPU. The same
// offset goes on the three channels, so it adds no colour noise. Alpha is never touched.

float omw_ditherNoise(vec2 fragCoord)
{
    return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}

// The offset for the fragment at `fragCoord` (gl_FragCoord.xy): in [-0.5, 0.5) / 255 on each channel.
vec3 omw_dither(vec2 fragCoord)
{
    return vec3((omw_ditherNoise(fragCoord) - 0.5) / 255.0);
}

#endif
