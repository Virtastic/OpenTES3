// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_POSTCLOUDSHADE_H
#define OPENMW_COMPONENTS_SCENEUTIL_POSTCLOUDSHADE_H

#include <array>
#include <cstring>
#include <string>

#include <osg/Image>
#include <osg/Referenced>
#include <osg/StateSet>
#include <osg/Texture2D>
#include <osg/Uniform>
#include <osg/ref_ptr>

namespace SceneUtil
{
    /// OT3-1205: the clouds of the sky for the effect that lets them shade the land (cloudshade.omwfx). RenderingManager::update
    /// tells it what the sky draws; the state it was given is changed in place, as PostSunShadow does.
    class PostCloudShade : public osg::Referenced
    {
    public:
        static constexpr unsigned int sLayers = 2; // the clouds now, and those that fade in

        static constexpr int sCloudy = 1; // WeatherManager's order; Clear is thin, and the others have no sun to take

        /// How much of a layer counts: as much as the sky shows of it, if it is a Cloudy day's and the sun is up.
        static float share(int weather, float opacity, bool sun) { return weather == sCloudy && sun ? opacity : 0.f; }

        PostCloudShade(osg::StateSet& state, unsigned int firstUnit)
            : mState(&state)
            , mFirstUnit(firstUnit)
            , mLayers(new osg::Uniform("omwCloudLayers", osg::Vec4f()))
            , mHaze(new osg::Uniform("omwCloudHaze", osg::Vec4f()))
        {
            osg::ref_ptr<osg::Image> image = new osg::Image;
            image->allocateImage(1, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE);
            std::memset(image->data(), 0, image->getTotalSizeInBytes());
            mNone = new osg::Texture2D(image);
            mNone->setFilter(osg::Texture::MIN_FILTER, osg::Texture::NEAREST);
            mNone->setFilter(osg::Texture::MAG_FILTER, osg::Texture::NEAREST);

            state.setDataVariance(osg::Object::DYNAMIC);
            for (unsigned int i = 0; i < sLayers; ++i)
            {
                state.addUniform(new osg::Uniform(("omwCloudMap" + std::to_string(i)).c_str(), static_cast<int>(firstUnit + i)));
                bind(i, nullptr);
            }
            state.addUniform(mLayers);
            state.addUniform(mHaze);
        }

        /// The sky's two layers, how much of each counts, and how far they have drifted (in pictures).
        void set(osg::Texture2D* now, float nowShare, osg::Texture2D* next, float nextShare, float drift)
        {
            // A layer that does not count is let go: the sky may drop its picture.
            nowShare = now ? nowShare : 0.f;
            nextShare = next ? nextShare : 0.f;
            bind(0, nowShare > 0.f ? now : nullptr);
            bind(1, nextShare > 0.f ? next : nullptr);
            mActive = nowShare > 0.f || nextShare > 0.f;
            mLayers->set(osg::Vec4f(nowShare, nextShare, drift, 0.f));
        }

        void setHaze(const osg::Vec4f& haze) { mHaze->set(haze); }

        /// Whether there is anything to draw.
        bool active() const { return mActive; }

    private:
        void bind(unsigned int i, osg::Texture2D* clouds)
        {
            osg::Texture2D* const texture = clouds ? clouds : mNone.get();
            if (mBound[i] == texture)
                return;
            mBound[i] = texture;
            mState->setTextureAttribute(mFirstUnit + i, texture);
        }

        osg::ref_ptr<osg::StateSet> mState;
        const unsigned int mFirstUnit;
        osg::ref_ptr<osg::Texture2D> mNone;
        std::array<osg::ref_ptr<osg::Texture2D>, sLayers> mBound;
        osg::ref_ptr<osg::Uniform> mLayers;
        osg::ref_ptr<osg::Uniform> mHaze;
        bool mActive = false;
    };
}

#endif
