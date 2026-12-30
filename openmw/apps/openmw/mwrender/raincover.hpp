// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_RAINCOVER_H
#define OPENMW_MWRENDER_RAINCOVER_H

#include <osg/Texture2D>
#include <osg/Vec3f>
#include <osg/ref_ptr>

#include <vector>

namespace MWRender
{
    /// OT3-1250: the roofs around the camera, so that the ground under them stays dry. A map of the world from above,
    /// 128 points a side and 64 units apart (sceneutil/wetground.hpp), filled a few points a frame with rays straight
    /// down, the nearest first. lib/material/wet.glsl reads it. Costs nothing while the ground is dry.
    class RainCover
    {
    public:
        RainCover();

        osg::Texture2D* texture() const { return mTexture.get(); }

        /// \param atOnce fill the near part now: the player has just arrived
        void update(const osg::Vec3f& camera, float dt, bool atOnce);

    private:
        struct Point
        {
            int mX = 0, mY = 0;
            bool mKnown = false;
        };

        osg::ref_ptr<osg::Texture2D> mTexture;
        std::vector<Point> mPoints; ///< by their place in the texture
        std::vector<std::pair<int, int>> mOrder; ///< from the camera outward
        std::size_t mNext = 0;
        int mX = 0, mY = 0;
        bool mFilled = false; ///< every point once: now each is looked at again, slowly (cells load, houses appear)
        bool mChanged = false;
        float mSinceUpload = 0.f;
    };
}

#endif
