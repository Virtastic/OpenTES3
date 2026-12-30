// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "mapworker.hpp"

#include <condition_variable>
#include <deque>
#include <mutex>
#include <new>
#include <system_error>
#include <thread>
#include <utility>

#include "s3tcdecode.hpp"

namespace Resource
{
    namespace
    {
        /// Level 0 as tightly packed RGBA8, or false (short data).
        bool decode(const MapJob& job, std::vector<std::uint8_t>& rgba)
        {
            const int w = job.mWidth, h = job.mHeight;
            if (w <= 0 || h <= 0)
                return false;
            const std::size_t texels = static_cast<std::size_t>(w) * h;
            rgba.assign(texels * 4, 255);
            if (job.mPixels <= MapPixels::Dxt5)
            {
                const S3tcFormat format = job.mPixels == MapPixels::Dxt1Rgb ? S3tcFormat::Dxt1Rgb
                    : job.mPixels == MapPixels::Dxt1Rgba                    ? S3tcFormat::Dxt1Rgba
                    : job.mPixels == MapPixels::Dxt3                        ? S3tcFormat::Dxt3
                                                                            : S3tcFormat::Dxt5;
                const int channels = s3tcDecodedChannels(format);
                if (channels == 4)
                    return decodeS3tc(format, job.mBytes.data(), job.mBytes.size(), w, h, rgba.data());
                std::vector<std::uint8_t> rgb(texels * channels);
                if (!decodeS3tc(format, job.mBytes.data(), job.mBytes.size(), w, h, rgb.data()))
                    return false;
                for (std::size_t i = 0; i < texels; ++i)
                    for (int c = 0; c < channels; ++c)
                        rgba[i * 4 + c] = rgb[i * channels + c];
                return true;
            }
            const bool bgr = job.mPixels == MapPixels::Bgr || job.mPixels == MapPixels::Bgra;
            const std::size_t channels = job.mPixels == MapPixels::Rgba || job.mPixels == MapPixels::Bgra ? 4 : 3;
            const std::size_t row = static_cast<std::size_t>(w) * channels;
            if (job.mRowStep < row || job.mBytes.size() < job.mRowStep * (h - 1) + row)
                return false;
            for (int y = 0; y < h; ++y)
            {
                const std::uint8_t* p = job.mBytes.data() + static_cast<std::size_t>(y) * job.mRowStep;
                std::uint8_t* o = rgba.data() + static_cast<std::size_t>(y) * w * 4;
                for (int x = 0; x < w; ++x, p += channels, o += 4)
                {
                    o[0] = bgr ? p[2] : p[0];
                    o[1] = p[1];
                    o[2] = bgr ? p[0] : p[2];
                    if (channels == 4)
                        o[3] = p[3];
                }
            }
            return true;
        }
    }

    MapDone runMapJob(const MapJob& job)
    {
        MapDone done;
        done.mName = job.mName;
        try
        {
            std::vector<std::uint8_t> rgba;
            auto* const generate = job.mOldRelief ? &NormalGen::Old::generate : &NormalGen::generate;
            done.mMade = decode(job, rgba) && generate(rgba.data(), job.mWidth, job.mHeight, job.mOptions, done.mResult);
        }
        catch (const std::bad_alloc&)
        {
            // Out of memory on a thread nobody watches would end the game; a wall without relief does not.
            done.mMade = false;
        }
        return done;
    }

    struct MapWorker::Shared
    {
        std::mutex mMutex;
        std::condition_variable mWake;
        std::deque<MapJob> mJobs;
        std::vector<MapDone> mDone;
        bool mStop = false;

        /// Holds the lock only to move a job out and a result in.
        void run()
        {
            for (;;)
            {
                MapJob job;
                {
                    std::unique_lock<std::mutex> lock(mMutex);
                    mWake.wait(lock, [this] { return mStop || !mJobs.empty(); });
                    if (mStop)
                        return;
                    job = std::move(mJobs.front());
                    mJobs.pop_front();
                }
                MapDone done = runMapJob(job);
                std::lock_guard<std::mutex> lock(mMutex);
                mDone.push_back(std::move(done));
            }
        }
    };

    MapWorker::MapWorker()
        : mShared(std::make_shared<Shared>())
    {
    }

    MapWorker::~MapWorker()
    {
        {
            std::lock_guard<std::mutex> lock(mShared->mMutex);
            mShared->mStop = true;
        }
        mShared->mWake.notify_all();
    }

    bool MapWorker::submit(MapJob& job)
    {
        if (!mStarted)
        {
            mStarted = true;
            try
            {
                // Detached, and the state is shared: a join could wait for a thread the browser has not started.
                std::thread([shared = mShared] { shared->run(); }).detach();
            }
            catch (const std::system_error&)
            {
                mThreaded = false;
            }
        }
        std::unique_lock<std::mutex> lock(mShared->mMutex, std::try_to_lock);
        if (!lock.owns_lock())
            return false;
        if (mThreaded)
            mShared->mJobs.push_back(std::move(job));
        else
            mShared->mDone.push_back(runMapJob(job));
        ++mInFlight;
        lock.unlock();
        mShared->mWake.notify_one();
        return true;
    }

    void MapWorker::collect(std::vector<MapDone>& out)
    {
        if (mInFlight == 0)
            return;
        std::vector<MapDone> done;
        {
            std::unique_lock<std::mutex> lock(mShared->mMutex, std::try_to_lock);
            if (!lock.owns_lock())
                return;
            done.swap(mShared->mDone);
        }
        mInFlight -= done.size();
        for (MapDone& d : done)
            out.push_back(std::move(d));
    }
}
