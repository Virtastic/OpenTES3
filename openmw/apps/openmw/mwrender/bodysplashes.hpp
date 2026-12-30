// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_BODYSPLASHES_H
#define OPENMW_MWRENDER_BODYSPLASHES_H

#include <memory>

#include <osg/Group>
#include <osg/Vec3f>
#include <osg/ref_ptr>

#include "bodysplash.hpp"

namespace NifOsg
{
    class ParticleSystem;
}

namespace Resource
{
    class ResourceSystem;
}

namespace MWRender
{
    /// OT3-1207: drops thrown up where a body, an arrow or a bolt goes into the water, and the foam they leave on it.
    /// OT3-1215: the foam behind a body that wades or swims.
    /// Two particle systems for all of them together, one draw each while there is something in them. The rules are
    /// in bodysplash.hpp. It hangs under the node that stands at the water's height, so z = 0 is the water.
    class BodySplashes
    {
    public:
        /// Null when the switches are off or the game's files lack the original's drop or ring.
        static std::unique_ptr<BodySplashes> make(osg::Group* atWater, Resource::ResourceSystem* resourceSystem);

        /// No water plane is drawn: nothing splashes, and what is in the air is gone.
        void setWaterShown(bool shown);

        /// Once a frame for every body near the player. `eye`: where the player is. `grounded`: BodySplash::entrySpeed.
        /// `onWater`: a spell holds it on the water, so it does not go in.
        void follow(BodySplash::Track& track, const osg::Vec3f& feet, float halfWidth, float water,
            const osg::Vec3f& eye, float dt, bool grounded, bool onWater);

        /// OT3-1215: once a frame too. `wades`: in the water, not under it and not on it.
        void wade(BodySplash::Wake& wake, const osg::Vec3f& feet, float halfWidth, bool wades, const osg::Vec3f& eye,
            float dt);

        void splash(const BodySplash::Burst& burst, float x, float y, const osg::Vec3f& eye);

        void clear();

    private:
        BodySplashes(osg::Group* atWater, Resource::ResourceSystem* resourceSystem);

        bool seen(float x, float y, const osg::Vec3f& eye) const;

        void addFoam(float x, float y, float size, float alpha);

        osg::ref_ptr<osg::Group> mNode;
        osg::ref_ptr<NifOsg::ParticleSystem> mDrops;
        osg::ref_ptr<NifOsg::ParticleSystem> mFoam;
        bool mSplash; // [Water] web body splash
        bool mWake; // [Water] web wake foam
        bool mShown = true;
    };
}

#endif
