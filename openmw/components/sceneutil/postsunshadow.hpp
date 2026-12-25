// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_POSTSUNSHADOW_H
#define OPENMW_COMPONENTS_SCENEUTIL_POSTSUNSHADOW_H

#include <array>
#include <limits>
#include <string>

#include <osg/Image>
#include <osg/Matrixf>
#include <osg/Referenced>
#include <osg/StateSet>
#include <osg/Texture2D>
#include <osg/Uniform>
#include <osg/ref_ptr>

namespace SceneUtil
{
    /// A shadow map that shades nothing, for a sampler2DShadow that must be bound to something.
    inline osg::ref_ptr<osg::Texture2D> createLitShadowMap()
    {
        osg::ref_ptr<osg::Image> image = new osg::Image();
        image->allocateImage(1, 1, 1, GL_DEPTH_COMPONENT, GL_FLOAT);
        *reinterpret_cast<float*>(image->data()) = std::numeric_limits<float>::infinity();
        osg::ref_ptr<osg::Texture2D> texture = new osg::Texture2D(image);
        texture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
        texture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
        texture->setShadowComparison(true);
        texture->setShadowCompareFunc(osg::Texture::ShadowCompareFunc::ALWAYS);
#ifdef __EMSCRIPTEN__
        // WebGL2 needs a SIZED depth internal format (unsized GL_DEPTH_COMPONENT + GL_FLOAT is
        // an invalid texImage2D combination) and non-mipmap filtering (depth textures cannot
        // generate mipmaps; image-based OSG textures default to a mipmapped MIN_FILTER).
        texture->setInternalFormat(GL_DEPTH_COMPONENT32F);
        texture->setSourceFormat(GL_DEPTH_COMPONENT);
        texture->setSourceType(GL_FLOAT);
        texture->setFilter(osg::Texture::MIN_FILTER, osg::Texture::NEAREST);
        texture->setFilter(osg::Texture::MAG_FILTER, osg::Texture::NEAREST);
        texture->setUseHardwareMipMapGeneration(false);
#endif
        return texture;
    }

    /// OT3-2420: the sun's shadow maps for the post effects (contact.omwfx, ssao.omwfx), so that neither shades the
    /// sun's light where the shadow map has taken it. MWShadowTechnique tells it what the scene camera's cull made;
    /// that is after the effects' own cull and before their draw, so the state it was given is changed in place.
    class PostSunShadow : public osg::Referenced
    {
    public:
        static constexpr unsigned int sMaps = 2;

        PostSunShadow(osg::StateSet& state, unsigned int firstUnit)
            : mState(&state)
            , mFirstUnit(firstUnit)
            , mNone(createLitShadowMap())
            , mReach(new osg::Uniform("omwSunReach", osg::Vec4f(0.f, 0.f, 0.f, 1.f)))
        {
            state.setDataVariance(osg::Object::DYNAMIC);
            for (unsigned int i = 0; i < sMaps; ++i)
            {
                const std::string n = std::to_string(i);
                mSpace[i] = new osg::Uniform(("omwSunSpace" + n).c_str(), osg::Matrixf());
                state.addUniform(mSpace[i]);
                state.addUniform(new osg::Uniform(("omwSunMap" + n).c_str(), static_cast<int>(firstUnit + i)));
                bind(i, mNone);
            }
            state.addUniform(mReach);
        }

        /// Map i of this frame; `space` takes a view-space point into it.
        void setMap(unsigned int i, osg::Texture2D* map, const osg::Matrixf& space)
        {
            if (i >= sMaps)
                return;
            bind(i, map);
            mSpace[i]->set(space);
        }

        /// How many maps there are now (0: no shadows, all of the beam arrives), and where they fade and end.
        void setReach(unsigned int maps, float fadeStart, float end)
        {
            for (unsigned int i = maps; i < sMaps; ++i)
                bind(i, mNone); // a map no longer drawn is let go
            mMaps = maps < sMaps ? maps : sMaps;
            mFadeStart = fadeStart;
            mEnd = end;
            update();
        }

        /// How much of the sun's light is a direct beam (uniform sunDirectness of the lighting shader).
        void setDirectness(float directness)
        {
            mDirectness = directness;
            update();
        }

    private:
        void bind(unsigned int i, osg::Texture2D* map)
        {
            if (mBound[i] == map)
                return;
            mBound[i] = map;
            mState->setTextureAttribute(mFirstUnit + i, map);
        }

        void update() { mReach->set(osg::Vec4f(static_cast<float>(mMaps), mFadeStart, mEnd, mDirectness)); }

        osg::ref_ptr<osg::StateSet> mState;
        const unsigned int mFirstUnit;
        osg::ref_ptr<osg::Texture2D> mNone;
        std::array<osg::ref_ptr<osg::Texture2D>, sMaps> mBound;
        std::array<osg::ref_ptr<osg::Uniform>, sMaps> mSpace;
        osg::ref_ptr<osg::Uniform> mReach;
        unsigned int mMaps = 0;
        float mFadeStart = 0.f;
        float mEnd = 0.f;
        float mDirectness = 1.f;
    };
}

#endif
