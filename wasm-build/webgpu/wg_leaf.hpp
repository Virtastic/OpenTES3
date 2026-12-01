// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1029: the WebGPU draw traversal's uniform application, without OSG's two std::map searches per
// uniform. Header-only and free of OSG (host-tested in test/wg_leaf_test.cpp against OSG's own code,
// copied there); the bridge (osg/osg_wgpu_bridge.cpp, WgRenderLeaf) instantiates it on osg::State's
// uniform stacks and osg::Program::PerContextProgram's last-applied list.
//
// What OSG does per leaf (deps/src/osg State::apply(const StateSet*) -> applyUniformList, and
// PerContextProgram::apply(const Uniform&)): every uniform of the merged stack (~30-50 at an exterior:
// fog, sun, shadow, clip plane, the light list, the material) is applied to the current program, and
// each apply searches the program's location map (std::map by name id) and then its last-applied list
// (std::map by location, operator[] twice when unchanged): ~100 tree walks a leaf, the largest single
// cost of OSG's draw traversal on WebGPU (osg-bench: PerContextProgram::apply 11-15% of the frame), and
// nothing of it reaches GL there (the hidden context is quiet).
//
// Here the merge walk is OSG's, in OSG's order, and each apply finds the location and the list entry
// through a slot per (program, name id) filled once per program link (the same epoch as the bridge's
// uniform slots: a link rebuilds the location map and clears the list; std::map nodes do not move
// until then). The comparison, the glUniform* call (Uniform::apply, the quiet stub that counts
// gUniformApplies) and the stored (uniform, modified count) are PerContextProgram::apply's, so the
// list OSG and the bridge read afterwards, and every call made, are exactly the same.
#pragma once

#include <algorithm>
#include <cstdint>
#include <unordered_map>
#include <vector>

namespace omw::wg::leaf
{
    // The slot of one (program, uniform name id): its location (-1: not active in the program) and
    // the program's last-applied entry for it (null until first applied through the slot).
    template <class Entry>
    struct AppliedSlot
    {
        int location = -1;
        Entry* entry = nullptr;
    };

    // PerContextProgram::apply(u) through `slot` (`fresh`: the slot was (re)started this epoch).
    // `locationOf()` is the program's getUniformLocation(u's name id), `entryAt(location)` its
    // last-applied list's operator[] (inserting as OSG's does), `issue(location)` the GL call
    // (Uniform::apply). True when the uniform was issued.
    template <class Entry, class Uniform, class LocationOf, class EntryAt, class Issue>
    bool applyThrough(AppliedSlot<Entry>& slot, bool fresh, const Uniform& u, LocationOf&& locationOf, EntryAt&& entryAt,
        Issue&& issue)
    {
        if (fresh)
        {
            slot.location = locationOf();
            slot.entry = nullptr;
        }
        if (slot.location < 0)
            return false;
        if (!slot.entry)
            slot.entry = &entryAt(slot.location);
        Entry& e = *slot.entry;
        const auto modified = u.getModifiedCount();
        // PerContextProgram::apply: a new uniform at the location, or the same one modified since.
        if (e.first.get() == &u && e.second == modified)
            return false;
        issue(slot.location);
        e.first = &u;
        e.second = modified;
        return true;
    }

    // State::applyUniformList(uniformMap, uniformList)'s walk (OSG 3.6): the stacked map and a
    // StateSet's list (both ordered by name); for a name in both, the stacked one when it is OVERRIDE
    // and the incoming one is not PROTECTED, else the incoming one. `apply(uniform)` for each, in order.
    template <class UniformMap, class UniformList, class Apply>
    void mergeUniformList(const UniformMap& uniformMap, const UniformList& uniformList, unsigned overrideBit,
        unsigned protectedBit, Apply&& apply)
    {
        auto ds = uniformList.begin();
        auto it = uniformMap.begin();
        while (it != uniformMap.end() && ds != uniformList.end())
        {
            if (it->first < ds->first)
            {
                const auto& as = it->second;
                if (!as.uniformVec.empty())
                    apply(*as.uniformVec.back().first);
                ++it;
            }
            else if (ds->first < it->first)
            {
                apply(*(ds->second.first.get()));
                ++ds;
            }
            else
            {
                const auto& as = it->second;
                if (!as.uniformVec.empty() && (as.uniformVec.back().second & overrideBit)
                    && !(ds->second.second & protectedBit))
                    apply(*as.uniformVec.back().first);
                else
                    apply(*(ds->second.first.get()));
                ++it;
                ++ds;
            }
        }
        for (; it != uniformMap.end(); ++it)
        {
            const auto& as = it->second;
            if (!as.uniformVec.empty())
                apply(*as.uniformVec.back().first);
        }
        for (; ds != uniformList.end(); ++ds)
            apply(*(ds->second.first.get()));
    }

    // The same choice per name as mergeUniformList without its string comparisons (osg-bench: ~5% of
    // the frame in std::string's operator<=> along the walk): names matched by the uniforms' name ids
    // (osg::Uniform::getNameID, dense; the key of State's map and of a StateSet's list is the
    // uniform's name), stamped per call. Every name is applied once with the uniform OSG picks for it;
    // only the order differs (the stack's names first, then the StateSet's own), which changes
    // nothing applied: each name has its own location (PerContextProgram's map, one entry per active
    // uniform), so the program's last-applied list, the GL calls made and their count are the same.
    class MergeById
    {
    public:
        template <class UniformMap, class UniformList, class Apply>
        void merge(const UniformMap& uniformMap, const UniformList& uniformList, unsigned overrideBit, unsigned protectedBit,
            Apply&& apply)
        {
            using ListEntry = typename UniformList::mapped_type;
            if (++mSerial == 0) // wrapped: no stamp may look current
            {
                std::fill(mStamp.begin(), mStamp.end(), 0u);
                mSerial = 1;
            }
            const std::uint32_t inList = mSerial * 2, done = mSerial * 2 + 1;
            for (const auto& [name, entry] : uniformList)
            {
                (void)name;
                const std::size_t id = entry.first->getNameID();
                if (id >= mStamp.size())
                {
                    mStamp.resize(id + 1, 0u);
                    mEntry.resize(id + 1, nullptr);
                }
                mStamp[id] = inList;
                mEntry[id] = &entry;
            }
            for (const auto& [name, as] : uniformMap)
            {
                (void)name;
                if (as.uniformVec.empty())
                    continue;
                const auto& top = as.uniformVec.back();
                const std::size_t id = top.first->getNameID();
                if (id < mStamp.size() && mStamp[id] == inList)
                {
                    mStamp[id] = done;
                    const ListEntry& ds = *static_cast<const ListEntry*>(mEntry[id]);
                    if ((top.second & overrideBit) && !(ds.second & protectedBit))
                        apply(*top.first);
                    else
                        apply(*ds.first.get());
                }
                else
                    apply(*top.first);
            }
            for (const auto& [name, entry] : uniformList)
            {
                (void)name;
                if (mStamp[entry.first->getNameID()] == inList)
                    apply(*entry.first.get());
            }
        }

    private:
        std::uint32_t mSerial = 0;
        std::vector<std::uint32_t> mStamp; // by name id: 2*serial in this call's list, 2*serial+1 applied
        std::vector<const void*> mEntry; // by name id: this call's list entry
    };

    // State::applyUniformMap(uniformMap)'s walk: the top of every non-empty stack, in order.
    template <class UniformMap, class Apply>
    void mergeUniformMap(const UniformMap& uniformMap, Apply&& apply)
    {
        for (auto it = uniformMap.begin(); it != uniformMap.end(); ++it)
        {
            const auto& as = it->second;
            if (!as.uniformVec.empty())
                apply(*as.uniformVec.back().first);
        }
    }

    // ---- which uniform values the WebGPU leaf changed, per program location --------------------------
    // The bridge keeps a block's previous answers (OT3-1025, StateInputs::uniformsId) only while no
    // non-builtin glUniform* was applied anywhere since (wg_glquiet.hpp gUniformApplies): along a
    // state-sorted bin nearly every leaf applies its material or light list to some program, so that
    // kept ~10% of the answers (osg-bench: 3.6 of ~37 a draw). The WebGPU leaf applies every uniform it
    // issues through applyThrough, so it knows which (program, location) changed: per program, a
    // counter of its issued applies and, per location, the counter at the last one. A batch answered
    // when the program's counter stood at c keeps every answer whose location was not applied since
    // (generation <= c): only those, the volatile ones, are asked again. Applies made anywhere else
    // (OSG's own State::apply: the GUI, the post passes, the composite maps; going quiet or loud) still
    // move gUniformApplies outside the leaf's share, and then nothing is kept, as before.
    class LocationGenerations
    {
    public:
        void issued(int location)
        {
            ++mCounter;
            if (location < 0)
                return;
            if (static_cast<std::size_t>(location) >= mGen.size())
                mGen.resize(static_cast<std::size_t>(location) + 1, 0);
            mGen[static_cast<std::size_t>(location)] = mCounter;
        }
        std::uint64_t counter() const { return mCounter; }
        // Whether `location` was applied after the counter stood at `since`.
        bool changedSince(int location, std::uint64_t since) const
        {
            return location >= 0 && static_cast<std::size_t>(location) < mGen.size()
                && mGen[static_cast<std::size_t>(location)] > since;
        }

    private:
        std::uint64_t mCounter = 0;
        std::vector<std::uint64_t> mGen;
    };

    // One T per owner (a PerContextProgram's address), the previous owner memoized. Entries live
    // for the run (an owner's address coming back as another program keeps counting from where it
    // was: counters only grow, and the batch memo's link epoch makes the first batch of a new
    // program ask everything).
    template <class T>
    class PerOwner
    {
    public:
        T& of(const void* owner)
        {
            if (mLast && mLastKey == owner)
                return *mLast;
            mLast = &mMap[owner];
            mLastKey = owner;
            return *mLast;
        }

    private:
        std::unordered_map<const void*, T> mMap;
        T* mLast = nullptr;
        const void* mLastKey = nullptr;
    };

    // The asks of a kept batch to answer again (beyond its volatile ones): those whose answer came
    // from a program location the leaf applied after the batch (`since`: the program's counter then).
    // `location[i]` is the location ask i was answered from (-1: none, answered every time anyway).
    // `again(i)` answers ask i and returns its new location, or -2 when the batch must not be kept
    // any more (the answer no longer comes from a program value). Returns the asks answered, or -1
    // when one said so.
    template <class Again>
    long refreshChanged(const LocationGenerations& gens, std::uint64_t since, std::int16_t* location, std::size_t n,
        Again&& again)
    {
        long answered = 0;
        for (std::size_t i = 0; i < n; ++i)
        {
            if (!gens.changedSince(location[i], since))
                continue;
            const int loc = again(i);
            ++answered;
            if (loc == -2)
                return -1;
            location[i] = static_cast<std::int16_t>(loc);
        }
        return answered;
    }

    // Whether the WebGPU traversal's own leaf render runs (?wgleaf=0 / globalThis.__omwWgpuLeaf =
    // false turn it off for an A/B): url and flag are -1 (unset), 0 or 1; the URL wins.
    inline bool leafWanted(int url, int flag)
    {
        if (url >= 0)
            return url == 1;
        if (flag >= 0)
            return flag == 1;
        return true;
    }

    // OSG's builtin matrix uniforms (osg_ModelViewMatrix, osg_ProjectionMatrix, the MVP and normal
    // matrices) are skipped by the WebGPU leaf (the bridge computes its own from the State's matrices):
    // once a leaf skipped them they are stale until refreshed, which OSG's own leaf does before it
    // relies on them (WgRenderLeaf: the first slow-path leaf after fast ones).
    class BuiltinStaleness
    {
    public:
        void skipped() { mStale = true; }
        // True once: the caller refreshes the builtin uniforms now.
        bool takeStale()
        {
            const bool s = mStale;
            mStale = false;
            return s;
        }
        bool stale() const { return mStale; }

    private:
        bool mStale = false;
    };
}
