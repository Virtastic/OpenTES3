// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_RESOURCE_MAPWORKER_HPP
#define OPENMW_COMPONENTS_RESOURCE_MAPWORKER_HPP

#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include "normalgen.hpp"

namespace Resource
{
    /// How the bytes of a MapJob are laid out.
    enum class MapPixels
    {
        Dxt1Rgb,
        Dxt1Rgba,
        Dxt3,
        Dxt5,
        Rgb,
        Rgba,
        Bgr,
        Bgra,
    };

    struct MapJob
    {
        std::string mName;
        MapPixels mPixels = MapPixels::Rgba;
        int mWidth = 0;
        int mHeight = 0;
        std::size_t mRowStep = 0; ///< bytes from row to row; not used for the DXT layouts
        std::vector<std::uint8_t> mBytes; ///< level 0, a copy: the engine may free the image meanwhile
        NormalGen::Options mOptions;
        bool mOldRelief = false; ///< the generator before OT3-2511 (?relief=old)
    };

    struct MapDone
    {
        std::string mName;
        bool mMade = false; ///< false: flat, too small or unreadable, there is no map
        NormalGen::Result mResult;
    };

    /// Decodes and generates one job.
    MapDone runMapJob(const MapJob& job);

    /// OT3-2513: the generated maps' own thread. It only computes: bytes in, bytes out, no file, no log and no
    /// lock of the engine, so it cannot hold the browser's main thread up (the engine's shared WorkQueue
    /// did, and runs inline on the web). The main thread never waits for it either: submit() and collect()
    /// come back at once when the worker has the lock, and the destructor leaves the thread to end by itself.
    class MapWorker
    {
    public:
        MapWorker();
        ~MapWorker();
        MapWorker(const MapWorker&) = delete;
        MapWorker& operator=(const MapWorker&) = delete;

        /// Hands a job over; the thread starts with the first one. False, with the job untouched, when the
        /// worker is just taking or giving one: ask again next frame.
        bool submit(MapJob& job);

        /// Appends what is ready to `out`.
        void collect(std::vector<MapDone>& out);

        /// Jobs handed over and not collected yet.
        std::size_t inFlight() const { return mInFlight; }

        /// Whether the browser gave a thread. Without one the jobs run in submit(), as they did before.
        bool threaded() const { return mThreaded; }

    private:
        struct Shared;
        std::shared_ptr<Shared> mShared;
        std::size_t mInFlight = 0;
        bool mStarted = false;
        bool mThreaded = true;
    };
}

#endif
