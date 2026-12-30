// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1029 (round 11): a draw kept from an earlier frame. Header-only and free of OSG (host-tested in
// test/wg_keep_test.cpp with stand-ins shaped as OSG's StateSet containers); the bridge
// (osg/osg_wgpu_bridge.cpp, WgRenderLeaf) instantiates it on osg::StateSet.
//
// Round 10 measured the browser: WebGPU's draw is ~8.3 us a leaf, ~4.9 of which is work that gives the
// same answer every frame for a leaf whose state did not change (OSG's StateSet apply, the gathering,
// the uniform asks, the bind group finds). A kept draw re-emits what the leaf's last recorded draw
// resolved (pipeline, bind groups, buffers, index range) with only the per-draw matrices computed, once
// everything the draw read is shown to be the same, without applying or gathering anything:
//   - the leaf's StateGraph chain (Chain): per level, the StateSet's modes, attributes (identity and, for
//     the ones the draw's fixed-function state is read from, their contents), defines, texture modes,
//     the non-texture attributes of each unit, and the names and override flags of its uniforms
//     (SetHash::structure). Equal structure is the same program, the same GL state and the same uniform
//     answering each name at the same level.
//   - each uniform the draw's blocks read (Source): the osg::Uniform at its level and its modified count.
//     A level whose StateSet (or its list of uniform objects) is another one this frame is read again by
//     name: OpenMW's light lists are new StateSets every frame (LightManager's per-frame cache), with
//     the same names; their values are repacked, never assumed.
//   - each texture unit the draw reads: the texture at the top of the unit (Chain::textures).
//   - the geometry's arrays and primitive sets (the bridge's stamp), the program's link epoch.
// Anything else refuses (Verdict), and the leaf takes the full path, which records the draw again.
#pragma once

#include "wg_moved.hpp"

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace omw::wg::keep
{
    constexpr std::size_t kMaxDepth = 32; // StateGraph levels a chain may have (deeper: never kept)
    constexpr std::size_t kUnits = 16; // texture units tracked (a draw reading beyond: never kept)

    inline std::uint64_t mix(std::uint64_t h, std::uint64_t v)
    {
        h ^= v + 0x9e3779b97f4a7c15ull + (h << 6) + (h >> 2);
        h *= 0xbf58476d1ce4e5b9ull;
        return h ^ (h >> 31);
    }
    inline std::uint64_t mixPtr(std::uint64_t h, const void* p)
    {
        return mix(h, static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(p)));
    }
    inline std::uint64_t hashString(std::string_view s)
    {
        std::uint64_t h = 1469598103934665603ull;
        for (const char c : s)
            h = (h ^ static_cast<unsigned char>(c)) * 1099511628211ull;
        return h;
    }

    // A StateSet as a kept draw reads it: `structure` everything but the uniform objects and the
    // texture attributes (Chain::textures resolves those), `uniforms` the identity of its uniform objects,
    // `versions` their modified counts (a level whose three are the same holds the same values).
    struct SetHash
    {
        std::uint64_t structure = 0;
        std::uint64_t uniforms = 0;
        std::uint64_t versions = 0;
    };

    // `Set` is shaped as osg::StateSet: getModeList() (mode -> value), getAttributeList() ((type, member)
    // -> (ref_ptr attribute, value)), getTextureModeList() / getTextureAttributeList() (one of those per
    // unit), getUniformList() (name -> (ref_ptr uniform, value)), getDefineList() (name -> (string,
    // value)). `textureType` is StateAttribute::TEXTURE (its entries are left to textureTops).
    // `content(attribute)` hashes what the draw reads of an attribute beyond its identity (0: nothing):
    // the bridge's fixed-function state is read from BlendFunc, Depth, CullFace, ... whose values can be
    // set in place without a new object.
    template <class Set, class Content>
    SetHash hashSet(const Set& s, unsigned textureType, Content&& content)
    {
        SetHash h;
        std::uint64_t st = 0x1029;
        for (const auto& [mode, value] : s.getModeList())
            st = mix(mix(st, static_cast<std::uint64_t>(mode)), static_cast<std::uint64_t>(value));
        st = mix(st, 0xa77ull);
        for (const auto& [key, entry] : s.getAttributeList())
        {
            st = mix(mix(st, static_cast<std::uint64_t>(key.first)), static_cast<std::uint64_t>(key.second));
            st = mixPtr(st, entry.first.get());
            st = mix(st, static_cast<std::uint64_t>(entry.second));
            st = mix(st, content(entry.first.get()));
        }
        st = mix(st, 0x7e7ull);
        std::uint64_t unit = 0;
        for (const auto& modes : s.getTextureModeList())
        {
            for (const auto& [mode, value] : modes)
                st = mix(mix(mix(st, unit), static_cast<std::uint64_t>(mode)), static_cast<std::uint64_t>(value));
            ++unit;
        }
        st = mix(st, 0x7a7ull);
        unit = 0;
        for (const auto& list : s.getTextureAttributeList())
        {
            for (const auto& [key, entry] : list)
            {
                if (static_cast<unsigned>(key.first) == textureType)
                    continue; // resolved per unit (textureTops)
                st = mix(mix(mix(st, unit), static_cast<std::uint64_t>(key.first)), static_cast<std::uint64_t>(key.second));
                st = mixPtr(st, entry.first.get());
                st = mix(st, static_cast<std::uint64_t>(entry.second));
            }
            ++unit;
        }
        st = mix(st, 0xd3full);
        for (const auto& [name, entry] : s.getDefineList())
        {
            st = mix(st, hashString(name));
            st = mix(st, hashString(entry.first));
            st = mix(st, static_cast<std::uint64_t>(entry.second));
        }
        st = mix(st, 0x0f0ull);
        std::uint64_t un = 0x0f1ull, ver = 0x0f2ull;
        for (const auto& [name, entry] : s.getUniformList())
        {
            // the uniform's name id (osg::Uniform::getNameID: one per name for the run) names it as the key
            // does, without hashing the string; a list entry without a uniform by its key
            st = mix(mix(st, entry.first.get() ? 0x1d0000000ull + entry.first->getNameID() : hashString(name)),
                static_cast<std::uint64_t>(entry.second));
            un = mixPtr(un, entry.first.get());
            ver = mix(ver, entry.first.get() ? static_cast<std::uint64_t>(entry.first->getModifiedCount()) : 0);
        }
        h.structure = st;
        h.uniforms = un;
        h.versions = ver;
        return h;
    }

    // OT3-2250: whether a StateSet changes nothing for what is drawn under it.
    template <class Set>
    bool holdsNothing(const Set& s)
    {
        const auto empty = [](const auto& units) {
            return std::all_of(units.begin(), units.end(), [](const auto& unit) { return unit.empty(); });
        };
        return s.getModeList().empty() && s.getAttributeList().empty() && s.getUniformList().empty()
            && s.getDefineList().empty() && empty(s.getTextureModeList()) && empty(s.getTextureAttributeList());
    }

    // A leaf's StateGraph chain this frame, root first (the StateSets OSG's stack holds for it, then the
    // leaf graph's own, which OSG applies without pushing: the same override rule either way).
    struct Chain
    {
        std::uint32_t depth = 0;
        bool overflow = false; // deeper than kMaxDepth: never kept
        std::uint64_t structure = 0; // the levels' structures, in order
        std::array<const void*, kMaxDepth> sets{};
        std::array<std::uint64_t, kMaxDepth> uniforms{};
        std::array<std::uint64_t, kMaxDepth> versions{};
        std::array<const void*, kUnits> textures{}; // the texture at the top of each unit (null: none)
        std::array<unsigned, kUnits> textureValues{}; // and its override value (the stack rule)
    };

    // OSG's stack rule (State::pushAttributeList / pushUniformList, and the merge of the applied leaf
    // StateSet): a level's entry replaces the one above unless that one is OVERRIDE and this one is not
    // PROTECTED. `entryOf(level)` gives the level's (object, value) for the key, or (null, 0).
    template <class EntryOf>
    const void* resolveTop(std::size_t depth, unsigned overrideBit, unsigned protectedBit, EntryOf&& entryOf,
        int* levelOut = nullptr)
    {
        const void* top = nullptr;
        unsigned topValue = 0;
        int level = -1;
        for (std::size_t l = 0; l < depth; ++l)
        {
            const auto [object, value] = entryOf(l);
            if (!object)
                continue;
            if (top && (topValue & overrideBit) && !(static_cast<unsigned>(value) & protectedBit))
                continue;
            top = object;
            topValue = static_cast<unsigned>(value);
            level = static_cast<int>(l);
        }
        if (levelOut)
            *levelOut = level;
        return top;
    }

    // `parent`'s chain one level deeper, with `set` (null: a level with nothing in it) and its hash: what
    // each level of a StateGraph chain is made of once per frame, from the level above's (the bridge keeps
    // one per StateGraph node). `parent` null: the root level.
    template <class Set>
    void extendChain(const Chain* parent, const Set* set, const SetHash& h, unsigned textureType, unsigned overrideBit,
        unsigned protectedBit, Chain& out)
    {
        if (parent && (parent->overflow || parent->depth >= kMaxDepth))
        {
            out.overflow = true;
            return;
        }
        const std::uint32_t l = parent ? parent->depth : 0;
        if (parent)
        {
            // only the levels in use and the tops (the arrays past `depth` are never read)
            std::copy(parent->sets.begin(), parent->sets.begin() + l, out.sets.begin());
            std::copy(parent->uniforms.begin(), parent->uniforms.begin() + l, out.uniforms.begin());
            std::copy(parent->versions.begin(), parent->versions.begin() + l, out.versions.begin());
            out.textures = parent->textures;
            out.textureValues = parent->textureValues;
            out.structure = parent->structure;
        }
        else
        {
            out.textures.fill(nullptr);
            out.textureValues.fill(0u);
            out.structure = 0xc4a1ull;
        }
        out.overflow = false;
        out.depth = l + 1;
        out.sets[l] = set;
        out.uniforms[l] = set ? h.uniforms : 0;
        out.versions[l] = set ? h.versions : 0;
        out.structure = mix(mix(out.structure, l + 1), set ? h.structure : 0);
        if (!set)
            return;
        const auto& lists = set->getTextureAttributeList();
        for (std::size_t unit = 0; unit < lists.size() && unit < kUnits; ++unit)
            for (const auto& [key, entry] : lists[unit])
            {
                if (static_cast<unsigned>(key.first) != textureType || key.second != 0 || !entry.first.get())
                    continue;
                const unsigned value = static_cast<unsigned>(entry.second);
                if (!(out.textures[unit] && (out.textureValues[unit] & overrideBit) && !(value & protectedBit)))
                {
                    out.textures[unit] = entry.first.get();
                    out.textureValues[unit] = value;
                }
            }
    }

    // The chain of `sets` (root first; null levels count, with nothing in them): their hashes through
    // `hashOf(set)` (the caller's per-frame memo) and each unit's texture.
    template <class Set, class HashOf>
    void buildChain(const Set* const* sets, std::size_t n, unsigned textureType, unsigned overrideBit,
        unsigned protectedBit, HashOf&& hashOf, Chain& out)
    {
        out = Chain();
        if (n > kMaxDepth)
        {
            out.overflow = true;
            return;
        }
        Chain parent;
        static const SetHash kNone;
        for (std::size_t l = 0; l < n; ++l)
        {
            const SetHash& h = sets[l] ? hashOf(*sets[l]) : kNone;
            extendChain(l ? &parent : nullptr, sets[l], h, textureType, overrideBit, protectedBit, out);
            if (l + 1 < n)
                parent = out;
        }
    }

    // A memo of one pass by address, without allocating per entry: open addressing over kSlots (a power of
    // two) slots stamped with the serial they were filled in; a slot of another serial is empty for this one
    // (nothing is erased within a serial, so a probe stops at the first slot that is not this serial's or is
    // the key's). Values live in a pool indexed per serial. find() returns null when the table is a quarter
    // full this serial (the caller then computes without a memo).
    template <class V, std::size_t kSlots>
    class SerialMemo
    {
    public:
        static_assert((kSlots & (kSlots - 1)) == 0, "a power of two");
        V* find(const void* key, std::uint64_t serial, bool& fresh)
        {
            if (serial != mSerial)
            {
                mSerial = serial;
                mUsed = 0;
            }
            std::size_t i = static_cast<std::size_t>(
                                (static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(key)) >> 3) * 0x9e3779b97f4a7c15ull >> 40)
                & (kSlots - 1);
            for (std::size_t n = 0; n < kSlots; ++n, i = (i + 1) & (kSlots - 1))
            {
                Slot& s = mSlots[i];
                if (s.serial == serial)
                {
                    if (s.key != key)
                        continue;
                    fresh = false;
                    return &mPool[s.index];
                }
                if (mUsed >= kSlots / 4)
                    return nullptr;
                s.key = key;
                s.serial = serial;
                s.index = static_cast<std::uint32_t>(mUsed++);
                fresh = true;
                return &mPool[s.index];
            }
            return nullptr;
        }

    private:
        struct Slot
        {
            const void* key = nullptr;
            std::uint64_t serial = ~0ull;
            std::uint32_t index = 0;
        };
        std::vector<Slot> mSlots = std::vector<Slot>(kSlots);
        std::vector<V> mPool = std::vector<V>(kSlots / 4); // never resized: a value's address holds for its serial
        std::size_t mUsed = 0;
        std::uint64_t mSerial = ~0ull;
    };

    // The uniform answering `name` for a chain (OSG's merge), and its level (-1: none).
    template <class Set>
    const void* uniformTop(const Set* const* sets, std::size_t n, const std::string& name, unsigned overrideBit,
        unsigned protectedBit, int& level)
    {
        return resolveTop(n, overrideBit, protectedBit, [&](std::size_t l) -> std::pair<const void*, unsigned> {
            if (!sets[l])
                return { nullptr, 0u };
            const auto& list = sets[l]->getUniformList();
            const auto it = list.find(name);
            if (it == list.end() || !it->second.first.get())
                return { nullptr, 0u };
            return { it->second.first.get(), static_cast<unsigned>(it->second.second) };
        }, &level);
    }

    // One uniform a kept draw read: by name at its level, the object and its modified count when last
    // drawn; `scene` its index in the scene's record (OmwWgpu::KeptDraw::sources). `entry`/`location`:
    // the program's last-applied list node for it (the bridge's), so a kept draw leaves the program's
    // applied values as the full path would (replayApplies). `projection`: answered remapped (OpenMW's
    // projectionMatrix): a change of a record's own refuses (the full path remaps it); a shared block's
    // (Shared) is listed as moved like any other, and the caller remaps it once for every sharer.
    struct Source
    {
        std::string name;
        std::uint8_t level = 0;
        const void* uniform = nullptr;
        std::uint32_t version = 0;
        std::uint32_t scene = 0;
        bool projection = false;
        void* entry = nullptr;
        int location = -1;
        // OT3-1029 (round 13): a source of a block the record shares (Shared): checked there, once for every
        // record that shares it, not in the record's level loop. `sharedAt` its index in that Shared's sources.
        std::int32_t sharedAt = -1;
        std::uint8_t sharedRef = 0; // which of Record::shared
    };

    // OT3-1029 (round 13): one block's sources, read the same by every kept draw that shares the block (the
    // frame uniforms: the same StateSets at the same chain levels answer every name of it). The record of
    // each such draw names it (Record::shared) instead of carrying the sources itself, so a frame that moves
    // them (the sun, the view matrix, the simulation time) finds them moved once, not once a draw: sync()
    // brings it to a chain's levels, and a chain that is already in sync costs a compare per level.
    // `owner`: the caller's (the bridge's entry holding it and the scene's half).
    struct Shared
    {
        bool valid = false;
        std::uint64_t levels = 0; // bit l: a source resolves at level l
        std::array<const void*, kMaxDepth> sets{};
        std::array<std::uint64_t, kMaxDepth> uniforms{};
        std::array<std::uint64_t, kMaxDepth> versions{};
        std::vector<Source> sources; // by level (sortSources); `scene` the caller's index
        std::array<std::uint16_t, kMaxDepth + 1> levelStart{};
        std::uint64_t gen = 0; // moves whenever a source's uniform or modified count does
        std::uint64_t seen = ~0ull; // the caller's pass (Ops::pass) a record last read it in
        void* owner = nullptr;
        std::vector<std::uint32_t> changed; // the last sync's moved sources (their new uniform and version taken)
        struct Found
        {
            const void* uniform = nullptr;
            std::uint32_t version = 0;
        };
        std::vector<Found> found; // sync()'s scratch

        bool sortSources()
        {
            std::stable_sort(sources.begin(), sources.end(),
                [](const Source& a, const Source& b) { return a.level < b.level; });
            if (sources.size() > 0xffff)
                return false;
            levels = 0;
            for (const Source& src : sources)
                levels |= 1ull << src.level;
            std::size_t i = 0;
            for (std::size_t l = 0; l <= kMaxDepth; ++l)
            {
                while (i < sources.size() && sources[i].level < l)
                    ++i;
                levelStart[l] = static_cast<std::uint16_t>(i);
            }
            return true;
        }
        // Takes the chain's levels (those of `levels`) as synced.
        void setLevels(const Chain& c)
        {
            for (std::uint64_t m = levels; m; m &= m - 1)
            {
                const unsigned l = static_cast<unsigned>(__builtin_ctzll(m));
                sets[l] = c.sets[l];
                uniforms[l] = c.uniforms[l];
                versions[l] = c.versions[l];
            }
        }
        // Whether its levels are the chain's (nothing to read).
        bool inSync(const Chain& c) const
        {
            for (std::uint64_t m = levels; m; m &= m - 1)
            {
                const unsigned l = static_cast<unsigned>(__builtin_ctzll(m));
                if (l >= c.depth || c.sets[l] != sets[l] || c.uniforms[l] != uniforms[l] || c.versions[l] != versions[l])
                    return false;
            }
            return true;
        }
    };

    // Brings `s` to chain `c`'s levels: as check() does a record's, each level whose StateSet or uniform
    // objects are others is read again by name, each level whose modified counts moved is read. `changed`
    // lists the sources that moved (their uniform and version updated: the caller repacks them), `refound`
    // the levels read again by name. False (and `s` no longer valid) when a source is gone or the chain is
    // shallower: every record sharing it then refuses. OT3-3491: a remapped one (Source::projection) is
    // listed too, for the caller to answer remapped: refusing threw away every kept draw of the camera at each
    // new far plane or field of view.
    template <class Ops>
    bool sync(Shared& s, const Chain& c, Ops& ops, std::uint64_t& refound)
    {
        s.changed.clear();
        refound = 0;
        if (!s.valid)
            return false;
        s.found.resize(s.sources.size());
        for (std::uint64_t m = s.levels; m; m &= m - 1)
        {
            const unsigned l = static_cast<unsigned>(__builtin_ctzll(m));
            if (l >= c.depth || c.overflow)
            {
                s.valid = false;
                return false;
            }
            const bool refind = c.sets[l] != s.sets[l] || c.uniforms[l] != s.uniforms[l];
            if (!refind && c.versions[l] == s.versions[l])
                continue;
            if (refind)
                refound |= 1ull << l;
            for (std::uint32_t i = s.levelStart[l]; i < s.levelStart[l + 1]; ++i)
            {
                const Source& src = s.sources[i];
                const void* u = refind ? ops.uniformAt(c.sets[l], src.name) : src.uniform;
                if (!u)
                {
                    s.valid = false;
                    return false;
                }
                const std::uint32_t version = ops.versionOf(u);
                if (u != src.uniform || version != src.version)
                {
                    s.changed.push_back(i);
                    s.found[i] = Shared::Found{ u, version };
                }
            }
        }
        for (const std::uint32_t i : s.changed)
        {
            s.sources[i].uniform = s.found[i].uniform;
            s.sources[i].version = s.found[i].version;
        }
        if (!s.changed.empty())
            ++s.gen;
        s.setLevels(c);
        return true;
    }

    struct TextureUse
    {
        std::uint8_t unit = 0;
        const void* texture = nullptr; // the texture attribute at the top of the unit
        const void* expect = nullptr; // what the scene bound for it (the bridge's TextureSource)
    };

    struct Record
    {
        bool valid = false;
        std::uint32_t depth = 0;
        std::uint64_t structure = 0;
        std::array<const void*, kMaxDepth> sets{};
        std::array<std::uint64_t, kMaxDepth> uniforms{};
        std::array<std::uint64_t, kMaxDepth> versions{};
        std::vector<Source> sources; // its own by level, then the shared ones (sortSources)
        std::array<std::uint16_t, kMaxDepth + 1> levelStart{}; // sources[levelStart[l], levelStart[l + 1]) are level l's own
        // OT3-1029 (round 13): the blocks it shares with other records (their sources: Source::sharedAt). The
        // caller holds each for as long as the record names it.
        std::vector<Shared*> shared;
        std::vector<TextureUse> textures;
        std::uint64_t geometry = 0; // the bridge's stamp of the drawable's arrays and primitive sets
        std::uint64_t epoch = 0; // the program link epoch
        const void* program = nullptr; // the GL program (PerContextProgram) the sources were applied to
        // The program this record's applies are still to be replayed into (replayApplies: the bridge does
        // it before that program's next uniform applies, or at the frame's end), null when none.
        const void* pending = nullptr;
        struct Found
        {
            const void* uniform = nullptr;
            std::uint32_t version = 0;
        };
        std::vector<Found> found; // check()'s scratch

        // Takes the chain as recorded.
        void setChain(const Chain& c)
        {
            depth = c.depth;
            structure = c.structure;
            sets = c.sets;
            uniforms = c.uniforms;
            versions = c.versions;
        }
        // Orders the sources by level and indexes them (check() goes through the levels that moved only).
        // (round 13: the shared sources after all the own ones, out of the level ranges)
        bool sortSources()
        {
            std::stable_sort(sources.begin(), sources.end(), [](const Source& a, const Source& b) {
                const bool as = a.sharedAt >= 0, bs = b.sharedAt >= 0;
                return as != bs ? bs : (!as && a.level < b.level);
            });
            if (sources.size() > 0xffff)
                return false;
            std::size_t own = 0;
            while (own < sources.size() && sources[own].sharedAt < 0)
                ++own;
            std::size_t i = 0;
            for (std::size_t l = 0; l <= kMaxDepth; ++l)
            {
                while (i < own && sources[i].level < l)
                    ++i;
                levelStart[l] = static_cast<std::uint16_t>(i);
            }
            return true;
        }
        // The uniform and modified count source `s` was last read with (a shared one's: its Shared's).
        const Source& current(const Source& s) const
        {
            return s.sharedAt >= 0 && s.sharedRef < shared.size() ? shared[s.sharedRef]->sources[static_cast<std::size_t>(s.sharedAt)]
                                                               : s;
        }
    };

    enum class Verdict : std::uint8_t
    {
        Keep,
        None, // no record
        Epoch, // a program was linked since
        Geometry, // the arrays or primitive sets changed (animated, skinned, morphed, rebuilt)
        Chain, // a level's state differs (a mode, an attribute, a define, the uniform names; the depth)
        Texture, // a unit read holds another texture, or its contents changed
        Uniform, // a uniform could not be found again, or a remapped one changed
    };
    inline const char* verdictName(Verdict v)
    {
        switch (v)
        {
            case Verdict::Keep: return "keep";
            case Verdict::None: return "none";
            case Verdict::Epoch: return "epoch";
            case Verdict::Geometry: return "geometry";
            case Verdict::Chain: return "chain";
            case Verdict::Texture: return "texture";
            case Verdict::Uniform: return "uniform";
        }
        return "?";
    }

    // Whether `r` holds for this frame's chain `c`. `ops.uniformAt(set, name)`: the uniform `set` lists
    // under name (null: none); `ops.versionOf(uniform)`: its modified count; `ops.textureCurrent(use)`:
    // the unit's texture contents are as the scene recorded them. On Keep, `changed` lists the sources
    // whose uniform or modified count moved (their uniform and version updated in `r`: the caller hands
    // the new values to the scene), `refound` the levels whose StateSet or uniform objects are others now
    // (bit l: level l; the caller holds the new ones), and `r` takes the chain's levels.
    //
    // Every object `r` names by address must be held alive by the caller for as long as `r` names it (the
    // bridge holds each level's StateSet with its attributes and uniforms, the geometry's arrays): a freed
    // object's address can come back as another one's, with the same modified count (OpenMW's light lists
    // are new StateSets and uniforms every frame), and only a live object's address is its identity.
    template <class Ops>
    Verdict check(Record& r, const Chain& c, std::uint64_t geometry, std::uint64_t epoch, Ops& ops,
        std::vector<std::uint32_t>& changed, std::uint64_t& refound)
    {
        changed.clear();
        refound = 0;
        if (!r.valid)
            return Verdict::None;
        if (r.epoch != epoch)
            return Verdict::Epoch;
        if (r.geometry != geometry)
            return Verdict::Geometry;
        if (c.overflow || c.depth != r.depth || c.structure != r.structure)
            return Verdict::Chain;
        for (const TextureUse& t : r.textures)
            if (t.unit >= kUnits || c.textures[t.unit] != t.texture || !ops.textureCurrent(t))
                return Verdict::Texture;
        // Only the levels that moved: another StateSet or other uniform objects (each source found again by
        // name), or the same ones with another modified count (each source's count read). A level whose
        // three are as recorded holds the same values: its sources are not looked at.
        r.found.resize(r.sources.size());
        std::uint64_t moved = 0; // the levels
        for (std::uint32_t l = 0; l < c.depth; ++l)
        {
            const bool refind = c.sets[l] != r.sets[l] || c.uniforms[l] != r.uniforms[l];
            if (!refind && c.versions[l] == r.versions[l])
                continue;
            moved |= 1ull << l;
            if (refind)
                refound |= 1ull << l;
            for (std::uint32_t i = r.levelStart[l]; i < r.levelStart[l + 1]; ++i)
            {
                const Source& s = r.sources[i];
                const void* u = refind ? ops.uniformAt(c.sets[l], s.name) : s.uniform;
                if (!u)
                    return Verdict::Uniform;
                const std::uint32_t version = ops.versionOf(u);
                if (u != s.uniform || version != s.version)
                {
                    if (s.projection)
                        return Verdict::Uniform;
                    changed.push_back(i);
                    r.found[i] = Record::Found{ u, version };
                }
            }
        }
        // The shared blocks (round 13): each brought to this chain once (a later record sharing it finds it in
        // sync). `ops.syncShared(shared, chain)` runs sync() and hands the moved values on; false refuses.
        // `ops.pass()` stamps it read in this pass (a block another record moves to other StateSets later in the
        // same pass is then one two lists pull apart: the bridge moves that record to a block of its own sets).
        for (Shared* s : r.shared)
        {
            if (!s || !s->valid || (!s->inSync(c) && !ops.syncShared(*s, c)))
                return Verdict::Uniform;
            s->seen = ops.pass();
        }
        // Then changed (a refusal above leaves `r` as it was).
        for (const std::uint32_t i : changed)
        {
            r.sources[i].uniform = r.found[i].uniform;
            r.sources[i].version = r.found[i].version;
        }
        // Finding 1322: only those levels. The three arrays are 768 bytes, written into every record of the frame
        // whether anything had moved or not.
        for (; moved; moved &= moved - 1)
        {
            const unsigned l = static_cast<unsigned>(__builtin_ctzll(moved));
            r.sets[l] = c.sets[l];
            r.uniforms[l] = c.uniforms[l];
            r.versions[l] = c.versions[l];
        }
        return Verdict::Keep;
    }

    // What the full path leaves in the program's last-applied list for the uniforms a kept draw read:
    // PerContextProgram::apply's (the uniform and its modified count at the location), so a later draw of
    // the program that reads a name its own state lacks (GL keeps the program's last value) reads the
    // value the kept draw would have applied. `Entry` is the list's (ref_ptr uniform, unsigned) pair;
    // `issued(source)` is told of each apply (the bridge's LocationGenerations). Returns the applies.
    template <class Entry, class Pointer, class Issued>
    std::size_t replayApplies(const Record& r, Issued&& issued)
    {
        std::size_t n = 0;
        for (const Source& own : r.sources)
        {
            if (!own.entry || own.location < 0)
                continue;
            const Source& s = r.current(own); // (the entry and location are the record's program's)
            Entry& e = *static_cast<Entry*>(own.entry);
            if (static_cast<const void*>(e.first.get()) == s.uniform && e.second == s.version)
                continue;
            e.first = static_cast<Pointer>(s.uniform);
            e.second = s.version;
            issued(own);
            ++n;
        }
        return n;
    }

    // When a leaf records again after its record did not hold: at once the first time (a state that
    // changed once: kept again from the next frame), then after 1, 3, 7, ... 63 frames while it keeps not
    // holding, so a draw that changes every frame (an animated mesh) costs a record at most every 64
    // frames. A kept draw starts it over.
    struct Backoff
    {
        std::uint32_t wait = 0;
        std::uint64_t until = 0;
        bool ready(std::uint64_t frame) const { return frame >= until; }
        void refused(std::uint64_t frame)
        {
            wait = wait ? (wait < 64 ? wait * 2 : 64) : 1;
            until = frame + wait - 1;
        }
        void kept() { wait = 0; }
    };

    // OT3-1875: the records of one drawable: one for each leaf it is drawn as (its instances, in every camera)
    // under each structure. It was eight slots, the least recently used one not taken this frame going to a new
    // leaf. But OpenMW's root StateSet is one of two that alternate every frame, each with its own osg::Fog, so
    // every leaf has two structures and needs two slots: past four leaves a frame each frame's leaves took
    // the slots of the next one's, and all were recorded again every frame and never kept (live: 168 records a
    // frame in a still scene, 105 of 639 leaves kept). Now a slot used in the last kLive frames is never taken:
    // the table grows to the leaves really drawn (kMost at most), and sweep() takes out what no leaf uses any more.
    template <class Slot>
    class SlotTable
    {
    public:
        static constexpr std::size_t kMost = 256;
        static constexpr std::uint64_t kLive = 8; // frames
        // The next slot of (structure, camera) this frame, in the order its leaves come; for a leaf without one a
        // new slot, or one out of use, handed to `reuse` to be emptied. Null: kMost leaves have theirs.
        template <class Reuse>
        Slot* take(std::uint64_t structure, const void* camera, std::uint64_t frame, Reuse&& reuse)
        {
            const std::size_t n = mSlots.size();
            if (mFrame != frame)
            {
                mFrame = frame;
                mNext = 0;
            }
            // from the slot after the last one taken: the leaves come in the same order every frame
            for (std::size_t k = 0, i = mNext; k < n; ++k, ++i)
            {
                if (i >= n)
                    i = 0;
                Key& key = mKeys[i];
                if (key.structure == structure && key.camera == camera && key.seen != frame)
                {
                    key.seen = frame;
                    mNext = i + 1;
                    return mSlots[i].get();
                }
            }
            std::size_t pick = n;
            for (std::size_t i = 0; i < n; ++i)
                if (mKeys[i].seen + kLive < frame && (pick == n || mKeys[i].seen < mKeys[pick].seen))
                    pick = i;
            if (pick == n)
            {
                if (n >= kMost)
                    return nullptr;
                mSlots.push_back(std::make_unique<Slot>());
                mKeys.emplace_back();
            }
            mKeys[pick] = Key{ structure, camera, frame };
            mNext = pick + 1;
            reuse(*mSlots[pick]);
            return mSlots[pick].get();
        }
        // Moves the slots no leaf took in the last `age` frames to `gone`, for the caller to free.
        void sweep(std::uint64_t frame, std::uint64_t age, std::vector<std::unique_ptr<Slot>>& gone)
        {
            std::size_t kept = 0;
            for (std::size_t i = 0; i < mSlots.size(); ++i)
            {
                if (mKeys[i].seen + age < frame)
                {
                    gone.push_back(std::move(mSlots[i]));
                    continue;
                }
                if (kept != i)
                {
                    mSlots[kept] = std::move(mSlots[i]);
                    mKeys[kept] = mKeys[i];
                }
                ++kept;
            }
            if (kept == mSlots.size())
                return;
            mSlots.resize(kept);
            mKeys.resize(kept);
            mNext = 0;
        }
        template <class Each>
        void forEach(Each&& each)
        {
            for (auto& slot : mSlots)
                each(*slot);
        }
        std::size_t size() const { return mSlots.size(); }

    private:
        struct Key
        {
            std::uint64_t structure = 0;
            const void* camera = nullptr;
            std::uint64_t seen = 0; // the frame it was last taken in
        };
        std::vector<Key> mKeys; // apart from the slots: a lookup touches these only
        std::vector<std::unique_ptr<Slot>> mSlots;
        std::uint64_t mFrame = ~0ull;
        std::size_t mNext = 0;
    };

    // The stamp of a drawable's geometry, worked out once a pass (its leaves in the pass share it).
    class PassStamp
    {
    public:
        template <class Stamp>
        std::uint64_t of(std::uint64_t pass, Stamp&& stamp)
        {
            if (mPass != pass)
            {
                mStamp = stamp();
                mPass = pass;
            }
            return mStamp;
        }

    private:
        std::uint64_t mPass = ~0ull, mStamp = 0;
    };

    // Finding 1422: gives `drawable` a recorder's callback of its own before it is drawn: when it has none, or has the
    // one of the mesh it is a copy of. The table and the stamp above are of one drawable, and live in its draw callback;
    // osg::Drawable's copy constructor copies the pointer to that. Object paging merges copies of meshes, so once a mesh
    // had been drawn every piece made from it later shared its records: all but one were refused in every frame, and
    // when the first of them left the view the next could be drawn with another one's record, shape and all.
    // `recorderOf(callback)`: it as the recorder's, or null; `make(original, &drawable)`: a new one that calls `original`.
    template <class Drawable, class RecorderOf, class Make>
    void ownCallback(Drawable& drawable, RecorderOf&& recorderOf, Make&& make)
    {
        const auto* cb = recorderOf(drawable.getDrawCallback());
        if (!cb)
            drawable.setDrawCallback(make(drawable.getDrawCallback(), &drawable));
        else if (cb->owner() != &drawable) // (the address only, never read through: the owner may be long gone)
            drawable.setDrawCallback(make(cb->original(), &drawable));
    }

    // Whether the WebGPU leaf keeps unchanged draws (?wgkeep=0 / globalThis.__omwWgpuKeep = false turn
    // it off for an A/B): url and flag are -1 (unset), 0 or 1; the URL wins; on by default.
    // OT3-2413 (finding 1320): how much of the cull's state graph is another one than the frame before. OSG keys the
    // graph by StateSet address: a node whose path of StateSets the last frame had is found again, any other is
    // allocated and last frame's freed. Two frames in every kEvery are looked at (the paths of the nodes with a leaf
    // drawn): nothing is stored or hashed in the others. A StateSet freed and another made at its address counts as
    // the same one.
    class GraphChurn
    {
    public:
        static constexpr std::uint64_t kEvery = 64;
        void start(std::uint64_t frame)
        {
            const std::uint64_t phase = frame % kEvery;
            if (phase == 2 && mSecond)
            {
                unique(mNow);
                mNodes = mNow.size();
                mMade = 0;
                for (const std::uint64_t p : mNow)
                    mMade += std::binary_search(mBefore.begin(), mBefore.end(), p) ? 0 : 1;
            }
            mSecond = phase == 1 && mCollecting;
            mCollecting = phase == 0 || mSecond;
            if (phase == 0)
                mNow.clear();
            if (mSecond)
            {
                unique(mNow);
                mBefore.swap(mNow);
                mNow.clear();
            }
        }
        bool collecting() const { return mCollecting; }
        template <class Set>
        void add(const Set* const* path, std::size_t depth)
        {
            std::uint64_t h = 0x67a9;
            for (std::size_t i = 0; i < depth; ++i)
                h = mixPtr(h, path[i]);
            mNow.push_back(h);
        }
        // Of the last two frames looked at: the second's nodes, and those the first did not have.
        std::size_t nodes() const { return mNodes; }
        std::size_t made() const { return mMade; }

    private:
        static void unique(std::vector<std::uint64_t>& v)
        {
            std::sort(v.begin(), v.end());
            v.erase(std::unique(v.begin(), v.end()), v.end());
        }
        std::vector<std::uint64_t> mBefore, mNow;
        std::size_t mNodes = 0, mMade = 0;
        bool mCollecting = false, mSecond = false;
    };

    inline bool keepWanted(int url, int flag)
    {
        if (url >= 0)
            return url == 1;
        if (flag >= 0)
            return flag == 1;
        return true;
    }
}
