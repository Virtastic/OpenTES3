#ifndef GAME_SOUND_PENDINGSOUNDS_H
#define GAME_SOUND_PENDINGSOUNDS_H

#include <algorithm>
#include <utility>
#include <vector>

namespace MWSound
{
    /// OT3-3685: EFFECT SOUNDS WAITING FOR THEIR BYTES, as voice lines do (pendingsays.hpp). In the browser a sound's
    /// file is on the network or on the device until it is first played, and opening it stopped the game (the first
    /// click of a character creation 0.7 and 1.3 s, a step 0.4 s, 25 December). It is played when it is here:
    ///  - A sound that plays once belongs to what was just seen: later than sLate it is not played at all.
    ///  - A loop (a fire, a creaking dock) is started whenever it comes. Only loops that nobody holds by pointer may
    ///    wait: the caller gets no Sound to stop. See SoundManager::deferSound.
    ///  - The same sound of the same thing waits once, with the volume and pitch asked for last. Sounds at a place
    ///    are of no thing: two bursts of one spell are two sounds.
    ///  - It goes with its thing, its cell, its stopSound3D and a loaded game.
    /// Ptr: MWWorld::ConstPtr (mRef, null for a sound of no thing; mCell). No engine type is named here:
    /// server/test/soundwait.test.ts compiles this file by itself.
    template <class Ptr, class Id, class How>
    class PendingSounds
    {
    public:
        using Ref = decltype(Ptr::mRef);
        using Cell = decltype(Ptr::mCell);

        static constexpr float sLate = 1.f;
        static constexpr float sGiveUp = 60.f; // a loop on a page that never answers

        void add(const Ptr& ptr, const Id& id, How how, bool loop, bool atPlace)
        {
            for (Entry& e : mSounds)
            {
                if (atPlace || e.mAtPlace || e.mPtr.mRef != ptr.mRef || !(e.mId == id))
                    continue;
                e.mHow = std::move(how);
                e.mPtr = ptr;
                e.mLoop = loop;
                if (!loop)
                    e.mAge = 0.f; // the last blow counts, not the first
                return;
            }
            mSounds.push_back(Entry{ ptr, id, std::move(how), loop, atPlace });
        }

        bool contains(Ref ref, const Id& id) const
        {
            return std::any_of(
                mSounds.begin(), mSounds.end(), [&](const Entry& e) { return e.mPtr.mRef == ref && e.mId == id; });
        }

        /// It is played now, so the one that waits is not wanted any more (not the bursts at a place).
        void overtaken(Ref ref, const Id& id)
        {
            std::erase_if(
                mSounds, [&](const Entry& e) { return !e.mAtPlace && e.mPtr.mRef == ref && e.mId == id; });
        }

        void erase(Ref ref, const Id& id)
        {
            std::erase_if(mSounds, [&](const Entry& e) { return e.mPtr.mRef == ref && e.mId == id; });
        }

        void erase(Ref ref)
        {
            std::erase_if(mSounds, [&](const Entry& e) { return e.mPtr.mRef == ref; });
        }

        /// The sounds of a cell being unloaded; `player` keeps theirs.
        void eraseCell(Cell cell, Ref player)
        {
            std::erase_if(mSounds, [&](const Entry& e) {
                return e.mPtr.mRef != nullptr && e.mPtr.mRef != player && e.mPtr.mCell == cell;
            });
        }

        void move(Ref old, const Ptr& updated)
        {
            for (Entry& e : mSounds)
                if (e.mPtr.mRef == old)
                    e.mPtr = updated;
        }

        void clear() { mSounds.clear(); }

        /// has(id): 1 it can be read now, 0 it is coming, 2 it cannot be had. play(ptr, id, how).
        template <class Has, class Play>
        void update(float duration, Has&& has, Play&& play)
        {
            if (mSounds.empty())
                return;
            std::vector<Entry> ready; // play() comes back here (stopSound), so not while walking the list
            for (auto it = mSounds.begin(); it != mSounds.end();)
            {
                it->mAge += duration;
                const int here = it->mAge > (it->mLoop ? sGiveUp : sLate) ? 2 : has(it->mId);
                if (here == 0)
                {
                    ++it;
                    continue;
                }
                if (here == 1)
                    ready.push_back(std::move(*it));
                it = mSounds.erase(it);
            }
            for (const Entry& e : ready)
                play(e.mPtr, e.mId, e.mHow);
        }

    private:
        struct Entry
        {
            Ptr mPtr;
            Id mId;
            How mHow;
            bool mLoop = false;
            bool mAtPlace = false;
            float mAge = 0.f;
        };

        std::vector<Entry> mSounds;
    };
}

#endif
