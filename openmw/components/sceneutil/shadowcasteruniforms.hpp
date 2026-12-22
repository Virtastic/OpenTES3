// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_SHADOWCASTERUNIFORMS_H
#define OPENMW_COMPONENTS_SCENEUTIL_SHADOWCASTERUNIFORMS_H

#include <osg/StateSet>
#include <osg/Uniform>

namespace SceneUtil
{
    /// OT3-2246: a value for every uniform of shadowcasting.vert/.frag that nothing above the casters gives.
    /// ShadowsBin draws all opaque casters under one state, without their own, and there these names kept what
    /// some transparent caster had put in the program. An opaque caster uses none of them, but WebGPU keeps no
    /// draw that reads a value its own state does not give. An object's own values, further down, replace these.
    inline void addShadowCasterUniforms(osg::StateSet& stateset)
    {
        stateset.addUniform(new osg::Uniform("diffuseMap", 0));
        stateset.addUniform(new osg::Uniform("alphaRef", 0.f));
        stateset.addUniform(new osg::Uniform("colorMode", 0));
        // GL's default material (shadervisitor.cpp gives an object without one the same)
        stateset.addUniform(new osg::Uniform("osg_FrontMaterial_emission", osg::Vec4f(0.f, 0.f, 0.f, 1.f)));
        stateset.addUniform(new osg::Uniform("osg_FrontMaterial_ambient", osg::Vec4f(0.2f, 0.2f, 0.2f, 1.f)));
        stateset.addUniform(new osg::Uniform("osg_FrontMaterial_diffuse", osg::Vec4f(0.8f, 0.8f, 0.8f, 1.f)));
        stateset.addUniform(new osg::Uniform("osg_FrontMaterial_specular", osg::Vec4f(0.f, 0.f, 0.f, 1.f)));
        stateset.addUniform(new osg::Uniform("osg_FrontMaterial_shininess", 0.f));
    }
}

#endif
