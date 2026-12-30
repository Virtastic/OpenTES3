// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_PBRLITE_H
#define OPENMW_COMPONENTS_SCENEUTIL_PBRLITE_H

#include <osg/Vec4f>

namespace SceneUtil
{
    /// OT3-1181: the root's material uniforms (materials.yaml's built-in default as the root carries
    /// it: f0 0.04, roughness 0.85, not metal, nothing painted, not glass, wets in rain). The shader
    /// visitor adds matF0/matParams only where a texture's class differs, so most state sets carry
    /// none, and an atlased texture (no file name of its own) reads as the default.
    inline const osg::Vec4f kPbrDefaultF0(0.04f, 0.04f, 0.04f, 0.f); ///< f0 rgb, glass
    inline const osg::Vec4f kPbrDefaultParams(0.85f, 0.f, 1.f, 1.f); ///< roughness, metal, painted, wet

    /// The first number of the uniform pbrState (pbrlite_brdf.glsl): [Shaders] pbr ambient specular 0 or 1, and
    /// with web dull edge (OT3-2885) -1 or 2.
    float pbrHighlightState();
}

#endif
