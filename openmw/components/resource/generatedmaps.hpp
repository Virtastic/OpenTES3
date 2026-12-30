// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_RESOURCE_GENERATEDMAPS_HPP
#define OPENMW_COMPONENTS_RESOURCE_GENERATEDMAPS_HPP

#include <osg/Image>
#include <osg/ref_ptr>

#include <cstddef>
#include <deque>
#include <functional>
#include <map>
#include <mutex>
#include <optional>
#include <set>
#include <string>
#include <vector>

#include <components/vfs/pathutil.hpp>

#include "mapworker.hpp"
#include "normalgen.hpp"

namespace VFS
{
    class Manager;
}

namespace Resource
{
    /// OT3-1157: the store of the normal (and, on level 2, specular/gloss) maps generated in the
    /// browser from the player's own diffuse textures (normalgen.hpp). Web only and renderer only:
    /// the engine creates it only on the web build with [Shaders] web generated normal maps > 0, so
    /// the sim peer (native, headless) never has one.
    ///
    /// The auto-use lookups ask it for a namesake map that is not in the VFS (a real _n/_spec from a
    /// data dir always wins: they ask the VFS first). Until a map exists they get nothing, so the
    /// object renders as it does today, and the diffuse is queued. update() hands at most one diffuse a
    /// frame to a thread of the store's own (mapworker.hpp, OT3-2513) and takes in what is finished; it does
    /// not run on loading frames. The map is used on the next load of the cell.
    ///
    /// The browser keeps the maps between visits (OT3-2514; play/streamfs.js, StreamFS.maps): they are read
    /// while the engine starts, so the first cell of the next visit has them.
    ///
    /// Memory is capped: past the budget, maps only the store still holds are dropped oldest first,
    /// and if that is not enough nothing more is generated.
    class GeneratedMaps
    {
    public:
        struct Config
        {
            int mLevel = 1; ///< 1: normals at half size (max 128 px); 2: full size (max 256 px) + gloss
            std::size_t mBudgetBytes = 48u << 20;
            float mFrameMsTarget = 20.f; ///< on slower frames one map at a time is made, on frames of twice this none
            bool mPainted = true; ///< [Shaders] pbr painted: the shininess gets the same roughness bump
            bool mOldRelief = false; ///< the generator before OT3-2511, to compare with (?relief=old)
            std::string mNormalPattern = "_n";
            std::string mSpecularPattern = "_spec";
        };

        /// `loadDiffuse` returns the decoded-or-compressed diffuse image of a VFS path (ImageManager).
        GeneratedMaps(const VFS::Manager* vfs, Config config,
            std::function<osg::ref_ptr<osg::Image>(VFS::Path::NormalizedView)> loadDiffuse);

        enum class State
        {
            None, ///< no map will be made for this path (not a namesake of a generatable diffuse)
            Pending, ///< queued; ask again on a later load
            Ready,
        };

        /// For a namesake map path (textures/x_n.dds or, at level 2, textures/x_spec.dds): Ready when
        /// held, else queues its diffuse and says Pending, or None when it does not apply.
        State request(VFS::Path::NormalizedView mapPath);

        /// Whether a map may be generated from this diffuse (by its class; the file is not read).
        bool mayGenerate(std::string_view diffusePath) const;

        /// The held image of a map path, or null.
        osg::ref_ptr<osg::Image> find(VFS::Path::NormalizedView mapPath);

        /// The frame's step, main thread: takes in finished maps, hands over at most one queued diffuse.
        /// Returns true when a map was added.
        bool update(double frameMs);

        std::size_t bytesHeld() const;
        std::size_t mapsHeld() const;
        std::size_t queued() const;
        int level() const { return mConfig.mLevel; }

        /// Diffuses with the worker at once: a few, so it never runs dry between two frames.
        static constexpr std::size_t kMostInFlight = 4;

        /// The average frame time the reading of diffuses may add (ms): after one that took `ms`, update()
        /// rests cooldownFrames(ms) frames.
        static constexpr double kAverageMs = 2.0;
        static unsigned cooldownFrames(double ms) { return ms <= kAverageMs ? 0u : static_cast<unsigned>(ms / kAverageMs); }

        /// The diffuse path of a namesake map path ("textures/x_n.dds" -> "textures/x.dds"), or empty.
        static std::string diffuseOf(std::string_view mapPath, std::string_view pattern);

    private:
        NormalGen::MaterialClass normalClassOf(std::string_view diffusePath) const;
        struct Entry
        {
            osg::ref_ptr<osg::Image> mNormal;
            osg::ref_ptr<osg::Image> mGloss;
            std::size_t mBytes = 0;
            unsigned long long mSerial = 0;
        };

        /// The bytes and options of a diffuse for the worker, or nothing: cut off (a later load asks again) or refused.
        std::optional<MapJob> prepare(const std::string& diffuse);
        /// Takes a finished map into the store; false when there is none or no room for it.
        bool keep(const MapDone& done, osg::Image::Origin origin, bool fromStore);
        /// OT3-2514: what the browser kept from an earlier visit, as far as it has read it: `packs` of them at most.
        void restore(std::size_t packs);
        /// Gives the browser the maps made since the last time, a few MB at once.
        void save();
        void evictTo(std::size_t target);

        const VFS::Manager* mVFS;
        Config mConfig;
        std::function<osg::ref_ptr<osg::Image>(VFS::Path::NormalizedView)> mLoadDiffuse;

        // Main thread only (update).
        MapWorker mWorker;
        std::optional<MapJob> mJob; ///< read, and not taken by the worker yet
        std::map<std::string, osg::Image::Origin> mOrigins; ///< of the diffuses handed over

        std::uint32_t mVersion = 0; ///< of the maps this visit makes; kept ones of another are dropped
        std::vector<std::uint8_t> mUnsaved; ///< a pack (mappack.hpp)
        std::set<std::string, std::less<>> mSaved; ///< diffuses the browser has the maps of, or is being given
        unsigned mSaveFrames = 0;

        mutable std::mutex mMutex;
        std::map<std::string, Entry, std::less<>> mHeld; ///< by diffuse path
        std::set<std::string, std::less<>> mRefused; ///< diffuse paths that gave no map (flat, Off, unreadable)
        std::set<std::string, std::less<>> mQueuedSet;
        std::deque<std::string> mQueue;
        std::size_t mBytes = 0;
        unsigned long long mSerial = 0;
        bool mFull = false;
        unsigned mFullFrames = 0;
        unsigned mCooldown = 0;
    };
}

#endif
