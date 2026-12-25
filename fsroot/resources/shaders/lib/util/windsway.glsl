// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef LIB_UTIL_WINDSWAY
#define LIB_UTIL_WINDSWAY

// OT3-1253: plants bend in the wind. Each vertex of a plant knows how far it may move (the third texture
// coordinate of unit 0, sceneutil/windsway.cpp: 0 at the foot and for everything that is no plant). When and
// where it moves comes from its place in the world, so a crown moves as waves pass through it, two shapes
// that touch move together, and a still place in the picture is the same for every player of the same
// weather. The speed of the waves never changes, only their size does: a changing wind cannot make them jump.
uniform float osg_SimulationTime;
uniform float windSpeed; // the weather's: 0 in fog and indoors, 0.1 clear, 0.5 thunderstorm, 0.9 blight

const float SWAY_FULL = 4500.0; // from here (units from the eye) the sway fades out,
const float SWAY_NONE = 6500.0; // inside the nearest cells: the merged far plants do not move

vec2 omwWindSway(vec2 world, float amplitude, float eyeDistance)
{
    float strength = 1.4 * (1.0 - exp(-3.0 * windSpeed)) * (1.0 - smoothstep(SWAY_FULL, SWAY_NONE, eyeDistance));
    float time = osg_SimulationTime;
    float gust = 0.7 + 0.3 * sin(0.4 * time - dot(world, vec2(0.0008, 0.0006)));
    float along = 0.35 + 0.65 * sin(1.3 * time - dot(world, vec2(0.0035, 0.0028)));
    along += 0.1 * sin(5.3 * time - dot(world, vec2(0.03, 0.026)));
    float across = 0.3 * sin(2.1 * time + dot(world, vec2(0.006, -0.005)));
    return amplitude * strength * gust * (vec2(0.7071) * along + vec2(-0.7071, 0.7071) * across);
}

#endif
