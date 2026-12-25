// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "generatedmaps.hpp"

#include "materials.hpp"

#include <algorithm>
#include <chrono>
#include <cstring>
#include <vector>

#include <osg/GL>

#include <components/debug/debuglog.hpp>
#include <components/vfs/manager.hpp>

#include "normalgen.hpp"
#include "s3tcdecode.hpp"

#ifndef GL_RG
#define GL_RG 0x8227
#endif
#ifndef GL_RG8
#define GL_RG8 0x822B
#endif
#ifndef GL_BGR
#define GL_BGR 0x80E0
#endif
#ifndef GL_BGRA
#define GL_BGRA 0x80E1
#endif

namespace Resource
{
    namespace
    {
        /// Level 0 of the diffuse as tightly packed RGBA8, or false (unsupported format).
        bool decodeLevel0(const osg::Image& image, std::vector<std::uint8_t>& rgba)
        {
            const int w = image.s(), h = image.t();
            if (w <= 0 || h <= 0 || image.r() != 1 || image.data() == nullptr)
                return false;
            rgba.assign(static_cast<std::size_t>(w) * h * 4, 255);
            if (const auto format = s3tcFormatOf(image.getPixelFormat()))
            {
                const int channels = s3tcDecodedChannels(*format);
                std::vector<std::uint8_t> decoded(static_cast<std::size_t>(w) * h * channels);
                const std::size_t size = s3tcLevelSize(*format, w, h);
                if (!decodeS3tc(*format, image.data(), size, w, h, decoded.data()))
                    return false;
                for (std::size_t i = 0, n = static_cast<std::size_t>(w) * h; i < n; ++i)
                    for (int c = 0; c < channels; ++c)
                        rgba[i * 4 + c] = decoded[i * channels + c];
                return true;
            }
            if (image.getDataType() != GL_UNSIGNED_BYTE)
                return false;
            const GLenum pf = image.getPixelFormat();
            int channels = 0;
            bool bgr = false;
            switch (pf)
            {
                case GL_RGB:
                    channels = 3;
                    break;
                case GL_RGBA:
                    channels = 4;
                    break;
                case GL_BGR:
                    channels = 3;
                    bgr = true;
                    break;
                case GL_BGRA:
                    channels = 4;
                    bgr = true;
                    break;
                default:
                    return false;
            }
            const unsigned int rowStep = image.getRowStepInBytes();
            for (int y = 0; y < h; ++y)
            {
                const unsigned char* row = image.data() + static_cast<std::size_t>(y) * rowStep;
                for (int x = 0; x < w; ++x)
                {
                    std::uint8_t* o = &rgba[(static_cast<std::size_t>(y) * w + x) * 4];
                    const unsigned char* p = row + static_cast<std::size_t>(x) * channels;
                    o[0] = bgr ? p[2] : p[0];
                    o[1] = p[1];
                    o[2] = bgr ? p[0] : p[2];
                    if (channels == 4)
                        o[3] = p[3];
                }
            }
            return true;
        }

        /// An osg::Image holding a whole generated chain (level 0 first), with its mip offsets.
        osg::ref_ptr<osg::Image> makeImage(const std::vector<NormalGen::Level>& levels, GLint internalFormat,
            GLenum pixelFormat, const std::string& fileName, osg::Image::Origin origin)
        {
            std::size_t total = 0;
            for (const auto& l : levels)
                total += l.mData.size();
            auto* data = new unsigned char[total];
            osg::Image::MipmapDataType offsets;
            std::size_t at = 0;
            for (std::size_t i = 0; i < levels.size(); ++i)
            {
                if (i > 0)
                    offsets.push_back(static_cast<unsigned int>(at));
                std::memcpy(data + at, levels[i].mData.data(), levels[i].mData.size());
                at += levels[i].mData.size();
            }
            osg::ref_ptr<osg::Image> image = new osg::Image;
            image->setImage(levels[0].mWidth, levels[0].mHeight, 1, internalFormat, pixelFormat, GL_UNSIGNED_BYTE,
                data, osg::Image::USE_NEW_DELETE, 1);
            image->setMipmapLevels(offsets);
            image->setFileName(fileName);
            image->setOrigin(origin);
            return image;
        }

        bool endsWithPattern(std::string_view path, std::string_view pattern, std::size_t& stemEnd)
        {
            const auto dot = path.rfind('.');
            if (dot == std::string_view::npos || pattern.empty() || dot < pattern.size())
                return false;
            if (path.substr(dot - pattern.size(), pattern.size()) != pattern)
                return false;
            stemEnd = dot - pattern.size();
            return true;
        }
    }

    GeneratedMaps::GeneratedMaps(const VFS::Manager* vfs, Config config,
        std::function<osg::ref_ptr<osg::Image>(VFS::Path::NormalizedView)> loadDiffuse)
        : mVFS(vfs)
        , mConfig(std::move(config))
        , mLoadDiffuse(std::move(loadDiffuse))
    {
    }

    std::string GeneratedMaps::diffuseOf(std::string_view mapPath, std::string_view pattern)
    {
        std::size_t stemEnd = 0;
        if (!endsWithPattern(mapPath, pattern, stemEnd))
            return {};
        std::string diffuse(mapPath.substr(0, stemEnd));
        diffuse += mapPath.substr(mapPath.rfind('.'));
        return diffuse;
    }

    NormalGen::MaterialClass GeneratedMaps::normalClassOf(std::string_view diffusePath) const
    {
        // OT3-1181: materials.yaml's `normal:` field where a rule names one, else the name heuristic.
        return sharedMaterials(mVFS).lookup(diffusePath).mNormal.value_or(NormalGen::classify(diffusePath));
    }

    GeneratedMaps::State GeneratedMaps::request(VFS::Path::NormalizedView mapPath)
    {
        std::string diffuse = diffuseOf(mapPath.value(), mConfig.mNormalPattern);
        const bool gloss = diffuse.empty();
        if (gloss)
        {
            if (mConfig.mLevel < 2)
                return State::None;
            diffuse = diffuseOf(mapPath.value(), mConfig.mSpecularPattern);
            if (diffuse.empty())
                return State::None;
        }
        if (normalClassOf(diffuse) == NormalGen::MaterialClass::Off)
            return State::None;

        std::lock_guard<std::mutex> lock(mMutex);
        if (const auto it = mHeld.find(diffuse); it != mHeld.end())
        {
            it->second.mSerial = ++mSerial;
            return (gloss ? it->second.mGloss : it->second.mNormal) ? State::Ready : State::None;
        }
        if (mRefused.contains(diffuse) || mFull)
            return State::None;
        if (!mVFS->exists(VFS::Path::Normalized(diffuse)))
            return State::None;
        if (mQueuedSet.insert(diffuse).second)
            mQueue.push_back(diffuse);
        return State::Pending;
    }

    bool GeneratedMaps::mayGenerate(std::string_view diffusePath) const
    {
        return normalClassOf(diffusePath) != NormalGen::MaterialClass::Off;
    }

    osg::ref_ptr<osg::Image> GeneratedMaps::find(VFS::Path::NormalizedView mapPath)
    {
        std::string diffuse = diffuseOf(mapPath.value(), mConfig.mNormalPattern);
        bool gloss = false;
        if (diffuse.empty())
        {
            diffuse = diffuseOf(mapPath.value(), mConfig.mSpecularPattern);
            gloss = true;
            if (diffuse.empty())
                return nullptr;
        }
        std::lock_guard<std::mutex> lock(mMutex);
        const auto it = mHeld.find(diffuse);
        if (it == mHeld.end())
            return nullptr;
        return gloss ? it->second.mGloss : it->second.mNormal;
    }

    bool GeneratedMaps::update(double frameMs)
    {
        std::string next;
        {
            std::lock_guard<std::mutex> lock(mMutex);
            // At the cap, look every few seconds for maps the scene let go of.
            if (mFull && ++mFullFrames % 300 == 0)
                evictTo(mConfig.mBudgetBytes - mConfig.mBudgetBytes / 8);
            if (mCooldown > 0)
            {
                --mCooldown;
                return false;
            }
            if (mQueue.empty() || frameMs > mConfig.mFrameMsTarget)
                return false;
            next = std::move(mQueue.front());
            mQueue.pop_front();
            mQueuedSet.erase(next);
        }
        const auto t0 = std::chrono::steady_clock::now();
        const bool made = generateOne(next);
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        // Rest a frame per kAverageMs the map cost, so the average added frame time stays under it.
        std::lock_guard<std::mutex> lock(mMutex);
        mCooldown = cooldownFrames(ms);
        return made;
    }

    bool GeneratedMaps::generateOne(const std::string& diffuse)
    {
        osg::ref_ptr<osg::Image> image = mLoadDiffuse(VFS::Path::Normalized(diffuse));
        if (!image) // cut off (finding 1350): not refused for good, a later load asks again
            return false;
        std::vector<std::uint8_t> rgba;
        NormalGen::Result result;
        NormalGen::Options options;
        // OT3-1181: the class and the gloss map's roughness come from the shared material table
        // (materials.yaml), so the generated maps and PBR-lite agree on every texture.
        const Material material = sharedMaterials(mVFS).lookup(diffuse);
        options.mClass = material.mNormal.value_or(NormalGen::classify(diffuse));
        // The gloss map's shininess replaces the roughness uniform in the shader, so it is made from the same
        // number: grit floor and painted bump included (else high shows a metal shinier than mid does).
        options.mRoughness = effectiveRoughness(material, mConfig.mPainted);
        options.mLightIsLow = material.mLightJoints;
        auto* const generate = mConfig.mOldRelief ? &NormalGen::Old::generate : &NormalGen::generate;
        if (mConfig.mOldRelief)
            options.mRoughness = material.mMatched ? std::optional(material.mRoughness) : std::nullopt;
        options.mDownscale = mConfig.mLevel >= 2 ? 1 : 2;
        options.mMaxSize = mConfig.mLevel >= 2 ? 256 : 128;
        options.mGloss = mConfig.mLevel >= 2;
        if (!decodeLevel0(*image, rgba)
            || !generate(rgba.data(), image->s(), image->t(), options, result))
        {
            std::lock_guard<std::mutex> lock(mMutex);
            mRefused.insert(diffuse);
            return false;
        }

        const std::size_t bytes = NormalGen::byteSize(result);
        Entry entry;
        entry.mBytes = bytes;
        std::string stem = diffuse.substr(0, diffuse.rfind('.'));
        std::string ext = diffuse.substr(diffuse.rfind('.'));
        entry.mNormal = makeImage(result.mNormal, GL_RG8, GL_RG, stem + mConfig.mNormalPattern + ext, image->getOrigin());
        if (!result.mGloss.empty())
            entry.mGloss
                = makeImage(result.mGloss, GL_RGBA8, GL_RGBA, stem + mConfig.mSpecularPattern + ext, image->getOrigin());

        std::lock_guard<std::mutex> lock(mMutex);
        if (mBytes + bytes > mConfig.mBudgetBytes)
            evictTo(mConfig.mBudgetBytes > bytes ? mConfig.mBudgetBytes - bytes : 0);
        if (mBytes + bytes > mConfig.mBudgetBytes)
        {
            // Everything held is in use: stop generating until the scene lets some go.
            mFull = true;
            mQueue.clear();
            mQueuedSet.clear();
            Log(Debug::Info) << "Generated maps: budget of " << (mConfig.mBudgetBytes >> 20) << " MB reached ("
                             << mHeld.size() << " maps)";
            return false;
        }
        entry.mSerial = ++mSerial;
        mBytes += bytes;
        mHeld.emplace(diffuse, std::move(entry));
        return true;
    }

    void GeneratedMaps::evictTo(std::size_t target)
    {
        // Oldest first, and only maps no texture holds any more (the store's own reference only).
        std::vector<std::pair<unsigned long long, std::string>> order;
        for (const auto& [path, e] : mHeld)
        {
            const bool normalFree = !e.mNormal || e.mNormal->referenceCount() <= 1;
            const bool glossFree = !e.mGloss || e.mGloss->referenceCount() <= 1;
            if (normalFree && glossFree)
                order.emplace_back(e.mSerial, path);
        }
        std::sort(order.begin(), order.end());
        for (const auto& [serial, path] : order)
        {
            if (mBytes <= target)
                break;
            const auto it = mHeld.find(path);
            mBytes -= it->second.mBytes;
            mHeld.erase(it);
        }
        if (mBytes <= target)
            mFull = false;
    }

    std::size_t GeneratedMaps::bytesHeld() const
    {
        std::lock_guard<std::mutex> lock(mMutex);
        return mBytes;
    }

    std::size_t GeneratedMaps::mapsHeld() const
    {
        std::lock_guard<std::mutex> lock(mMutex);
        return mHeld.size();
    }

    std::size_t GeneratedMaps::queued() const
    {
        std::lock_guard<std::mutex> lock(mMutex);
        return mQueue.size();
    }
}
