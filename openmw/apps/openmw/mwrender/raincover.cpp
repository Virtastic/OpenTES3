// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "raincover.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <set>

#include <osg/Image>

#include <components/esm3/loadland.hpp>
#include <components/sceneutil/wetground.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/world.hpp"

#include "../mwphysics/collisiontype.hpp"
#include "../mwphysics/raycasting.hpp"

#include "../mwworld/cell.hpp"
#include "../mwworld/cellstore.hpp"
#include "../mwworld/scene.hpp"

namespace MWRender
{
    namespace
    {
        using namespace SceneUtil::WetGround;

        constexpr int sRadius = sCoverSize / 2 - 4; // the shader lets go at 58 points
        constexpr float sReach = 6000.f; // up and down from the camera
        constexpr int sRaysFilling = 48;
        constexpr int sRaysAtOnce = 1500; // about 1,400 units around
        constexpr int sRaysAgain = 8;
        constexpr int sVisits = 2048; // looked at a frame: known points are cheap, not free
        constexpr float sUploadEvery = 1.f; // on WebGPU every draw that reads the map is gathered anew after one
    }

    RainCover::RainCover()
        : mTexture(new osg::Texture2D)
        , mPoints(sCoverSize * sCoverSize)
    {
        osg::ref_ptr<osg::Image> image = new osg::Image;
        image->allocateImage(sCoverSize, sCoverSize, 1, GL_RG, GL_UNSIGNED_BYTE);
        image->setInternalTextureFormat(GL_RG8);
        std::memset(image->data(), 0, image->getTotalSizeInBytes());
        mTexture->setImage(image);
        mTexture->setInternalFormat(GL_RG8);
        mTexture->setFilter(osg::Texture::MIN_FILTER, osg::Texture::NEAREST);
        mTexture->setFilter(osg::Texture::MAG_FILTER, osg::Texture::NEAREST);
        mTexture->setWrap(osg::Texture::WRAP_S, osg::Texture::REPEAT);
        mTexture->setWrap(osg::Texture::WRAP_T, osg::Texture::REPEAT);
        mTexture->setResizeNonPowerOfTwoHint(false);
        mTexture->setUnRefImageDataAfterApply(false); // written to again

        for (int y = -sRadius; y <= sRadius; ++y)
            for (int x = -sRadius; x <= sRadius; ++x)
                if (x * x + y * y <= sRadius * sRadius)
                    mOrder.emplace_back(x, y);
        std::stable_sort(mOrder.begin(), mOrder.end(), [](const auto& a, const auto& b) {
            return a.first * a.first + a.second * a.second < b.first * b.first + b.second * b.second;
        });
    }

    void RainCover::update(const osg::Vec3f& camera, float dt, bool atOnce)
    {
        const int x = static_cast<int>(std::lround(camera.x() / sCoverStep));
        const int y = static_cast<int>(std::lround(camera.y() / sCoverStep));
        if (x != mX || y != mY || atOnce)
        {
            mX = x;
            mY = y;
            mNext = 0;
            mFilled = false;
        }

        // Where a cell is not loaded there is nothing to hit yet: such a point stays open and unknown.
        std::set<std::pair<int, int>> loaded;
        for (const MWWorld::CellStore* cell : MWBase::Environment::get().getWorldScene()->getActiveCells())
            if (cell->getCell()->isExterior())
                loaded.emplace(cell->getCell()->getGridX(), cell->getCell()->getGridY());

        const MWPhysics::RayCastingInterface* rays = MWBase::Environment::get().getWorld()->getRayCasting();
        unsigned char* const data = mTexture->getImage()->data();
        int cast = atOnce ? sRaysAtOnce : mFilled ? sRaysAgain : sRaysFilling;
        for (int visits = atOnce ? static_cast<int>(mOrder.size()) : sVisits; visits > 0 && cast > 0; --visits)
        {
            if (mNext == mOrder.size())
            {
                mNext = 0;
                mFilled = true;
                break;
            }
            const auto [dx, dy] = mOrder[mNext++];
            const int px = mX + dx, py = mY + dy;
            const std::size_t at = static_cast<std::size_t>(coverIndex(py) * sCoverSize + coverIndex(px));
            Point& point = mPoints[at];
            const bool here = point.mKnown && point.mX == px && point.mY == py;
            if (here && !mFilled)
                continue;

            const osg::Vec3f place(px * sCoverStep, py * sCoverStep, camera.z());
            const std::pair cell(static_cast<int>(std::floor(place.x() / ESM::Land::REAL_SIZE)),
                static_cast<int>(std::floor(place.y() / ESM::Land::REAL_SIZE)));
            std::uint16_t code = 0;
            const bool known = loaded.contains(cell);
            if (known)
            {
                --cast;
                const MWPhysics::RayCastingResult hit = rays->castRay(place + osg::Vec3f(0.f, 0.f, sReach),
                    place - osg::Vec3f(0.f, 0.f, sReach), MWPhysics::CollisionType_World | MWPhysics::CollisionType_HeightMap);
                // The bare ground covers nothing.
                if (hit.mHit && !hit.mHitObject.isEmpty())
                    code = coverCode(hit.mHitPos.z());
            }
            point = { px, py, known };
            const unsigned char low = static_cast<unsigned char>(code & 0xff), high = static_cast<unsigned char>(code >> 8);
            if (data[at * 2] != low || data[at * 2 + 1] != high)
            {
                data[at * 2] = low;
                data[at * 2 + 1] = high;
                mChanged = true;
            }
        }

        mSinceUpload += dt;
        if (mChanged && (atOnce || mSinceUpload >= sUploadEvery))
        {
            mTexture->getImage()->dirty();
            mChanged = false;
            mSinceUpload = 0.f;
        }
    }
}
