// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part thread: which groups are recorded, when, and when a recording is void.
//
// A group is recorded once and then run every frame until something it names goes: the browser refuses a whole frame, picture and
// all, whose commands name a destroyed buffer or texture. So:
//   - what is reported as gone is only noted. The frame that is being drawn may still run the recording (what went is destroyed
//     after the submit); the next step() drops it, before the cull chooses the groups of the next frame;
//   - a new recording is used only after the browser has said that it has no error. A faulty one makes its group Never: the old
//     path keeps it, and no frame is lost;
//   - a group is recorded only while part material calls it Ready. One that waits is told of nothing it loses meanwhile, so a
//     recording made then could name something that is gone by the time it is Ready;
//   - recording is spread over frames: step() stops at a limit in ms, but records at least one group. Until its turn a group
//     answers Waiting and is drawn by the old path.
//
// Pure: no OSG, no webgpu.h, no clock of its own. Host test: wasm-build/webgpu/test/gen_record_plan_test.cpp.
#pragma once

#include "gen_types.hpp"

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <unordered_map>
#include <utility>
#include <vector>

namespace omw::gen
{
    // Who really records (gen_record.cpp; the test has its own).
    class Recorder
    {
    public:
        virtual ~Recorder() = default;
        // Records the group and gives the recording a number that never comes again. 0: something is not on the card yet; `from` is
        // then the part to ask about first the next time, so that a group that waits costs one question a frame.
        virtual std::uint32_t record(const GroupHandle&, const std::vector<Part>&, std::size_t& from) = 0;
        virtual void drop(std::uint32_t number) = 0;
        // What the browser said since the last call: number, and whether it is without error.
        virtual void takeChecked(std::vector<std::pair<std::uint32_t, bool>>& out) = 0;
        virtual double nowMs() = 0;
    };

    class RecordPlan
    {
    public:
        struct Counts
        {
            std::uint32_t groups = 0, recorded = 0, waiting = 0, never = 0; // recorded: good and running
            std::uint32_t thisStep = 0; // recorded in the last step()
            double stepMs = 0;
        };

        void apply(const WorldChanges& changes, Recorder& recorder)
        {
            if (changes.everythingLeft)
            {
                for (Item& i : mItems)
                    drop(i, recorder);
                mItems.clear();
            }
            for (const GroupHandle& h : changes.left)
                if (Item* i = find(h))
                {
                    drop(*i, recorder);
                    *i = Item();
                }
            for (const WorldChanges::Enter& in : changes.entered)
                enter(in.handle, in.group, recorder);
        }

        // ---- something went: taken note of, acted on in the next step() ------------------------------------------------------
        // Every answer of part material's, in its order. It takes a group back (Waiting) when a texture, a shape or an arena of it
        // went: then the recording is void, and there is no new one before it is Ready.
        void material(const Answer& a) { mMaterial.push_back(a); }
        void voidedAll() { mAll = true; } // the pass, bind group 0 or 2, the argument buffer
        // Is the paging view walked? While it is not, its groups (Group_Paged) keep the recordings they have and get no new ones: a room's
        // groups do not wait behind a street that nobody sees.
        void paged(bool walked) { mPaged = walked; }

        // After voidedAll(): everybody who was Ready then is again, or cannot be for now (part material took it back). Until a step()
        // has run: false.
        bool caughtUp() const { return !mAll && mOwed == 0; }

        // Between two frames. `out`: every group whose state is another than was last told, by slot.
        void step(Recorder& recorder, double limitMs, std::vector<Answer>& out)
        {
            const double start = recorder.nowMs();
            out.clear();
            dropVoid(recorder);
            recorder.takeChecked(mChecked);
            for (const auto& [number, good] : mChecked)
            {
                const auto it = mSlotOf.find(number);
                if (it == mSlotOf.end())
                    continue; // it was void before the browser answered
                Item& i = mItems[it->second];
                i.good = good;
                if (!good)
                {
                    drop(i, recorder);
                    i.never = true;
                }
            }
            mCounts = Counts();
            mOwed = 0;
            const std::size_t n = mItems.size();
            for (std::size_t k = 0; k < n; ++k)
            {
                const std::size_t slot = (mNext + k) % n;
                Item& i = mItems[slot];
                if (!i.in || i.never || i.number || !i.material)
                    continue;
                if (i.paged && !mPaged)
                {
                    i.owed = false;
                    continue;
                }
                if (mCounts.thisStep && recorder.nowMs() - start >= limitMs)
                {
                    mNext = slot; // the next step goes on here: nobody waits for ever behind groups that come back
                    break;
                }
                i.number = recorder.record(i.handle, i.parts, i.from);
                if (!i.number)
                {
                    i.owed = false; // it waits for the card, not for its turn
                    continue;
                }
                i.good = false;
                mSlotOf[i.number] = static_cast<std::uint32_t>(slot);
                ++mCounts.thisStep;
            }
            for (Item& i : mItems)
            {
                if (!i.in)
                    continue;
                const Readiness now = i.never ? Readiness::Never : i.number && i.good ? Readiness::Ready : Readiness::Waiting;
                i.owed = i.owed && now == Readiness::Waiting;
                mOwed += i.owed;
                ++mCounts.groups;
                ++(now == Readiness::Never ? mCounts.never : now == Readiness::Ready ? mCounts.recorded : mCounts.waiting);
                if (now == i.told)
                    continue;
                i.told = now;
                Answer a;
                a.group = i.handle;
                a.state = now;
                out.push_back(a);
            }
            mCounts.stepMs = recorder.nowMs() - start;
        }

        // What to run for a group in view. 0: nothing, it was claimed without having been Ready.
        std::uint32_t recording(std::uint32_t slot) const
        {
            return slot < mItems.size() && mItems[slot].in && mItems[slot].good ? mItems[slot].number : 0;
        }
        const Counts& counts() const { return mCounts; }

    private:
        struct Item
        {
            GroupHandle handle;
            std::vector<Part> parts;
            std::size_t from = 0;
            std::uint32_t number = 0; // 0: not recorded
            bool in = false, good = false, never = false, paged = false;
            bool material = false; // part material calls it Ready
            bool owed = false; // was Ready when everything became void
            Readiness told = Readiness::Waiting; // what a group is until told otherwise
        };

        Item* find(const GroupHandle& h)
        {
            return h.slot < mItems.size() && mItems[h.slot].in && mItems[h.slot].handle == h ? &mItems[h.slot] : nullptr;
        }

        void enter(const GroupHandle& h, const Group& group, Recorder& recorder)
        {
            if (h.slot == kNone)
                return;
            if (h.slot >= mItems.size())
                mItems.resize(h.slot + 1);
            Item& i = mItems[h.slot];
            drop(i, recorder);
            i = Item();
            i.handle = h;
            i.parts = group.parts;
            i.in = true;
            i.never = group.parts.empty();
            i.paged = (group.flags & Group_Paged) != 0;
        }

        void drop(Item& i, Recorder& recorder)
        {
            if (i.number)
            {
                recorder.drop(i.number);
                mSlotOf.erase(i.number);
            }
            i.number = 0;
            i.good = false;
        }

        void dropVoid(Recorder& recorder)
        {
            if (mAll)
                for (Item& i : mItems)
                {
                    i.owed = i.owed || i.good;
                    drop(i, recorder);
                }
            for (const Answer& a : mMaterial)
                if (Item* i = find(a.group))
                {
                    i->material = a.state == Readiness::Ready;
                    if (i->material)
                        continue;
                    drop(*i, recorder);
                    i->owed = false; // it waits for the card, not for its turn
                }
            mMaterial.clear();
            mAll = false;
        }

        std::vector<Item> mItems; // by slot
        std::unordered_map<std::uint32_t, std::uint32_t> mSlotOf; // recording -> slot
        std::vector<Answer> mMaterial;
        std::vector<std::pair<std::uint32_t, bool>> mChecked;
        bool mAll = false, mPaged = true;
        std::size_t mNext = 0;
        std::uint32_t mOwed = 0;
        Counts mCounts;
    };

    // The order in which the parts of a group are recorded: those of one pipeline together, pipelines by first appearance, parts
    // by number. Always the same for the same group, or surfaces that lie on each other would change places.
    inline void drawOrder(const std::vector<std::uint64_t>& pipelines, std::vector<std::uint32_t>& out)
    {
        out.clear();
        for (std::uint32_t a = 0; a < pipelines.size(); ++a)
        {
            if (std::find(pipelines.begin(), pipelines.begin() + a, pipelines[a]) != pipelines.begin() + a)
                continue;
            for (std::uint32_t b = a; b < pipelines.size(); ++b)
                if (pipelines[b] == pipelines[a])
                    out.push_back(b);
        }
    }
}
