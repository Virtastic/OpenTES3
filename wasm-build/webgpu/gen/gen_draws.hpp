// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part cull: the arguments of the recorded draws of one view (docs/webgpu-engine/cull.md).
//
// Every part of every group known to the new path has one GpuDrawArgs at a place of its own. A render bundle names the
// place once, when it is recorded; what a frame changes is `instanceCount`, 0 or 1. So:
//   - a place holds for as long as its group is in. Nothing is ever shifted;
//   - what is gone is off before its place can be given to another group;
//   - all arguments lie in one buffer: browsers check indirect arguments once per buffer.
//
// One frame:  apply(changes);  setShape() for shapes that have come onto the GPU or lie elsewhere now;  the view test;
//             show(parts in view);  write data() + first .. count into the buffer.  All before the frame's submit.
// If generation() is another than when the buffer was made: make a new one of capacity() arguments, write all of it, and
// record every bundle again.
//
// Pure: no OSG, no webgpu.h. Host test: wasm-build/webgpu/test/gen_draws_test.cpp.
#pragma once

#include "gen_cull.hpp"
#include "gen_types.hpp"

#include "../wg_arena.hpp"

#include <algorithm>
#include <cstdint>
#include <vector>

namespace omw::gen
{
    class DrawList
    {
    public:
        static constexpr std::uint32_t kFirstCapacity = 8192; // 160 KB. Growing voids every bundle, and Vivec on high has about
                                                          // 2300 parts round the player, while more enter and the old still leave

        // What a frame has to write, in arguments (times sizeof(GpuDrawArgs) for bytes), and what it draws.
        struct Shown
        {
            std::uint32_t first = 0, count = 0; // count 0: nothing changed, nothing to write
            std::uint32_t draws = 0;
            std::uint64_t triangles = 0; // of triangle lists
            std::uint32_t missing = 0; // in view, but without a shape on the GPU: a group was claimed too early
        };

        void apply(const WorldChanges& changes)
        {
            if (changes.everythingLeft)
            {
                // Also a lost device: the buffer may be gone, so it is made again.
                mGroups.clear();
                mPlaces.clear();
                mArgs.clear();
                mSeen.clear();
                mOn.clear();
                clean();
                ++mGeneration;
            }
            for (const GroupHandle& h : changes.left)
                if (Entry* e = find(h))
                    leave(*e);
            mPlaces.release(); // the last frame is submitted, and what this one writes comes after it
            for (const WorldChanges::Enter& in : changes.entered)
                enter(in.handle, static_cast<std::uint32_t>(in.group.parts.size()));
        }

        // Where the part's shape lies in today's arenas. indexCount 0: it is not there (any more).
        bool setShape(const GroupHandle& h, std::uint32_t part, std::uint32_t indexCount, std::uint32_t firstIndex,
            std::int32_t baseVertex)
        {
            Entry* e = find(h);
            if (!e || part >= e->range.size)
                return false;
            const std::uint32_t at = static_cast<std::uint32_t>(e->range.offset) + part;
            GpuDrawArgs& a = mArgs[at];
            if (a.indexCount == indexCount && a.firstIndex == firstIndex && a.baseVertex == baseVertex)
                return true;
            e->missing += (indexCount == 0) - (a.indexCount == 0);
            a.indexCount = indexCount;
            a.firstIndex = firstIndex;
            a.baseVertex = baseVertex;
            if (indexCount == 0)
                a.instanceCount = 0;
            dirty(at);
            return true;
        }

        // Every part has its shape on the GPU: as far as vertices go, the group can be claimed.
        bool complete(const GroupHandle& h) const
        {
            const Entry* e = find(h);
            return e && e->missing == 0;
        }

        // For the recorder: the argument's number in the buffer. kNone: not in.
        std::uint32_t place(const GroupHandle& h, std::uint32_t part) const
        {
            const Entry* e = find(h);
            return e && part < e->range.size ? static_cast<std::uint32_t>(e->range.offset) + part : kNone;
        }

        // Exactly these parts are drawn in this frame.
        Shown show(const std::vector<PartInView>& parts)
        {
            Shown out;
            ++mFrame;
            mWas.swap(mOn);
            mOn.clear();
            for (const PartInView& p : parts)
            {
                if (p.slot >= mGroups.size() || !mGroups[p.slot].in || p.part >= mGroups[p.slot].range.size)
                {
                    ++out.missing;
                    continue;
                }
                const std::uint32_t at = static_cast<std::uint32_t>(mGroups[p.slot].range.offset) + p.part;
                GpuDrawArgs& a = mArgs[at];
                if (a.indexCount == 0)
                {
                    ++out.missing;
                    continue;
                }
                if (mSeen[at] == mFrame)
                    continue; // named twice
                mSeen[at] = mFrame;
                mOn.push_back(at);
                ++out.draws;
                out.triangles += a.indexCount / 3;
                if (a.instanceCount == 0)
                {
                    a.instanceCount = 1;
                    dirty(at);
                }
            }
            for (std::uint32_t at : mWas)
                if (mSeen[at] != mFrame && mArgs[at].instanceCount != 0)
                {
                    mArgs[at].instanceCount = 0;
                    dirty(at);
                }
            if (mLow < mHigh)
            {
                out.first = mLow;
                out.count = mHigh - mLow;
            }
            clean();
            return out;
        }

        const GpuDrawArgs* data() const { return mArgs.data(); }
        std::uint32_t capacity() const { return static_cast<std::uint32_t>(mArgs.size()); }
        std::uint32_t generation() const { return mGeneration; }

    private:
        struct Entry
        {
            std::uint32_t serial = 0;
            bool in = false;
            std::uint32_t missing = 0; // parts without a shape
            wg::arena::Range range; // in arguments
        };

        const Entry* find(const GroupHandle& h) const
        {
            if (h.slot >= mGroups.size() || !mGroups[h.slot].in || mGroups[h.slot].serial != h.serial)
                return nullptr;
            return &mGroups[h.slot];
        }
        Entry* find(const GroupHandle& h) { return const_cast<Entry*>(static_cast<const DrawList*>(this)->find(h)); }

        void enter(const GroupHandle& h, std::uint32_t parts)
        {
            if (h.slot == kNone)
                return;
            if (h.slot >= mGroups.size())
                mGroups.resize(h.slot + 1);
            Entry& e = mGroups[h.slot];
            if (e.in)
                leave(e);
            e.serial = h.serial;
            e.in = true;
            e.missing = parts;
            if (parts == 0)
                return;
            auto range = mPlaces.alloc(parts, 1);
            while (!range)
            {
                const std::uint32_t capacity = std::max(kFirstCapacity, this->capacity() * 2);
                mPlaces.grow(capacity);
                mArgs.resize(capacity, GpuDrawArgs{});
                mSeen.resize(capacity, 0);
                ++mGeneration;
                range = mPlaces.alloc(parts, 1);
            }
            e.range = *range;
        }

        void leave(Entry& e)
        {
            for (std::uint64_t i = 0; i < e.range.size; ++i)
            {
                const std::uint32_t at = static_cast<std::uint32_t>(e.range.offset + i);
                mArgs[at] = GpuDrawArgs{};
                dirty(at);
            }
            mPlaces.free(e.range);
            e = Entry();
        }

        void dirty(std::uint32_t at)
        {
            mLow = std::min(mLow, at);
            mHigh = std::max(mHigh, at + 1);
        }
        void clean()
        {
            mLow = kNone;
            mHigh = 0;
        }

        std::vector<Entry> mGroups; // by slot
        wg::arena::ArenaAllocator mPlaces;
        std::vector<GpuDrawArgs> mArgs; // what the buffer holds after this frame's write
        std::vector<std::uint64_t> mSeen; // the last frame that drew the place
        std::vector<std::uint32_t> mOn, mWas; // places drawn in this frame and in the one before
        std::uint64_t mFrame = 0;
        std::uint32_t mLow = kNone, mHigh = 0; // changed since the last show()
        std::uint32_t mGeneration = 0;
    };
}
