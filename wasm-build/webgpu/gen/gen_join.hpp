// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 1: the one answer that world gets for a group, out of part material's (pipelines, textures)
// and part thread's (its bundle is recorded and the browser took it), and, where the new path casts its shadow too, the depth
// pipelines' (gen_depth_gpu.hpp). Pure. Host test: test/gen_join_test.cpp.
#pragma once

#include "gen_material.hpp" // worse()

#include <vector>

namespace omw::gen
{
    class JoinedAnswers
    {
    public:
        enum Who
        {
            Material,
            Recording,
            Depth, // Ready until told otherwise: nobody tells without ?wgenshadow=1
        };

        void apply(const WorldChanges& c)
        {
            if (c.everythingLeft)
                mGroups.clear();
            for (const GroupHandle& h : c.left)
                if (Item* i = find(h))
                    *i = Item();
            for (const WorldChanges::Enter& e : c.entered)
            {
                if (e.handle.slot >= mGroups.size())
                    mGroups.resize(e.handle.slot + 1);
                mGroups[e.handle.slot] = Item();
                mGroups[e.handle.slot].handle = e.handle;
            }
        }
        void tell(Who who, const std::vector<Answer>& answers)
        {
            for (const Answer& a : answers)
                if (Item* i = find(a.group))
                {
                    i->state[who] = a.state;
                    mTouched.push_back(a.group);
                }
        }
        // For World::answers(): what is another answer now than the one it had. A group that was Ready and lost something in between
        // is told as Waiting, even when it has it again: `who` told Waiting first, and each telling is one frame.
        void take(std::vector<Answer>& out)
        {
            out.clear();
            for (const GroupHandle& h : mTouched)
            {
                Item* i = find(h);
                if (!i)
                    continue;
                const Readiness now = worse(worse(i->state[Material], i->state[Recording]), i->state[Depth]);
                if (now == i->told)
                    continue;
                i->told = now;
                Answer a;
                a.group = h;
                a.state = now;
                out.push_back(a);
            }
            mTouched.clear();
        }

    private:
        struct Item
        {
            GroupHandle handle;
            Readiness state[3] = { Readiness::Waiting, Readiness::Waiting, Readiness::Ready };
            Readiness told = Readiness::Waiting;
        };
        Item* find(const GroupHandle& h)
        {
            return h.slot < mGroups.size() && mGroups[h.slot].handle == h ? &mGroups[h.slot] : nullptr;
        }
        std::vector<Item> mGroups; // by slot
        std::vector<GroupHandle> mTouched;
    };
}
