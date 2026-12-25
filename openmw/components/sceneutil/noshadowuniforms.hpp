// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_NOSHADOWUNIFORMS_H
#define OPENMW_COMPONENTS_SCENEUTIL_NOSHADOWUNIFORMS_H

#include <string>

#include <osg/Matrixf>
#include <osg/StateSet>
#include <osg/Uniform>

namespace SceneUtil
{
    /// OT3-1874: a value for every uniform the shadow shaders declare (shadows_vertex.glsl, shadows_fragment.glsl,
    /// the samplers aside) on a state drawn without shadows. The fade ends at once, so the fragment shader returns
    /// "lit" before it reads a matrix or a map: the other values are never used. They are set because a name the
    /// state does not answer keeps the program's last value, and WebGPU, where these sit in the frame block every
    /// program shares, then has to draw everything in full every frame (wgpu_scene.cpp recordKeptBlock).
    inline void addNoShadowUniforms(osg::StateSet& stateset, unsigned int numShadowMaps)
    {
        stateset.addUniform(new osg::Uniform("maximumShadowMapDistance", 0.00001f));
        stateset.addUniform(new osg::Uniform("shadowFadeStart", 0.f));
        stateset.addUniform(new osg::Uniform("shadowPcfTaps", 1.f)); // OT3-1065 SW2: one tap
        stateset.addUniform(new osg::Uniform("shadowMapTexel", 1.f));
        stateset.addUniform(new osg::Uniform("shadowLampBias", 0.f)); // OT3-1178
        for (unsigned int i = 0; i < numShadowMaps; ++i)
            stateset.addUniform(new osg::Uniform(("shadowSpaceMatrix" + std::to_string(i)).c_str(), osg::Matrixf()));
    }
}

#endif
