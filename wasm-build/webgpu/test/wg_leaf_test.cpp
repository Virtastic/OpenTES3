// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1029: wg_leaf.hpp, the WebGPU leaf's uniform application, against OSG's own code (copied here
// from deps/src/osg 3.6.5: State::applyUniformList, State::applyUniformMap, PerContextProgram::apply)
// over random uniform stacks, StateSet lists, programs and links:
//   - mergeUniformList applies the same uniforms in the same order as State::applyUniformList;
//   - MergeById applies, per name, the very uniform OSG applies, each once (the order aside);
//   - applyThrough leaves the program's last-applied list exactly as PerContextProgram::apply does and
//     issues the same GL calls, across program links (the slots' epoch);
//   - LocationGenerations + refreshChanged: a kept batch, refreshed only at the locations applied
//     since, holds exactly what asking every uniform again gives;
//   - OT3-1029 (round 7): refreshApplied (the applies since, through the batch's LocationIndex)
//     answers again exactly the asks refreshChanged answers, each once, and falls back to it when the
//     apply log does not reach back; LocationIndex finds every location it holds;
//   - UA1 step 2: the WebGL2 leaf's walk (MergeById + applyThrough) issues, per location, the GL calls
//     OSG issues (OVERRIDE/PROTECTED, links, a StateSet without uniforms);
//   - the ?wgleaf switch and the builtin staleness flag.
#include "../wg_leaf.hpp"
#include "check.hpp"

#include <algorithm>
#include <map>
#include <memory>
#include <random>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace L = omw::wg::leaf;

namespace
{
    std::mt19937 rng(1029);
    unsigned rnd(unsigned n) { return static_cast<unsigned>(rng() % n); }

    constexpr unsigned kOverride = 0x2, kProtected = 0x4; // osg::StateAttribute's bits

    // osg::Uniform's shape: a name id, a modified count.
    struct Uniform
    {
        unsigned id = 0;
        unsigned modified = 0;
        std::string name;
        unsigned getNameID() const { return id; }
        unsigned getModifiedCount() const { return modified; }
    };
    // osg::ref_ptr<const Uniform>'s shape (get, assignment from a raw pointer).
    struct Ptr
    {
        const Uniform* p = nullptr;
        const Uniform* get() const { return p; }
        const Uniform* operator->() const { return p; }
        Ptr& operator=(const Uniform* q)
        {
            p = q;
            return *this;
        }
    };
    // State::UniformStack and its map; StateSet::UniformList.
    struct UniformStack
    {
        std::vector<std::pair<const Uniform*, unsigned>> uniformVec;
    };
    using UniformMap = std::map<std::string, UniformStack>;
    using UniformList = std::map<std::string, std::pair<Ptr, unsigned>>;
    using Applied = std::map<unsigned, std::pair<Ptr, unsigned>>;

    std::vector<std::unique_ptr<Uniform>> gPool;
    std::vector<std::string> gNames;

    constexpr unsigned kPerName = 4;
    // One of a few uniforms per name (stack levels, the StateSet's own, a light list's), made once.
    const Uniform* uniformNamed(unsigned nameIndex)
    {
        if (gPool.empty())
            for (unsigned n = 0; n < gNames.size(); ++n)
                for (unsigned k = 0; k < kPerName; ++k)
                {
                    auto u = std::make_unique<Uniform>();
                    u->id = n;
                    u->name = gNames[n];
                    u->modified = rnd(3);
                    gPool.push_back(std::move(u));
                }
        return gPool[nameIndex * kPerName + rnd(kPerName)].get();
    }

    void randomInputs(UniformMap& map, UniformList& list)
    {
        map.clear();
        list.clear();
        for (unsigned n = 0; n < gNames.size(); ++n)
        {
            const unsigned r = rnd(10);
            if (r < 5)
            {
                UniformStack& s = map[gNames[n]];
                const unsigned depth = rnd(3); // 0: an empty stack left by a pop
                for (unsigned d = 0; d < depth; ++d)
                    s.uniformVec.push_back({ uniformNamed(n), rnd(4) == 0 ? kOverride : 0u });
            }
            if (r >= 3 && r < 7)
                list[gNames[n]] = { Ptr{ uniformNamed(n) }, rnd(4) == 0 ? kProtected : 0u };
        }
    }

    // ---- OSG 3.6.5, deps/src/osg include/osg/State: applyUniformList, applyUniformMap ----
    template <class Apply>
    void osgApplyUniformList(UniformMap& uniformMap, const UniformList& uniformList, Apply&& apply)
    {
        UniformList::const_iterator ds_aitr = uniformList.begin();
        UniformMap::iterator this_aitr = uniformMap.begin();
        while (this_aitr != uniformMap.end() && ds_aitr != uniformList.end())
        {
            if (this_aitr->first < ds_aitr->first)
            {
                UniformStack& as = this_aitr->second;
                if (!as.uniformVec.empty())
                    apply(*as.uniformVec.back().first);
                ++this_aitr;
            }
            else if (ds_aitr->first < this_aitr->first)
            {
                apply(*(ds_aitr->second.first.get()));
                ++ds_aitr;
            }
            else
            {
                UniformStack& as = this_aitr->second;
                if (!as.uniformVec.empty() && (as.uniformVec.back().second & kOverride)
                    && !(ds_aitr->second.second & kProtected))
                    apply(*as.uniformVec.back().first);
                else
                    apply(*(ds_aitr->second.first.get()));
                ++this_aitr;
                ++ds_aitr;
            }
        }
        for (; this_aitr != uniformMap.end(); ++this_aitr)
        {
            UniformStack& as = this_aitr->second;
            if (!as.uniformVec.empty())
                apply(*as.uniformVec.back().first);
        }
        for (; ds_aitr != uniformList.end(); ++ds_aitr)
            apply(*(ds_aitr->second.first.get()));
    }

    // ---- OSG 3.6.5, include/osg/Program: PerContextProgram (getUniformLocation, apply) ----
    struct Pcp
    {
        using GLint = int;
        std::map<unsigned, int> uniformInfo; // name id -> location
        mutable Applied lastApplied;
        std::vector<std::pair<int, const Uniform*>>* calls = nullptr;
        int getUniformLocation(unsigned id) const
        {
            auto it = uniformInfo.find(id);
            return it != uniformInfo.end() ? it->second : -1;
        }
        void apply(const Uniform& uniform) const
        {
            GLint location = getUniformLocation(uniform.getNameID());
            if (location >= 0)
            {
                const Uniform* lastAppliedUniform = lastApplied[location].first.get();
                if (lastAppliedUniform != &uniform)
                {
                    calls->push_back({ location, &uniform });
                    lastApplied[location].first = &uniform;
                    lastApplied[location].second = uniform.getModifiedCount();
                }
                else if (lastApplied[location].second != uniform.getModifiedCount())
                {
                    calls->push_back({ location, &uniform });
                    lastApplied[location].first = &uniform;
                    lastApplied[location].second = uniform.getModifiedCount();
                }
            }
        }
    };

    bool sameApplied(const Applied& a, const Applied& b)
    {
        if (a.size() != b.size())
            return false;
        for (auto ia = a.begin(), ib = b.begin(); ia != a.end(); ++ia, ++ib)
            if (ia->first != ib->first || ia->second.first.get() != ib->second.first.get()
                || ia->second.second != ib->second.second)
                return false;
        return true;
    }

    void setup()
    {
        gNames.clear();
        // OpenMW-like names with long shared prefixes (the string comparisons MergeById avoids).
        for (const char* n : { "LightBuffer", "PointLightCount", "alphaRef", "clipPlane", "colorMode", "diffuseMap",
                 "emissiveMult", "far", "near", "osg_Fog_color", "osg_Fog_end", "osg_Fog_start", "osg_FrontMaterial_ambient",
                 "osg_FrontMaterial_diffuse", "osg_FrontMaterial_emission", "osg_FrontMaterial_shininess",
                 "osg_FrontMaterial_specular", "projectionMatrix", "screenRes", "shadowSpaceMatrix0", "specStrength",
                 "sun_ambient", "sun_diffuse", "sun_position", "sun_specular", "useDiffuseMapForShadowAlpha" })
            gNames.push_back(n);
    }

    void mergeOrder()
    {
        int sameOrder = 0;
        for (int round = 0; round < 3000; ++round)
        {
            UniformMap map;
            UniformList list;
            randomInputs(map, list);
            std::vector<const Uniform*> osg, ours, byIdOrder;
            osgApplyUniformList(map, list, [&](const Uniform& u) { osg.push_back(&u); });
            L::mergeUniformList(map, list, kOverride, kProtected, [&](const Uniform& u) { ours.push_back(&u); });
            CHECK(osg == ours);
            sameOrder += osg == ours;
            // MergeById: the same uniform per name, each name once.
            static L::MergeById byId;
            byId.merge(map, list, kOverride, kProtected, [&](const Uniform& u) { byIdOrder.push_back(&u); });
            CHECK(byIdOrder.size() == osg.size());
            std::map<unsigned, const Uniform*> a, b;
            for (const Uniform* u : osg)
                a[u->id] = u;
            for (const Uniform* u : byIdOrder)
                CHECK(b.emplace(u->id, u).second); // never twice
            CHECK(a == b);
            // applyUniformMap: the stack alone.
            std::vector<const Uniform*> m1, m2;
            for (auto& [name, as] : map)
                if (!as.uniformVec.empty())
                    m1.push_back(as.uniformVec.back().first);
            L::mergeUniformMap(map, [&](const Uniform& u) { m2.push_back(&u); });
            CHECK(m1 == m2);
        }
        std::printf("  merge: 3000 random stacks and lists, %d in OSG's order\n", sameOrder);
    }

    // PerContextProgram::apply against applyThrough, over draws of merged uniforms, value changes and
    // program links; one OwnerSlots-like slot table per program, restarted at each link.
    void applyThroughLikeOsg()
    {
        for (int round = 0; round < 200; ++round)
        {
            std::vector<std::pair<int, const Uniform*>> osgCalls, ourCalls;
            Pcp osgPcp, ourPcp;
            osgPcp.calls = &osgCalls;
            auto link = [&] {
                osgPcp.uniformInfo.clear();
                for (unsigned n = 0; n < gNames.size(); ++n)
                    if (rnd(4) != 0)
                        osgPcp.uniformInfo[n] = static_cast<int>(n) + 3;
                ourPcp.uniformInfo = osgPcp.uniformInfo;
                osgPcp.lastApplied.clear();
                ourPcp.lastApplied.clear();
            };
            link();
            std::vector<L::AppliedSlot<Applied::mapped_type>> slots;
            std::vector<bool> filled;
            int finds = 0;
            for (int draw = 0; draw < 150; ++draw)
            {
                if (rnd(40) == 0)
                {
                    link();
                    filled.assign(filled.size(), false); // the epoch moved: every slot starts over
                }
                UniformMap map;
                UniformList list;
                randomInputs(map, list);
                // some uniforms change value (set(): the modified count moves)
                for (auto& u : gPool)
                    if (rnd(50) == 0)
                        ++u->modified;
                osgApplyUniformList(map, list, [&](const Uniform& u) { osgPcp.apply(u); });
                L::mergeUniformList(map, list, kOverride, kProtected, [&](const Uniform& u) {
                    if (u.id >= slots.size())
                    {
                        slots.resize(u.id + 1);
                        filled.resize(u.id + 1, false);
                    }
                    const bool fresh = !filled[u.id];
                    filled[u.id] = true;
                    L::applyThrough(
                        slots[u.id], fresh, u,
                        [&] {
                            ++finds;
                            return ourPcp.getUniformLocation(u.id);
                        },
                        [&](int location) -> Applied::mapped_type& { return ourPcp.lastApplied[static_cast<unsigned>(location)]; },
                        [&](int location) { ourCalls.push_back({ location, &u }); });
                });
                CHECK(sameApplied(osgPcp.lastApplied, ourPcp.lastApplied));
                CHECK(osgCalls == ourCalls);
            }
            CHECK(finds < 150 * static_cast<int>(gNames.size())); // found once per link, not per apply
        }
    }

    // UA1 step 2 (OT3-1510): the WebGL2 leaf's walk, as FastUniformState runs it with GlUniformHooks
    // (no tokens, no keep-replay): MergeById over the stack and the StateSet's list (mergeUniformMap
    // when the StateSet has none), each uniform through applyThrough, against OSG's applyUniformList /
    // applyUniformMap and PerContextProgram::apply, with OVERRIDE/PROTECTED stacks, value changes and
    // links. The order across names differs (by design); per location the GL calls must be the same
    // sequence, and the program's last-applied list the same after every draw.
    void webgl2MergeOrder()
    {
        long glCalls = 0;
        for (int round = 0; round < 200; ++round)
        {
            std::vector<std::pair<int, const Uniform*>> osgCalls, ourCalls;
            Pcp osgPcp, ourPcp;
            osgPcp.calls = &osgCalls;
            auto link = [&] {
                osgPcp.uniformInfo.clear();
                for (unsigned n = 0; n < gNames.size(); ++n)
                    if (rnd(4) != 0)
                        osgPcp.uniformInfo[n] = static_cast<int>(n) + 3;
                ourPcp.uniformInfo = osgPcp.uniformInfo;
                osgPcp.lastApplied.clear();
                ourPcp.lastApplied.clear();
            };
            link();
            std::vector<L::AppliedSlot<Applied::mapped_type>> slots;
            std::vector<bool> filled;
            static L::MergeById byId;
            for (int draw = 0; draw < 150; ++draw)
            {
                if (rnd(40) == 0)
                {
                    link();
                    filled.assign(filled.size(), false);
                }
                UniformMap map;
                UniformList list;
                randomInputs(map, list);
                const bool noList = rnd(5) == 0; // a StateSet without uniforms: State::applyUniformMap
                if (noList)
                    list.clear();
                for (auto& u : gPool)
                    if (rnd(50) == 0)
                        ++u->modified;
                osgCalls.clear();
                ourCalls.clear();
                osgApplyUniformList(map, list, [&](const Uniform& u) { osgPcp.apply(u); });
                auto apply = [&](const Uniform& u) {
                    if (u.id >= slots.size())
                    {
                        slots.resize(u.id + 1);
                        filled.resize(u.id + 1, false);
                    }
                    const bool fresh = !filled[u.id];
                    filled[u.id] = true;
                    L::applyThrough(
                        slots[u.id], fresh, u, [&] { return ourPcp.getUniformLocation(u.id); },
                        [&](int location) -> Applied::mapped_type& { return ourPcp.lastApplied[static_cast<unsigned>(location)]; },
                        [&](int location) { ourCalls.push_back({ location, &u }); });
                };
                if (noList)
                    L::mergeUniformMap(map, apply);
                else
                    byId.merge(map, list, kOverride, kProtected, apply);
                CHECK(sameApplied(osgPcp.lastApplied, ourPcp.lastApplied));
                std::map<int, std::vector<const Uniform*>> a, b;
                for (auto& [l, u] : osgCalls)
                    a[l].push_back(u);
                for (auto& [l, u] : ourCalls)
                    b[l].push_back(u);
                CHECK(a == b);
                CHECK(osgCalls.size() == ourCalls.size());
                glCalls += static_cast<long>(ourCalls.size());
            }
        }
        std::printf("  webgl2 merge order: 200 programs x 150 draws, %ld GL calls, the same per location\n", glCalls);
    }

    // A program's values per location; a block of asks answered from them. A kept batch refreshed at
    // the locations applied since must equal a batch asked whole.
    void keptAnswers()
    {
        for (int round = 0; round < 300; ++round)
        {
            const int locations = 40;
            std::vector<int> value(locations, 0);
            L::LocationGenerations gens;
            const std::size_t n = 1 + rnd(30);
            std::vector<int> askLocation(n);
            for (int& l : askLocation)
                l = rnd(5) == 0 ? -1 : static_cast<int>(rnd(locations)); // -1: a volatile ask (builtin)
            std::vector<int> kept(n);
            std::vector<std::int16_t> memoLocation(n);
            auto askAll = [&] {
                for (std::size_t i = 0; i < n; ++i)
                {
                    kept[i] = askLocation[i] >= 0 ? value[askLocation[i]] : -7;
                    memoLocation[i] = static_cast<std::int16_t>(askLocation[i]);
                }
            };
            askAll();
            std::uint64_t since = gens.counter();
            long refreshed = 0, asked = 0;
            for (int draw = 0; draw < 100; ++draw)
            {
                const int applies = static_cast<int>(rnd(6));
                for (int a = 0; a < applies; ++a)
                {
                    const int loc = static_cast<int>(rnd(locations));
                    if (rnd(2))
                        ++value[loc];
                    gens.issued(loc); // an apply issued (a new uniform or the same one modified)
                }
                if (rnd(30) == 0)
                    gens.issued(-1); // an apply at no location moves the counter only
                const long r = L::refreshChanged(gens, since, memoLocation.data(), n, [&](std::size_t i) {
                    kept[i] = value[askLocation[i]];
                    return askLocation[i];
                });
                CHECK(r >= 0);
                refreshed += r;
                asked += static_cast<long>(n);
                since = gens.counter();
                for (std::size_t i = 0; i < n; ++i)
                    if (askLocation[i] >= 0)
                        CHECK(kept[i] == value[askLocation[i]]);
            }
            CHECK(refreshed < asked);
            // An answer that no longer comes from a program value: the batch is dropped (-1).
            gens.issued(askLocation[0] >= 0 ? askLocation[0] : 0);
            memoLocation[0] = static_cast<std::int16_t>(askLocation[0] >= 0 ? askLocation[0] : 0);
            CHECK(L::refreshChanged(gens, since, memoLocation.data(), n, [&](std::size_t) { return -2; }) == -1);
        }
        L::LocationGenerations g;
        CHECK(!g.changedSince(3, 0));
        g.issued(3);
        CHECK(g.changedSince(3, 0) && !g.changedSince(3, 1) && !g.changedSince(2, 0) && !g.changedSince(-1, 0));
        CHECK(!g.changedSince(1000, 0)); // never applied: unchanged
        L::PerOwner<L::LocationGenerations> owners;
        int a = 0, b = 0;
        owners.of(&a).issued(1);
        CHECK(owners.of(&a).counter() == 1 && owners.of(&b).counter() == 0 && owners.of(&a).counter() == 1);
    }

    // OT3-1029 (round 7): two kept copies of a batch, one refreshed by refreshChanged (every ask
    // looked at), one by refreshApplied (the applies since, by location): the same asks answered,
    // each once, over random applies, gaps longer than the log, re-links (an ask's new location) and
    // tables too full to index.
    void appliedRefresh()
    {
        for (int round = 0; round < 400; ++round)
        {
            const int locations = 70 + static_cast<int>(rnd(300)); // a batch's locations are distinct
            int relinked = locations;
            const std::size_t n = 1 + rnd(64);
            std::vector<int> askLocation(n);
            std::set<int> used;
            for (int& l : askLocation)
            {
                if (rnd(6) == 0)
                {
                    l = -1; // volatile (a builtin): never refreshed
                    continue;
                }
                do
                    l = static_cast<int>(rnd(static_cast<unsigned>(locations)));
                while (used.count(l));
                used.insert(l);
            }
            L::LocationGenerations gens;
            std::vector<std::int16_t> locA(n), locB(n);
            for (std::size_t i = 0; i < n; ++i)
                locA[i] = locB[i] = static_cast<std::int16_t>(askLocation[i]);
            std::int16_t key[L::LocationIndex::kSlots];
            std::uint8_t ask[L::LocationIndex::kSlots];
            bool indexed = L::LocationIndex::build(key, ask, locB.data(), n);
            CHECK(indexed); // up to 64 distinct locations fit 128 slots
            for (std::size_t i = 0; i < n; ++i)
                if (askLocation[i] >= 0)
                    CHECK(L::LocationIndex::find(key, ask, askLocation[i]) == static_cast<int>(i));
            std::uint64_t since = gens.counter();
            for (int draw = 0; draw < 60; ++draw)
            {
                // mostly a few applies (a leaf's material and light list), sometimes more than the log
                const unsigned applies = rnd(8) == 0 ? 40 + rnd(100) : rnd(12);
                for (unsigned a = 0; a < applies; ++a)
                    gens.issued(rnd(15) == 0 ? -1 : static_cast<int>(rnd(static_cast<unsigned>(locations))));
                std::vector<int> answeredA, answeredB;
                // a re-link now and then: an ask answered from another location from now on
                const bool relink = rnd(25) == 0;
                const std::size_t moved = rnd(static_cast<unsigned>(n));
                std::vector<int> nowLocation = askLocation;
                if (relink && askLocation[moved] >= 0)
                    nowLocation[moved] = relinked++; // a location no other ask has
                const long ra = L::refreshChanged(gens, since, locA.data(), n, [&](std::size_t i) {
                    answeredA.push_back(static_cast<int>(i));
                    return nowLocation[i];
                });
                const long rb = L::refreshApplied(gens, since, locB.data(), n, indexed, key, ask, [&](std::size_t i) {
                    answeredB.push_back(static_cast<int>(i));
                    return nowLocation[i];
                });
                CHECK(ra == rb);
                std::sort(answeredA.begin(), answeredA.end());
                std::vector<int> sortedB = answeredB;
                std::sort(sortedB.begin(), sortedB.end());
                CHECK(answeredA == sortedB);
                CHECK(std::adjacent_find(sortedB.begin(), sortedB.end()) == sortedB.end()); // each once
                CHECK(locA == locB);
                askLocation = nowLocation;
                since = gens.counter();
                // the index still finds every ask by the location it was last answered from
                if (indexed)
                    for (std::size_t i = 0; i < n; ++i)
                        if (locB[i] >= 0)
                            CHECK(L::LocationIndex::find(key, ask, locB[i]) == static_cast<int>(i));
            }
            // A drop (-2) stops both alike.
            const int some = askLocation[0] >= 0 ? askLocation[0] : 0;
            locA[0] = locB[0] = static_cast<std::int16_t>(some);
            indexed = L::LocationIndex::build(key, ask, locB.data(), n);
            gens.issued(some);
            CHECK(L::refreshChanged(gens, since, locA.data(), n, [&](std::size_t) { return -2; }) == -1);
            CHECK(L::refreshApplied(gens, since, locB.data(), n, indexed, key, ask, [&](std::size_t) { return -2; }) == -1);
        }
        // The log: what appliedSince reports, and that it refuses to look past kLog.
        L::LocationGenerations g;
        g.issued(3);
        g.issued(5);
        g.issued(3);
        std::vector<int> seen;
        CHECK(g.appliedSince(0, [&](int l) { seen.push_back(l); }));
        CHECK((seen == std::vector<int>{ 5, 3 })); // each location at its last apply
        seen.clear();
        CHECK(g.appliedSince(3, [&](int l) { seen.push_back(l); }) && seen.empty());
        for (std::size_t i = 0; i < L::LocationGenerations::kLog; ++i)
            g.issued(-1);
        CHECK(!g.appliedSince(2, [&](int) {})); // 65 applies back: the caller scans its asks
        CHECK(g.appliedSince(3, [&](int) {}));
        // A table that cannot hold the batch says so.
        std::int16_t key[L::LocationIndex::kSlots];
        std::uint8_t ask[L::LocationIndex::kSlots];
        std::vector<std::int16_t> many(L::LocationIndex::kSlots + 1);
        for (std::size_t i = 0; i < many.size(); ++i)
            many[i] = static_cast<std::int16_t>(i);
        CHECK(!L::LocationIndex::build(key, ask, many.data(), many.size()));
        CHECK(L::LocationIndex::find(key, ask, -1) == -1);
    }

    // OT3-1029 (round 8): what the leaf applied at a location, recorded at the apply: a kept batch's
    // refresh answers each location applied since from the record, which must be exactly what the
    // program's last-applied list holds there (the reference below), with a token taken at that apply
    // (tokens never repeat, so a member whose last write had it holds those values).
    void appliedRecords()
    {
        struct Value
        {
            int v = 0;
        };
        std::vector<Value> pool(40);
        std::uint64_t tokens = 0;
        for (int round = 0; round < 200; ++round)
        {
            const int locations = 70 + static_cast<int>(rnd(200)); // more than a batch can ask (64)
            L::LocationGenerations gens;
            std::map<int, std::pair<const Value*, std::uint64_t>> applied; // the reference: location -> (value, token)
            // a batch over some of the locations
            const std::size_t n = 1 + rnd(64);
            std::vector<std::int16_t> loc(n);
            std::set<int> used;
            for (auto& l : loc)
            {
                int x;
                do
                    x = static_cast<int>(rnd(static_cast<unsigned>(locations)));
                while (used.count(x));
                used.insert(x);
                l = static_cast<std::int16_t>(x);
            }
            std::int16_t key[L::LocationIndex::kSlots];
            std::uint8_t ask[L::LocationIndex::kSlots];
            bool indexed = L::LocationIndex::build(key, ask, loc.data(), n);
            std::uint64_t since = gens.counter();
            for (int draw = 0; draw < 50; ++draw)
            {
                const unsigned applies = rnd(8) == 0 ? 40 + rnd(60) : rnd(10);
                for (unsigned a = 0; a < applies; ++a)
                {
                    const int l = rnd(12) == 0 ? -1 : static_cast<int>(rnd(static_cast<unsigned>(locations)));
                    const Value* v = &pool[rnd(static_cast<unsigned>(pool.size()))];
                    const std::uint64_t t = ++tokens;
                    gens.issued(l, v, t);
                    if (l >= 0)
                        applied[l] = { v, t };
                }
                std::vector<int> refreshed;
                const long r = L::refreshApplied(gens, since, loc.data(), n, indexed, key, ask, [&](std::size_t i) {
                    const L::LocationGenerations::Applied rec = gens.appliedAt(loc[i]);
                    const auto it = applied.find(loc[i]);
                    CHECK(it != applied.end());
                    if (it != applied.end())
                    {
                        CHECK(rec.value == it->second.first);
                        CHECK(rec.token == it->second.second);
                    }
                    refreshed.push_back(static_cast<int>(i));
                    return static_cast<int>(loc[i]);
                });
                CHECK(r == static_cast<long>(refreshed.size()));
                // every location of the batch applied since was refreshed, and only those
                for (std::size_t i = 0; i < n; ++i)
                {
                    const bool changed = gens.changedSince(loc[i], since);
                    CHECK(changed == (std::find(refreshed.begin(), refreshed.end(), static_cast<int>(i)) != refreshed.end()));
                }
                since = gens.counter();
            }
            // what was never applied has no record; nor has a negative location
            for (int l = 0; l < locations + 5; ++l)
                if (!applied.count(l))
                    CHECK(gens.appliedAt(l).value == nullptr && gens.appliedAt(l).token == 0);
            CHECK(gens.appliedAt(-1).value == nullptr);
        }
        // issued() without a record (the leaf before round 8): the location's record is empty.
        L::LocationGenerations g;
        Value v;
        g.issued(4, &v, 7);
        CHECK(g.appliedAt(4).value == &v && g.appliedAt(4).token == 7);
        g.issued(4);
        CHECK(g.appliedAt(4).value == nullptr && g.appliedAt(4).token == 0);
    }

    void switches()
    {
        CHECK(L::leafWanted(-1, -1));
        CHECK(!L::leafWanted(0, -1));
        CHECK(L::leafWanted(1, 0)); // the URL wins
        CHECK(!L::leafWanted(-1, 0));
        CHECK(L::leafWanted(-1, 1));
        L::BuiltinStaleness s;
        CHECK(!s.takeStale());
        s.skipped();
        s.skipped();
        CHECK(s.stale() && s.takeStale() && !s.takeStale() && !s.stale());
    }
}

int main()
{
    setup();
    mergeOrder();
    applyThroughLikeOsg();
    webgl2MergeOrder();
    keptAnswers();
    appliedRefresh();
    appliedRecords();
    switches();
    std::printf("wg_leaf_test: %d checks, %d failed\n", omwcheck::passes() + omwcheck::failures(), omwcheck::failures());
    return omwcheck::failures() ? 1 : 0;
}
