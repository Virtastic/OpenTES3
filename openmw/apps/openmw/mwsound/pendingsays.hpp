#ifndef GAME_SOUND_PENDINGSAYS_H
#define GAME_SOUND_PENDINGSAYS_H

#include <map>
#include <utility>
#include <vector>

namespace MWSound
{
    /// What decides whether a line that waited may still start. Both false for a line nobody speaks and for
    /// the player's own: those always play.
    struct Speaker
    {
        bool mInScene = false;
        bool mAlive = false;
    };

    /// OT3-1124: VOICE LINES WAITING FOR THEIR BYTES. In the browser a voice file is on the network until its
    /// first use, and opening it froze the game until it came (live 2026-12-13..22: 132 voice reads of 0.3 to 3 s
    /// in 16 of 43 sessions). The line waits here instead, and starts on the update after its bytes arrive.
    ///  - It counts as being said (SoundManager::sayActive, and sayDone from the next update on), so no other
    ///    line starts over it and a script waiting on SayDone does not run ahead. The subtitle is not held back.
    ///  - The speaker's line before it goes on until this one starts.
    ///  - It is dropped, never started, when the speaker left the scene meanwhile (disabled, gone from this
    ///    character's phase, moved to a cell that is not loaded), when they have been dead for sDead, and with its
    ///    cell, its stopSay or a loaded game. A line is not cut by its speaker's death, and the dying words the sim
    ///    peer relays reach us just before the death does: so not at once.
    ///  - It is never opened while its bytes are missing. Bytes that are still coming are waited for, however slow
    ///    the line; a fetch that failed (the connection is gone) is a file that cannot be loaded: said, as ever.
    /// Ptr: MWWorld::ConstPtr (mRef, null for a line nobody speaks; mCell). No engine type is named here:
    /// server/test/soundwait.test.ts compiles this file by itself.
    template <class Ptr, class File>
    class PendingSays
    {
    public:
        using Ref = decltype(Ptr::mRef);
        using Cell = decltype(Ptr::mCell);

        static constexpr float sDead = 2.f;
        static constexpr float sGiveUp = 60.f; // the page's fetch ends by 48 s; this is for a page that never answers

        void add(const Ptr& ptr, File file, Speaker speaker)
        {
            mLines.insert_or_assign(ptr.mRef, Line{ ptr, std::move(file), speaker });
        }

        void erase(Ref ref) { mLines.erase(ref); }

        /// The lines of a cell being unloaded; `player` keeps theirs.
        void eraseCell(Cell cell, Ref player)
        {
            std::erase_if(mLines, [&](const auto& line) {
                return line.first != nullptr && line.first != player && line.second.mPtr.mCell == cell;
            });
        }

        void move(Ref old, const Ptr& updated)
        {
            const auto it = mLines.find(old);
            if (it == mLines.end())
                return;
            Line line = std::move(it->second);
            line.mPtr = updated;
            mLines.erase(it);
            mLines.insert_or_assign(updated.mRef, std::move(line));
        }

        void clear() { mLines.clear(); }

        bool contains(Ref ref) const { return mLines.contains(ref); }

        /// Does it keep the speaker from starting another line? Not once they died: their dying words come next.
        bool active(Ref ref, Speaker now) const
        {
            const auto it = mLines.find(ref);
            return it != mLines.end() && (now.mAlive || !it->second.mSpeaker.mAlive);
        }

        /// Not before the next update: `Say` then `if ( SayDone == 1 )` in one script frame has always read 1.
        bool heldUp(Ref ref) const
        {
            const auto it = mLines.find(ref);
            return it != mLines.end() && it->second.mSeen;
        }

        /// has(file): 1 it can be read now, 0 it is coming, 2 it cannot be had. speaker(ptr): the speaker now.
        /// play(ptr, file).
        template <class Has, class SpeakerNow, class Play>
        void update(float duration, Has&& has, SpeakerNow&& speaker, Play&& play)
        {
            std::vector<Line> ready; // play() comes back here (stopSay), so not while walking the map
            for (auto it = mLines.begin(); it != mLines.end();)
            {
                Line& line = it->second;
                line.mSeen = true;
                line.mAge += duration;
                const Speaker now = speaker(line.mPtr);
                if (line.mSpeaker.mAlive && !now.mAlive)
                    line.mDeadFor += duration;
                const bool gone = (line.mSpeaker.mInScene && !now.mInScene) || line.mDeadFor > sDead;
                const int here = gone || line.mAge > sGiveUp ? 2 : has(line.mFile);
                if (here == 0)
                {
                    ++it;
                    continue;
                }
                if (here == 1)
                    ready.push_back(std::move(line));
                it = mLines.erase(it);
            }
            for (const Line& line : ready)
                play(line.mPtr, line.mFile);
        }

    private:
        struct Line
        {
            Ptr mPtr;
            File mFile;
            Speaker mSpeaker; // when the line was said
            float mAge = 0.f;
            float mDeadFor = 0.f;
            bool mSeen = false;
        };

        std::map<Ref, Line> mLines;
    };
}

#endif
