// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "softrim.hpp"

#include <algorithm>
#include <cmath>
#include <vector>

#include <osg/BlendFunc>
#include <osg/ColorMaski>
#include <osg/Geometry>
#include <osg/Group>
#include <osg/Multisample>
#include <osg/NodeVisitor>
#include <osg/Transform>
#include <osg/UserDataContainer>

#include <osgUtil/CullVisitor>

#include <components/misc/constants.hpp>

#include "depth.hpp"
#include "nodecallback.hpp"

namespace SceneUtil
{
    namespace
    {
        constexpr const char* sName = "softRim";

        /// The nearest state with a soft rim, from the shape upwards.
        class LeafVisitor : public osg::NodeVisitor
        {
        public:
            explicit LeafVisitor(osg::Node::NodeMask mask)
                : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
            {
                setTraversalMask(mask);
            }

            void apply(osg::Node& node) override
            {
                const osg::StateSet* const outer = mLeaf;
                if (SoftRim::find(node.getStateSet()))
                    mLeaf = node.getStateSet();
                traverse(node);
                mLeaf = outer;
            }

            void apply(osg::Geometry& shape) override
            {
                const osg::StateSet* const own = SoftRim::find(shape.getStateSet()) ? shape.getStateSet() : mLeaf;
                if (own)
                    found(shape, *own);
            }

            virtual void found(osg::Geometry& shape, const osg::StateSet& leaf) = 0;

        private:
            const osg::StateSet* mLeaf = nullptr;
        };

        class CollectStates : public LeafVisitor
        {
        public:
            CollectStates(osg::Node::NodeMask mask, SoftRimStates& out)
                : LeafVisitor(mask)
                , mOut(out)
            {
            }

            void found(osg::Geometry&, const osg::StateSet& leaf) override { mOut.insert(&leaf); }

        private:
            SoftRimStates& mOut;
        };

        /// Has no shape of its own: it draws the leaf's, so nothing is uploaded twice. It hangs beside the leaf and not on it
        /// because the WebGPU rebuild takes a leaf away from the scene camera and refuses one with a callback.
        class DrawRim : public NodeCallback<DrawRim, osg::Node*, osgUtil::CullVisitor*>
        {
        public:
            DrawRim(osg::Geometry& leaf, const SoftRim& rim)
                : mLeaf(&leaf)
                , mRim(&rim)
            {
            }

            void operator()(osg::Node*, osgUtil::CullVisitor* cv)
            {
                // no shadow of its own, and none in the water's mirror or on the map
                const osg::Camera* const camera = cv->getCurrentCamera();
                if (!camera || camera->getName() != Constants::SceneCamera)
                    return;
                const osg::BoundingBox& box = mLeaf->getBoundingBox();
                osg::RefMatrix* const place = cv->getModelViewMatrix();
                const osg::Vec3f& eye = cv->getEyeLocal();
                const osg::Vec3f nearest(std::clamp(eye.x(), box.xMin(), box.xMax()),
                    std::clamp(eye.y(), box.yMin(), box.yMax()), std::clamp(eye.z(), box.zMin(), box.zMax()));
                const float scale = osg::Vec3f((*place)(0, 0), (*place)(0, 1), (*place)(0, 2)).length();
                const int step = SoftRims::step((nearest - eye).length() * scale);
                const float depth = cv->getDistanceFromEyePoint(box.center(), false);
                if (step < 0 || !std::isfinite(depth) || cv->isCulled(box))
                    return;

                const osg::StateSet* const leaf = mLeaf->getStateSet();
                if (leaf)
                    cv->pushStateSet(leaf);
                cv->pushStateSet(mRim->getState(step));
                cv->addDrawableAndDepth(mLeaf.get(), place, depth);
                cv->popStateSet();
                if (leaf)
                    cv->popStateSet();
            }

        private:
            osg::ref_ptr<osg::Geometry> mLeaf;
            osg::ref_ptr<const SoftRim> mRim;
        };

        class FindLeaves : public LeafVisitor
        {
        public:
            struct Leaf
            {
                osg::ref_ptr<osg::Group> mParent;
                osg::ref_ptr<osg::Geometry> mShape;
                const SoftRim* mRim;
            };

            explicit FindLeaves(const SoftRimStates& leaves)
                : LeafVisitor(~0u)
                , mLeaves(leaves)
            {
            }

            void found(osg::Geometry& shape, const osg::StateSet& leaf) override
            {
                const osg::NodePath& path = getNodePath();
                const osg::BoundingBox& box = shape.getBoundingBox();
                if (!mLeaves.count(&leaf) || !box.valid() || path.size() < 2)
                    return;
                // The sea lies at 0 in every outdoor place. Kelp would be laid over the water that covers it.
                if ((box.center() * osg::computeLocalToWorld(path)).z() < 0.f)
                    return;
                if (osg::Group* const parent = path[path.size() - 2]->asGroup())
                    mFound.push_back({ parent, &shape, SoftRim::find(&leaf) });
            }

            std::vector<Leaf> mFound;

        private:
            const SoftRimStates& mLeaves;
        };
    }

    SoftRim::SoftRim(osg::Program* program,
        const std::array<osg::ref_ptr<osg::Uniform>, SoftRims::sSteps>& thresholds, bool maskNormals)
    {
        setName(sName);
        static const osg::ref_ptr<osg::BlendFunc> sBlend
            = new osg::BlendFunc(osg::BlendFunc::SRC_ALPHA, osg::BlendFunc::ONE_MINUS_SRC_ALPHA);
        // Less, not less or equal: the leaf itself is refused before it is lit a second time.
        static const osg::ref_ptr<osg::Depth> sInFront = new AutoDepth(osg::Depth::LESS, 0.0, 1.0, false);
        for (std::size_t i = 0; i < mStates.size(); ++i)
        {
            osg::ref_ptr<osg::StateSet> state = new osg::StateSet;
            state->setAttributeAndModes(program, osg::StateAttribute::ON);
            state->setAttributeAndModes(sBlend.get(), osg::StateAttribute::ON);
            state->setAttributeAndModes(sInFront.get(), osg::StateAttribute::ON);
            state->setMode(GL_SAMPLE_ALPHA_TO_COVERAGE_ARB, osg::StateAttribute::OFF);
            state->addUniform(thresholds[i].get());
            state->setRenderingHint(osg::StateSet::TRANSPARENT_BIN);
            if (maskNormals)
                state->setAttribute(new osg::ColorMaski(1, false, false, false, false));
            mStates[i] = std::move(state);
        }
    }

    SoftRim::SoftRim(const SoftRim& copy, const osg::CopyOp& copyop)
        : osg::Object(copy, copyop)
        , mStates(copy.mStates)
    {
    }

    const SoftRim* SoftRim::find(const osg::StateSet* state)
    {
        const osg::UserDataContainer* const data = state ? state->getUserDataContainer() : nullptr;
        if (!data)
            return nullptr;
        const unsigned index = data->getUserObjectIndex(sName);
        return index < data->getNumUserObjects() ? dynamic_cast<const SoftRim*>(data->getUserObject(index)) : nullptr;
    }

    void collectSoftRims(const osg::Node& model, osg::Node::NodeMask mask, SoftRimStates& out)
    {
        CollectStates visitor(mask, out);
        const_cast<osg::Node&>(model).accept(visitor); // there is no visitor for const nodes
    }

    unsigned addSoftRims(osg::Node& root, const SoftRimStates& leaves, osg::Node::NodeMask mask)
    {
        FindLeaves visitor(leaves);
        root.accept(visitor);
        for (const FindLeaves::Leaf& leaf : visitor.mFound)
        {
            osg::ref_ptr<osg::Node> rim = new osg::Node;
            rim->setInitialBound(osg::BoundingSphere(leaf.mShape->getBoundingBox()));
            rim->setCullCallback(new DrawRim(*leaf.mShape, *leaf.mRim));
            rim->setNodeMask(mask);
            leaf.mParent->addChild(rim);
        }
        return static_cast<unsigned>(visitor.mFound.size());
    }
}
