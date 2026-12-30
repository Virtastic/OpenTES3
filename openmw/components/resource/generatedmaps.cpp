// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "generatedmaps.hpp"

#include "mappack.hpp"
#include "materials.hpp"

#include <algorithm>
#include <chrono>
#include <cstring>
#include <optional>
#include <vector>

#include <osg/GL>

#include <components/debug/debuglog.hpp>
#include <components/vfs/manager.hpp>

#include "normalgen.hpp"
#include "s3tcdecode.hpp"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>

// The page's store of the maps (play/streamfs.js, StreamFS.maps). Main thread. Addresses go over as doubles:
// a wasm64 pointer would arrive as a BigInt.
// clang-format off
EM_JS(double, omw_maps_next, (), {
    const m = globalThis.StreamFS && globalThis.StreamFS.maps;
    return m ? m.next() : 0;
});
EM_JS(void, omw_maps_copy, (double to), {
    HEAPU8.set(globalThis.StreamFS.maps.take(), to);
});
EM_JS(void, omw_maps_stale, (), {
    globalThis.StreamFS.maps.stale();
});
EM_JS(void, omw_maps_put, (double from, double size), {
    const m = globalThis.StreamFS && globalThis.StreamFS.maps;
    if (m) m.put(HEAPU8.slice(from, from + size));
});
// clang-format on
#else
static double omw_maps_next() { return 0; }
static void omw_maps_copy(double) {}
static void omw_maps_stale() {}
static void omw_maps_put(double, double) {}
#endif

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
        /// Copies level 0 of the diffuse into the job, or false (unsupported format, no bytes).
        bool copyLevel0(const osg::Image& image, MapJob& job)
        {
            if (image.s() <= 0 || image.t() <= 0 || image.r() != 1 || image.data() == nullptr)
                return false;
            job.mWidth = image.s();
            job.mHeight = image.t();
            std::size_t size = 0;
            if (const auto format = s3tcFormatOf(image.getPixelFormat()))
            {
                switch (*format)
                {
                    case S3tcFormat::Dxt1Rgb:
                        job.mPixels = MapPixels::Dxt1Rgb;
                        break;
                    case S3tcFormat::Dxt1Rgba:
                        job.mPixels = MapPixels::Dxt1Rgba;
                        break;
                    case S3tcFormat::Dxt3:
                        job.mPixels = MapPixels::Dxt3;
                        break;
                    case S3tcFormat::Dxt5:
                        job.mPixels = MapPixels::Dxt5;
                        break;
                }
                size = s3tcLevelSize(*format, job.mWidth, job.mHeight);
            }
            else
            {
                if (image.getDataType() != GL_UNSIGNED_BYTE)
                    return false;
                std::size_t channels = 4;
                switch (image.getPixelFormat())
                {
                    case GL_RGB:
                        job.mPixels = MapPixels::Rgb;
                        channels = 3;
                        break;
                    case GL_RGBA:
                        job.mPixels = MapPixels::Rgba;
                        break;
                    case GL_BGR:
                        job.mPixels = MapPixels::Bgr;
                        channels = 3;
                        break;
                    case GL_BGRA:
                        job.mPixels = MapPixels::Bgra;
                        break;
                    default:
                        return false;
                }
                job.mRowStep = image.getRowStepInBytes();
                size = job.mRowStep * (job.mHeight - 1) + job.mWidth * channels; // the last row may end early
            }
            job.mBytes.assign(image.data(), image.data() + size);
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
        const std::uint32_t parts[] = { kMapsVersion, sharedMaterials(mVFS).hash(),
            static_cast<std::uint32_t>(mConfig.mLevel), mConfig.mPainted ? 1u : 0u, mConfig.mOldRelief ? 1u : 0u };
        mVersion = hashBytes(parts, sizeof(parts));
        restore(1000);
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
        std::vector<MapDone> done;
        mWorker.collect(done);
        bool made = false;
        for (const MapDone& d : done)
        {
            osg::Image::Origin origin = osg::Image::BOTTOM_LEFT;
            if (const auto it = mOrigins.find(d.mName); it != mOrigins.end())
            {
                origin = it->second;
                mOrigins.erase(it);
            }
            made = keep(d, origin, false) || made;
        }
        restore(1); // what came after the start: a pack of 2 MB a frame
        save();

        if (!mJob)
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
                    return made;
                }
                // A device that is behind its target still gets its maps, one at a time. One that is far behind
                // gets none: on WebGPU each diffuse is read again here, on the main thread.
                const std::size_t most = frameMs > 2 * mConfig.mFrameMsTarget ? 0
                    : frameMs > mConfig.mFrameMsTarget                        ? 1
                                                                              : kMostInFlight;
                if (mQueue.empty() || mWorker.inFlight() >= most)
                    return made;
                next = std::move(mQueue.front());
                mQueue.pop_front();
            }
            const auto t0 = std::chrono::steady_clock::now();
            mJob = prepare(next);
            const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
            // Reading a diffuse whose bytes were freed costs this thread time: rest a frame per kAverageMs.
            std::lock_guard<std::mutex> lock(mMutex);
            mCooldown = cooldownFrames(ms);
            if (!mJob)
            {
                mQueuedSet.erase(next);
                return made;
            }
        }
        if (mWorker.submit(*mJob))
            mJob.reset();
        return made;
    }

    std::optional<MapJob> GeneratedMaps::prepare(const std::string& diffuse)
    {
        osg::ref_ptr<osg::Image> image = mLoadDiffuse(VFS::Path::Normalized(diffuse));
        if (!image) // cut off (finding 1350): not refused for good, a later load asks again
            return std::nullopt;
        MapJob job;
        if (!copyLevel0(*image, job))
        {
            std::lock_guard<std::mutex> lock(mMutex);
            mRefused.insert(diffuse);
            return std::nullopt;
        }
        job.mName = diffuse;
        // OT3-1181: the class and the gloss map's roughness come from the shared material table
        // (materials.yaml), so the generated maps and PBR-lite agree on every texture.
        NormalGen::Options& options = job.mOptions;
        const Material material = sharedMaterials(mVFS).lookup(diffuse);
        options.mClass = material.mNormal.value_or(NormalGen::classify(diffuse));
        // The gloss map's shininess replaces the roughness uniform in the shader, so it is made from the same
        // number: grit floor and painted bump included (else high shows a metal shinier than mid does).
        options.mRoughness = effectiveRoughness(material, mConfig.mPainted);
        options.mLightIsLow = material.mLightJoints;
        job.mOldRelief = mConfig.mOldRelief;
        if (mConfig.mOldRelief)
            options.mRoughness = material.mMatched ? std::optional(material.mRoughness) : std::nullopt;
        options.mDownscale = mConfig.mLevel >= 2 ? 1 : 2;
        options.mMaxSize = mConfig.mLevel >= 2 ? 256 : 128;
        options.mGloss = mConfig.mLevel >= 2;
        mOrigins[diffuse] = image->getOrigin();
        return job;
    }

    void GeneratedMaps::restore(std::size_t packs)
    {
        for (; packs > 0; --packs)
        {
            const auto size = static_cast<std::size_t>(omw_maps_next());
            if (size == 0)
                return;
            std::vector<std::uint8_t> pack(size);
            omw_maps_copy(static_cast<double>(reinterpret_cast<std::uintptr_t>(pack.data())));
            std::vector<StoredMap> maps;
            if (!readMaps(pack.data(), pack.size(), mVersion, maps))
            {
                omw_maps_stale();
                continue;
            }
            std::size_t kept = 0;
            for (const StoredMap& m : maps)
            {
                mSaved.insert(m.mMap.mName);
                kept += keep(m.mMap, m.mOrigin == osg::Image::TOP_LEFT ? osg::Image::TOP_LEFT : osg::Image::BOTTOM_LEFT, true);
            }
            Log(Debug::Info) << "Generated maps: " << kept << " kept from an earlier visit";
        }
    }

    void GeneratedMaps::save()
    {
        constexpr std::size_t part = 2u << 20; // about a millisecond to hand over
        constexpr unsigned quietFrames = 600;
        if (mUnsaved.empty() || (mUnsaved.size() < part && ++mSaveFrames < quietFrames))
            return;
        omw_maps_put(static_cast<double>(reinterpret_cast<std::uintptr_t>(mUnsaved.data())), static_cast<double>(mUnsaved.size()));
        mUnsaved.clear();
        mSaveFrames = 0;
    }

    bool GeneratedMaps::keep(const MapDone& done, osg::Image::Origin origin, bool fromStore)
    {
        const std::string& diffuse = done.mName;
        const NormalGen::Result& result = done.mResult;
        Entry entry;
        const std::size_t bytes = entry.mBytes = NormalGen::byteSize(result);
        if (done.mMade)
        {
            const std::string stem = diffuse.substr(0, diffuse.rfind('.'));
            const std::string ext = diffuse.substr(diffuse.rfind('.'));
            entry.mNormal = makeImage(result.mNormal, GL_RG8, GL_RG, stem + mConfig.mNormalPattern + ext, origin);
            if (!result.mGloss.empty())
                entry.mGloss
                    = makeImage(result.mGloss, GL_RGBA8, GL_RGBA, stem + mConfig.mSpecularPattern + ext, origin);
        }

        std::lock_guard<std::mutex> lock(mMutex);
        mQueuedSet.erase(diffuse);
        if (!done.mMade)
        {
            mRefused.insert(diffuse);
            return false;
        }
        if (!fromStore && mBytes + bytes > mConfig.mBudgetBytes)
            evictTo(mConfig.mBudgetBytes > bytes ? mConfig.mBudgetBytes - bytes : 0);
        if (mBytes + bytes > mConfig.mBudgetBytes)
        {
            if (fromStore)
                return false;
            // Everything held is in use: stop generating until the scene lets some go.
            if (!mFull)
                Log(Debug::Info) << "Generated maps: budget of " << (mConfig.mBudgetBytes >> 20) << " MB reached ("
                                 << mHeld.size() << " maps)";
            mFull = true;
            mQueue.clear();
            mQueuedSet.clear();
            return false;
        }
        if (!fromStore && mSaved.insert(diffuse).second)
        {
            writeMap(mUnsaved, mVersion, done, origin);
            mSaveFrames = 0;
        }
        // The newest pack comes first: by order of arrival the last place's maps would go before the oldest.
        // A kept map counts from its first use in this visit (request).
        entry.mSerial = fromStore ? 0 : ++mSerial;
        if (mHeld.emplace(diffuse, std::move(entry)).second)
            mBytes += bytes;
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
