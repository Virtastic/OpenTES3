// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_SOFTRIM_H
#define OPENMW_COMPONENTS_SCENEUTIL_SOFTRIM_H

#include <array>
#include <unordered_set>

#include <osg/Node>
#include <osg/Object>
#include <osg/Program>
#include <osg/StateSet>
#include <osg/Uniform>
#include <osg/ref_ptr>

#include "softrimrules.hpp"

namespace SceneUtil
{
    /// OT3-3651: leaves that the game blends are drawn cut out here, so that they can be merged (meshfixes.yaml, `alpha:
    /// test`), and their soft edge is cut away. With this the same shape is drawn once more after everything solid: blended,
    /// without writing depth, and only where it lies in front of what is there. Where the leaf itself was drawn the depth
    /// refuses it, so only the rim is added.
    ///
    /// The states for that, one a step of the distance. ShaderVisitor hangs it on the state of every shape that a mesh fix
    /// cut out (it alone knows the shader's defines); addSoftRims uses it. What the game itself cuts out keeps its edge.
    class SoftRim : public osg::Object
    {
    public:
        SoftRim() = default;
        /// `thresholds`: the uniform alphaRef of each step. `maskNormals`: there is a second target, for normals.
        SoftRim(osg::Program* program, const std::array<osg::ref_ptr<osg::Uniform>, SoftRims::sSteps>& thresholds,
            bool maskNormals);
        SoftRim(const SoftRim& copy, const osg::CopyOp& copyop = osg::CopyOp::SHALLOW_COPY);

        META_Object(SceneUtil, SoftRim)

        const osg::StateSet* getState(int step) const { return mStates[static_cast<std::size_t>(step)].get(); }

        /// The one that hangs on this state, or null.
        static const SoftRim* find(const osg::StateSet* state);

    private:
        std::array<osg::ref_ptr<osg::StateSet>, SoftRims::sSteps> mStates;
    };

    using SoftRimStates = std::unordered_set<const osg::StateSet*>;

    /// The states below `model` that have a soft rim.
    void collectSoftRims(const osg::Node& model, osg::Node::NodeMask mask, SoftRimStates& out);

    /// Gives every shape below `root` that is drawn with one of `leaves` its rim, as a node beside it with this node mask.
    /// Call it when nothing below `root` is merged or copied any more. Returns the shapes. What lies under water has none.
    unsigned addSoftRims(osg::Node& root, const SoftRimStates& leaves, osg::Node::NodeMask mask);
}

#endif
