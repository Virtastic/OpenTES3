// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_DEBUG_ASYNCLOG_H
#define OPENMW_COMPONENTS_DEBUG_ASYNCLOG_H

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstddef>
#include <functional>
#include <mutex>
#include <string>
#include <string_view>
#include <thread>
#include <utility>

#include <time.h>

namespace Debug
{
    /// OT3-3461: one log target (a file, a pipe) written by a thread of its own. The simulator wrote and flushed each line
    /// inside its frame, so a slow disk stopped the whole world for as long as one write took (4.4 s seen).
    /// Nothing is dropped: with `capacity` bytes waiting, push() waits for room, as every line did before.
    /// Never destroyed (the thread runs until the process ends): finish() before the target goes away.
    class AsyncLog
    {
    public:
        using Write = std::function<void(const char* data, std::size_t size)>;

        explicit AsyncLog(Write write, std::size_t capacity = 4 * 1024 * 1024)
            : mWrite(std::move(write))
            , mCapacity(capacity)
        {
            std::thread([this] { run(); }).detach();
        }

        AsyncLog(const AsyncLog&) = delete;
        AsyncLog& operator=(const AsyncLog&) = delete;

        void push(std::string_view text)
        {
            std::unique_lock lock(mMutex);
            mRoom.wait(lock, [&] { return mWaiting.size() < mCapacity; });
            if (mFinished)
            {
                mWrite(text.data(), text.size());
                return;
            }
            mPending.fetch_add(text.size());
            mWaiting.append(text);
            mWork.notify_one();
        }

        /// True once everything pushed has been written. Takes no lock and allocates nothing: a crash handler may call it.
        bool drained(int timeoutMs) const noexcept
        {
            for (int waited = 0; mPending.load() != 0; ++waited)
            {
                if (waited >= timeoutMs)
                    return false;
                const timespec ms{ 0, 1000000 };
                nanosleep(&ms, nullptr);
            }
            return true;
        }

        /// Writes out what waits; from then on push() writes itself. A target that still blocks after the timeout is left
        /// to the thread.
        bool finish(int timeoutMs)
        {
            const auto end = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeoutMs);
            while (std::chrono::steady_clock::now() < end)
            {
                drained(timeoutMs);
                const std::lock_guard lock(mMutex);
                if (mPending.load() == 0)
                {
                    mFinished = true;
                    return true;
                }
            }
            return false;
        }

    private:
        void run()
        {
            std::string out;
            while (true)
            {
                {
                    std::unique_lock lock(mMutex);
                    mWork.wait(lock, [&] { return !mWaiting.empty(); });
                    out.swap(mWaiting);
                }
                mRoom.notify_all();
                mWrite(out.data(), out.size());
                mPending.fetch_sub(out.size());
                out.clear();
            }
        }

        const Write mWrite;
        const std::size_t mCapacity;
        std::mutex mMutex;
        std::condition_variable mWork;
        std::condition_variable mRoom;
        std::string mWaiting;
        std::atomic<std::size_t> mPending{ 0 }; // waiting or being written
        bool mFinished = false;
    };
}

#endif
