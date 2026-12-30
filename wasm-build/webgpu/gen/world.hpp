// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part world: the retained scene (OT3-2592). Pure: no OSG, no webgpu.h; the hooks in the
// engine come later. Host test: test/gen_world_test.cpp.
//
// The promise: in every frame each group is drawn by exactly one path. The old path leaves a node out if it carries the
// claimed mask bit; the new path draws a group if takes() says so. takes() is true only if the bit was on when this
// frame's cull began and the group is in this frame's set.
//
// One frame, all on the main thread:
//   update   offer(), drop(), move(), change() as the game acts; answers() with last frame's answers
//   between  beginFrame(): the ONLY place where anything takes effect. The caller then, in this order, writes `masks`,
//            hands on `changes`, and lets go of `released`. After it: lights()
//   cull     setChunks() when the main camera's paging view is known; from then on takes()
//
// Rules for the caller:
//   - a key is the node's address. Hold a reference to the node from offer() or setChunks() until its key is in
//     `released`: then no address comes back as another node while it is known here;
//   - `changes` never has one slot twice, so the order of its lists does not matter, except that everythingLeft comes first;
//   - setChunks() must run before the first takes() of a cull. A chunk that it did not name in THIS cull is not drawn: so
//     when the paging view is not walked at all (indoors, a loading screen, `tw`), no chunk stays in the picture. It is
//     kept for the way back, though (kAwaySeconds).
#pragma once

#include "gen_types.hpp"
#include "world_claim.hpp"
#include "world_lights.hpp"

#include <array>
#include <unordered_map>
#include <utility>
#include <vector>

namespace omw::gen
{
    // What the check compares, besides mask and place. Any number that changes when the thing does.
    struct Witness
    {
        std::uint64_t parent = 0;
        std::uint64_t state = 0; // over the state sets and children down to the shapes
    };

    // One node as the reader found it.
    struct Source
    {
        std::uint64_t key = 0;
        Group group;
        // Of the node that carries today's light list, in the group's space: the whole chunk, leaves and all, where
        // Group::sphere is only what is claimed. Lights chosen with the smaller one would differ from today's.
        Sphere lightSphere;
        std::uint32_t traits = Trait_NotRead;
        Witness witness;
        std::uint64_t bytes = 0; // its shapes in memory, for kAwayBytes. 0: not counted
    };

    // The node as it is now, for the check.
    struct Seen
    {
        bool there = false; // still in the scene (a live object), still the same chunk
        bool claimed = false; // carries the bit
        double origin[3] = {};
        float rotationScale[9] = {};
        Witness witness;
    };

    struct MaskWrite
    {
        std::uint64_t key = 0;
        bool claimed = false;
    };
    struct GaveBack // for the log
    {
        std::uint64_t key = 0;
        Why why = Why::None;
    };
    struct WorldFrame
    {
        WorldChanges changes;
        std::vector<MaskWrite> masks;
        std::vector<std::uint64_t> released;
        std::vector<GaveBack> gaveBack; // found by the check only: each is a hook that is missing
        // Every material that came with a Source comes back here, once for each part, when the group is not taken or has
        // ended: for MaterialTable::release().
        std::vector<MaterialHandle> unused;
    };
    struct GroupLightsWrite
    {
        std::uint32_t slot = kNone;
        GpuGroupLights list{};
    };

    class World
    {
    public:
        static constexpr std::size_t kChecksPerFrame = 64;
        // A chunk out of the set is not drawn at once, but let go only after this many frames in which the paging view was
        // walked: a step back over a border must not send it all again.
        static constexpr std::uint64_t kKeepFrames = 30;
        // While the view is not walked at all (indoors, a loading screen) the chunks stay for whoever steps back onto the street:
        // so long, and so many bytes of shapes; over that they go in about the order they were read, not by distance. Their nodes are
        // held. (The engine holds its last view of the land too: it clears views only while land is walked.) Not a chunk that stays
        // with the old path: nothing of it would be saved. Textures are not in the number. Both are guesses until the first evening.
        static constexpr double kAwaySeconds = 300;
        static constexpr std::uint64_t kAwayBytes = 64ull << 20;

        // ---- update --------------------------------------------------------------------------------------------------
        // A live object came in, or changed so that it must be read again. What was known under the key is replaced.
        void offer(Source source) { enter(std::move(source), false); }

        // Removed, picked up, deleted, disabled for this character, its cell unloaded, swallowed by a chunk.
        void drop(std::uint64_t key)
        {
            const auto it = mRecords.find(key);
            if (it == mRecords.end())
                return;
            end(it->second, Why::None);
            it->second.leaving = true;
            touch(key);
        }

        // Its new place, whole. Unknown keys and groups of the old path are fine.
        void move(std::uint64_t key, const double (&origin)[3], const float (&rotationScale)[9])
        {
            Slot* s = slotOf(key);
            if (!s)
                return;
            if (mRecords.at(key).chunk)
                return change(key, Why::ChunkMoved);
            for (double v : origin)
                if (!std::isfinite(v))
                    return change(key, Why::BadPlace);
            for (float v : rotationScale)
                if (!std::isfinite(v))
                    return change(key, Why::BadPlace);
            std::copy(std::begin(origin), std::end(origin), std::begin(s->group.origin));
            std::copy(std::begin(rotationScale), std::end(rotationScale), std::begin(s->group.rotationScale));
            s->moved = true;
            touch(key);
        }

        // Something the new path does not draw happened to it: back to the old path, until it is offered again.
        void change(std::uint64_t key, Why why = Why::Changed)
        {
            const auto it = mRecords.find(key);
            if (it == mRecords.end())
                return;
            end(it->second, why);
            touch(key);
        }

        // One per group; one for a group that has left since is ignored.
        void answers(const std::vector<Answer>& list)
        {
            for (const Answer& a : list)
            {
                if (a.group.slot >= mSlots.size())
                    continue;
                Slot& s = mSlots[a.group.slot];
                if (s.serial != a.group.serial || !s.sent || !inUse(s))
                    continue;
                if (a.state == Readiness::Never)
                    change(s.key, Why::Refused);
                else if (a.state == Readiness::Ready && s.state == State::Waiting)
                {
                    s.state = State::Ready;
                    touch(s.key);
                }
                else if (a.state == Readiness::Waiting && s.state != State::Waiting)
                {
                    s.state = State::Waiting; // something it needs was lost: the old path takes over
                    touch(s.key);
                }
            }
        }

        // A new game or a loaded save: everything goes.
        void clear()
        {
            for (auto& [key, r] : mRecords)
            {
                end(r, Why::None);
                r.leaving = true;
                touch(key);
            }
            mEverythingLeft = true;
        }

        // Everything on the GPU is gone. The old path draws until each group is there again.
        void deviceLost()
        {
            for (std::uint32_t i = 0; i < mSlots.size(); ++i)
            {
                Slot& s = mSlots[i];
                if (!inUse(s))
                    continue;
                ++s.serial; // an answer from before the loss is not for this one
                s.state = State::Waiting;
                s.sent = s.moved = false;
                mLights.forget(i);
                touch(s.key);
            }
            mEverythingLeft = true;
        }

        // ---- between update and cull ---------------------------------------------------------------------------------
        // `look(key) -> Seen` reads the node. Asked for groups about to be claimed and for up to `checks` claimed ones.
        // `seconds`: a clock that only has to go on, for kAwaySeconds.
        template <class Look>
        WorldFrame beginFrame(Look&& look, std::size_t checks = kChecksPerFrame, double seconds = 0)
        {
            WorldFrame f;
            f.changes.everythingLeft = std::exchange(mEverythingLeft, false);

            if (std::exchange(mWalked, false))
            {
                mAwayFrames = 0;
                mWalkedAt = seconds;
            }
            else
                ++mAwayFrames;
            const bool away = mAwayFrames > kKeepFrames, tooLong = away && seconds - mWalkedAt > kAwaySeconds;
            std::uint64_t bytes = 0;
            for (std::size_t i = 0; i < mChunks.size();)
            {
                const auto it = mRecords.find(mChunks[i]);
                const bool gone = it == mRecords.end() || !it->second.chunk || it->second.leaving;
                if (!gone && !tooLong && mWalks - it->second.confirmed <= kKeepFrames
                    && (!away || (it->second.why == Why::None && bytes + it->second.bytes <= kAwayBytes)))
                {
                    bytes += it->second.bytes;
                    ++i;
                    continue;
                }
                if (!gone)
                    drop(mChunks[i]);
                mChunks[i] = mChunks.back();
                mChunks.pop_back();
            }

            check(look, checks, f);

            // claiming; touch() is not called while this runs
            for (std::uint64_t key : mTouched)
            {
                const auto it = mRecords.find(key);
                if (it == mRecords.end())
                    continue;
                Record& r = it->second;
                r.touched = false;
                if (Slot* s = r.slot == kNone ? nullptr : &mSlots[r.slot])
                {
                    if (s->state == State::Ready)
                    {
                        const Why why = compare(look(key), r, *s);
                        if (why == Why::None)
                            s->state = State::Claimed;
                        else
                        {
                            f.gaveBack.push_back({ key, why });
                            end(r, why);
                            r.leaving |= why == Why::CheckGone;
                            s = nullptr;
                        }
                    }
                    if (s)
                    {
                        const GroupHandle h = handle(r.slot);
                        if (!s->sent)
                            f.changes.entered.push_back({ h, s->group });
                        else if (s->moved)
                        {
                            Move m;
                            m.group = h;
                            std::copy(std::begin(s->group.origin), std::end(s->group.origin), std::begin(m.origin));
                            std::copy(std::begin(s->group.rotationScale), std::end(s->group.rotationScale),
                                std::begin(m.rotationScale));
                            f.changes.moved.push_back(m);
                        }
                        s->sent = true;
                        s->moved = false;
                    }
                }
                const bool claimed = r.slot != kNone && mSlots[r.slot].state == State::Claimed;
                if (claimed != r.bit)
                    f.masks.push_back({ key, claimed });
                r.bit = claimed;
                r.drawn = claimed ? r.slot : kNone;
                if (r.leaving)
                {
                    f.released.push_back(key);
                    mRecords.erase(it);
                }
            }
            mTouched.clear();

            for (std::uint32_t slot : mEnding)
            {
                Slot& s = mSlots[slot];
                if (s.sent && !f.changes.everythingLeft)
                    f.changes.left.push_back(handle(slot));
                const std::uint32_t serial = s.serial;
                giveBack(s.group);
                s = Slot{};
                s.serial = serial;
                mLights.forget(slot);
                mFree.push_back(slot); // for offers from now on, so never twice in one hand-over
            }
            mEnding.clear();
            f.unused.swap(mUnused);

            mTakes.assign(mSlots.size(), 0);
            mClaimed.assign(mSlots.size(), 0);
            mSunTakes.clear();
            mConfirmed.clear(); // slots of an earlier cull: they may have other owners by now
            for (std::size_t i = 0; i < mSlots.size(); ++i)
            {
                mClaimed[i] = mSlots[i].state == State::Claimed;
                mTakes[i] = mClaimed[i] && !mSlots[i].chunk;
            }
            return f;
        }

        // The lists that have to be written, of every group the new path has been told of.
        void lights(const std::vector<LightReach>& reach, std::vector<GroupLightsWrite>& out,
            std::size_t maxLights = kMaxGroupLights)
        {
            out.clear();
            mLights.newFrame(reach, maxLights);
            GroupLightsWrite w;
            for (std::uint32_t i = 0; i < mSlots.size(); ++i)
            {
                const Slot& s = mSlots[i];
                if (!inUse(s) || !s.sent || !(s.group.flags & Group_Lit))
                    continue;
                if (s.chunk && !mWalked)
                {
                    mLights.again(i); // it is on the street and these are the lamps of a room: chosen when it is back in the picture
                    continue;
                }
                if (mLights.choose(i, toWorld(s.group, s.lightSphere), s.group.ignoredLight, w.list))
                {
                    w.slot = i;
                    out.push_back(w);
                }
            }
        }

        // ---- cull ----------------------------------------------------------------------------------------------------
        // The chunks of the main camera's paging view in this frame. `read(key) -> Source` is asked once for each new one;
        // they enter with the next beginFrame().
        template <class Read>
        void setChunks(const std::vector<std::uint64_t>& keys, Read&& read)
        {
            for (std::size_t i : mConfirmed)
                mTakes[i] = 0;
            mConfirmed.clear();
            if (!std::exchange(mWalked, true))
                ++mWalks;
            for (std::uint64_t key : keys)
            {
                auto it = mRecords.find(key);
                if (it == mRecords.end())
                {
                    Source source = read(key);
                    source.key = key;
                    enter(std::move(source), true);
                    mChunks.push_back(key);
                    it = mRecords.find(key);
                }
                it->second.confirmed = mWalks;
                if (it->second.chunk && it->second.drawn != kNone)
                {
                    mTakes[it->second.drawn] = 1;
                    mConfirmed.push_back(it->second.drawn);
                }
            }
        }

        // Does the new path draw it in this frame?
        bool takes(std::uint32_t slot) const { return slot < mTakes.size() && mTakes[slot]; }

        // ---- the sun's maps: every camera's paging view is its own, and may hold other chunks than the main one's
        void sunChunks(const std::vector<std::uint64_t>& keys)
        {
            mSunTakes.assign(mSlots.size(), 0);
            for (const std::uint64_t key : keys)
                if (const auto it = mRecords.find(key); it != mRecords.end() && it->second.chunk && it->second.drawn != kNone)
                    mSunTakes[it->second.drawn] = 1;
        }
        // Would the walk of a sun camera, with the claimed bit off, miss it? Then the new path has to cast its shadow.
        bool sunTakes(std::uint32_t slot) const
        {
            return claimed(slot) && (!mSlots[slot].chunk || (slot < mSunTakes.size() && mSunTakes[slot]));
        }
        // As the frame began: what is dropped after that stays drawn until the next one.
        bool claimed(std::uint32_t slot) const { return slot < mClaimed.size() && mClaimed[slot]; }
        const Group* groupAt(std::uint32_t slot) const
        {
            return slot < mSlots.size() && mSlots[slot].state != State::Free ? &mSlots[slot].group : nullptr;
        }

        bool paged(std::uint32_t slot) const { return slot < mSlots.size() && mSlots[slot].chunk; }

        // ---- for the log and the counters ------------------------------------------------------------------------------
        std::size_t known() const { return mRecords.size(); }
        std::size_t claimedGroups() const { return static_cast<std::size_t>(std::count(mClaimed.begin(), mClaimed.end(), std::uint8_t(1))); }
        std::uint64_t keyOf(std::uint32_t slot) const { return slot < mSlots.size() ? mSlots[slot].key : 0; }
        bool knows(std::uint64_t key) const { return mRecords.count(key) != 0; }
        // kNone: the old path's.
        std::uint32_t slotFor(std::uint64_t key) const
        {
            const auto it = mRecords.find(key);
            return it == mRecords.end() ? kNone : it->second.slot;
        }
        const Group* groupOf(std::uint64_t key) const
        {
            const auto it = mRecords.find(key);
            return it == mRecords.end() || it->second.slot == kNone ? nullptr : &mSlots[it->second.slot].group;
        }
        Why whyOld(std::uint64_t key) const
        {
            const auto it = mRecords.find(key);
            return it == mRecords.end() ? Why::None : it->second.why;
        }
        struct Counts
        {
            std::size_t known = 0, waiting = 0, claimed = 0;
            std::array<std::size_t, static_cast<std::size_t>(Why::Count)> old{};
        };
        Counts counts() const
        {
            Counts c;
            c.known = mRecords.size();
            for (const auto& [key, r] : mRecords)
            {
                if (r.slot == kNone)
                    ++c.old[static_cast<std::size_t>(r.why)];
                else
                    ++(mSlots[r.slot].state == State::Claimed ? c.claimed : c.waiting);
            }
            return c;
        }

    private:
        enum class State : std::uint8_t
        {
            Free,
            Waiting, // the old path draws it
            Ready, // claimed at the next beginFrame()
            Claimed,
            Ending, // freed at the next beginFrame()
        };
        struct Slot
        {
            std::uint32_t serial = 0;
            State state = State::Free;
            bool chunk = false;
            bool sent = false; // the other parts know it
            bool moved = false;
            std::uint64_t key = 0;
            Group group; // kept: after a lost device it is sent again
            Sphere lightSphere;
            Witness witness;
        };
        struct Record
        {
            std::uint32_t slot = kNone; // kNone: the old path's
            std::uint32_t drawn = kNone; // the slot that was claimed when this frame began
            bool bit = false; // on the node
            bool chunk = false;
            bool leaving = false;
            bool touched = false;
            Why why = Why::None;
            std::uint64_t confirmed = 0; // mWalks when the set last had it
            std::uint64_t bytes = 0;
        };

        static bool inUse(const Slot& s) { return s.state != State::Free && s.state != State::Ending; }

        GroupHandle handle(std::uint32_t slot) const
        {
            GroupHandle h;
            h.slot = slot;
            h.serial = mSlots[slot].serial;
            return h;
        }

        Slot* slotOf(std::uint64_t key)
        {
            const auto it = mRecords.find(key);
            return it == mRecords.end() || it->second.slot == kNone ? nullptr : &mSlots[it->second.slot];
        }

        void touch(std::uint64_t key)
        {
            Record& r = mRecords.at(key);
            if (!std::exchange(r.touched, true))
                mTouched.push_back(key);
        }

        void end(Record& r, Why why)
        {
            r.why = why;
            if (r.slot == kNone)
                return;
            mSlots[r.slot].state = State::Ending;
            mEnding.push_back(r.slot);
            r.slot = kNone;
        }

        void giveBack(const Group& g)
        {
            for (const Part& p : g.parts)
                if (p.material.slot != kNone)
                    mUnused.push_back(p.material);
        }

        void enter(Source&& source, bool chunk)
        {
            const std::uint64_t key = source.key;
            Record& r = mRecords[key];
            end(r, judge(source.group, source.traits));
            r.chunk = chunk;
            r.bytes = source.bytes;
            r.leaving = false;
            touch(key);
            if (r.why != Why::None)
                return giveBack(source.group);
            if (mFree.empty())
            {
                mFree.push_back(static_cast<std::uint32_t>(mSlots.size()));
                mSlots.emplace_back();
            }
            r.slot = mFree.back();
            mFree.pop_back();
            Slot& s = mSlots[r.slot];
            ++s.serial;
            s.state = State::Waiting;
            s.chunk = chunk;
            s.key = key;
            s.group = std::move(source.group);
            if (chunk)
                s.group.flags |= Group_Paged;
            s.lightSphere = source.lightSphere;
            s.witness = source.witness;
        }

        static Why compare(const Seen& n, const Record& r, const Slot& s)
        {
            if (!n.there)
                return Why::CheckGone;
            if (n.claimed != r.bit)
                return Why::CheckMask;
            if (n.witness.parent != s.witness.parent)
                return Why::CheckParent;
            if (n.witness.state != s.witness.state)
                return Why::CheckState;
            if (!std::equal(std::begin(n.origin), std::end(n.origin), std::begin(s.group.origin))
                || !std::equal(std::begin(n.rotationScale), std::end(n.rotationScale), std::begin(s.group.rotationScale)))
                return Why::CheckPlace;
            return Why::None;
        }

        template <class Look>
        void check(Look&& look, std::size_t checks, WorldFrame& f)
        {
            for (std::size_t seen = 0; seen < mSlots.size() && checks > 0; ++seen)
            {
                mCursor = mCursor + 1 < mSlots.size() ? mCursor + 1 : 0;
                Slot& s = mSlots[mCursor];
                if (s.state != State::Claimed)
                    continue;
                --checks;
                Record& r = mRecords.at(s.key);
                const Seen now = look(s.key);
                const Why why = compare(now, r, s);
                if (why == Why::None)
                    continue;
                f.gaveBack.push_back({ s.key, why });
                r.bit = now.claimed; // what is really there, so that the right thing is written
                r.leaving |= why == Why::CheckGone;
                end(r, why);
                touch(s.key);
            }
        }

        std::unordered_map<std::uint64_t, Record> mRecords;
        std::vector<Slot> mSlots;
        std::vector<std::uint32_t> mFree, mEnding;
        std::vector<std::uint64_t> mTouched, mChunks;
        std::vector<MaterialHandle> mUnused;
        std::vector<std::uint8_t> mTakes; // by slot, this frame
        std::vector<std::uint8_t> mClaimed; // the same, whether or not the main view walks its chunk
        std::vector<std::uint8_t> mSunTakes; // chunks that the sun camera now at work walks
        std::vector<std::size_t> mConfirmed;
        std::size_t mCursor = 0;
        std::uint64_t mWalks = 0; // frames in which the paging view was walked
        std::uint64_t mAwayFrames = 0; // since the last of them
        double mWalkedAt = 0;
        bool mWalked = false; // in this frame
        bool mEverythingLeft = false;
        LightChooser mLights;
    };
}
