#ifndef OPENMW_COMPONENTS_SLOWRELEASE_H
#define OPENMW_COMPONENTS_SLOWRELEASE_H

#include <algorithm>
#include <chrono>
#include <cstddef>
#include <iterator>
#include <mutex>
#include <vector>

namespace SceneUtil
{
    /// Finding 1660 (OT3-2793), web build: lets go of the things of a place left behind a few at a time.
    /// Elsewhere a worker thread does it (UnrefQueue::flush, CellPreloader's UpdateCacheItem). In the browser the
    /// work queue runs on the caller, so all of it, a town's models or everything that stood in it, was deleted
    /// inside one frame of play. As with the worker thread, when exactly something goes is not promised.
    /// Ref is a reference counted pointer; what is held here is in use by nobody else that knows of it.
    template <class Ref, class Clock = std::chrono::steady_clock>
    class SlowRelease
    {
    public:
        /// What a frame may spend, and the share of what waits that goes even if that takes longer: whatever
        /// comes in, it does not pile up from one place to the next.
        static constexpr std::chrono::microseconds sBudget{ 1500 };
        static constexpr std::size_t sShare = 240;
        /// The clock is asked once for this many.
        static constexpr std::size_t sStep = 8;

        template <class T>
        void add(std::vector<T>&& refs)
        {
            const std::lock_guard lock(mMutex);
            mHeld.insert(mHeld.end(), std::move_iterator(refs.begin()), std::move_iterator(refs.end()));
            refs.clear();
        }

        /// Once a frame. Returns how many went. Newest first: no element is ever moved to close a gap.
        std::size_t drain()
        {
            const typename Clock::time_point start = Clock::now();
            std::size_t gone = 0;
            std::size_t least = 0;
            std::vector<Ref> batch;
            batch.reserve(sStep);
            do
            {
                {
                    const std::lock_guard lock(mMutex);
                    if (gone == 0)
                        least = mHeld.size() / sShare;
                    const std::size_t n = std::min(sStep, mHeld.size());
                    if (n == 0)
                        break;
                    batch.assign(std::move_iterator(mHeld.end() - n), std::move_iterator(mHeld.end()));
                    mHeld.erase(mHeld.end() - n, mHeld.end());
                    gone += n;
                }
                batch.clear(); // outside the lock: a destructor may bring more
            } while (gone < least || Clock::now() - start < sBudget);
            return gone;
        }

        /// Everything, at the end of the game.
        void clear()
        {
            std::vector<Ref> all;
            {
                const std::lock_guard lock(mMutex);
                all.swap(mHeld);
            }
        }

        std::size_t getSize() const
        {
            const std::lock_guard lock(mMutex);
            return mHeld.size();
        }

    private:
        mutable std::mutex mMutex;
        std::vector<Ref> mHeld;
    };
}

#endif
