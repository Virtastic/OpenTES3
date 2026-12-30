// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Part world of the WebGPU engine rebuild (gen/world.hpp, gen/world_claim.hpp; OT3-2592): above all what gets stale. A
// small model of the engine (nodes with a mask bit, a paging view, an allocator that gives addresses out again) and of
// the other parts (what they were told, when they are ready) runs beside World, and after every cull each node of the
// scene must have been drawn exactly once, at its place, and nothing else.
#include "../gen/world.hpp"
#include "check.hpp"

#include <algorithm>
#include <map>
#include <random>
#include <set>
#include <utility>

using namespace omw::gen;

namespace
{
    struct Node
    {
        std::uint64_t thing = 0; // what it is; never given out twice, unlike the address
        bool chunk = false, inScene = true, bit = false, held = false;
        double origin[3] = {};
        float rot[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 };
        Witness witness;
        std::uint32_t traits = 0;
        int missedSince = -1; // a change without its hook, in this frame
    };

    struct Told
    {
        std::uint32_t serial = 0;
        Group group;
        int readyIn = 0;
        bool never = false, ready = false;
    };

    struct Game
    {
        World world;
        std::map<std::uint64_t, Node> nodes; // by address
        std::vector<std::uint64_t> view; // the paging view's chunks
        std::map<std::uint32_t, Told> told; // the other parts
        std::uint64_t things = 0;
        int frame = 0, delay = 2;
        int bad = 0, drawnNew = 0, drawnOld = 0;
        std::size_t missedSeen = 0;
        int longestStale = 0;
        std::size_t mostClaimed = 0, checks = World::kChecksPerFrame;
        bool viewWalked = true;
        double clock = 0; // seconds
        std::uint64_t bytes = 0; // of a chunk's shapes
        int chunksRead = 0;
        WorldFrame last;

        void fail(const char* what)
        {
            if (++bad <= 10)
                std::printf("frame %d: %s\n", frame, what);
        }

        std::uint64_t make(bool chunk, double x)
        {
            std::uint64_t address = 16; // the lowest free one: addresses come back as soon as they may
            while (nodes.count(address))
                address += 16;
            Node n;
            n.thing = ++things;
            n.chunk = chunk;
            n.origin[0] = x;
            n.witness = { 7, 1000 + n.thing };
            nodes[address] = n;
            return address;
        }
        Source read(std::uint64_t key)
        {
            const Node& n = nodes.at(key);
            Source s;
            s.key = key;
            std::copy(n.origin, n.origin + 3, s.group.origin);
            std::copy(n.rot, n.rot + 9, s.group.rotationScale);
            s.group.flags = Group_Lit | (n.chunk ? 0u : std::uint32_t(Group_Moves));
            s.group.bounds = { { -1, -1, -1 }, { 1, 1, 1 } };
            s.group.sphere = s.lightSphere = { 0, 0, 0, 2 };
            s.group.parts.resize(1);
            s.group.parts[0].mesh.geometryId = n.thing;
            s.group.parts[0].mesh.primitiveId = n.thing;
            s.group.parts[0].material.slot = 0;
            s.traits = n.traits;
            s.witness = n.witness;
            s.bytes = n.chunk ? bytes : 0;
            chunksRead += n.chunk;
            return s;
        }
        std::uint64_t addLive(double x)
        {
            const auto k = make(false, x);
            nodes[k].held = true;
            world.offer(read(k));
            return k;
        }
        void removeLive(std::uint64_t k, bool hook = true)
        {
            nodes[k].inScene = false;
            if (hook)
                world.drop(k);
            else
                nodes[k].missedSince = frame;
        }
        void place(std::uint64_t k, double x, bool hook = true)
        {
            Node& n = nodes[k];
            const bool same = n.origin[0] == x;
            n.origin[0] = x;
            if (hook)
                world.move(k, n.origin, n.rot);
            else if (!same) // put where it stands: nothing changed, so nothing is missed and the check has nothing to find
                n.missedSince = frame;
        }
        void effect(std::uint64_t k, bool hook = true)
        {
            ++nodes[k].witness.state;
            if (hook)
                world.change(k);
            else
                nodes[k].missedSince = frame;
        }

        void step()
        {
            // the other parts answer with what they knew
            std::vector<Answer> answers;
            for (auto& [slot, t] : told)
            {
                Answer a;
                a.group.slot = slot;
                a.group.serial = t.serial;
                if (t.readyIn > 0)
                    --t.readyIn;
                t.ready = t.readyIn == 0 && !t.never;
                a.state = t.never ? Readiness::Never : t.ready ? Readiness::Ready : Readiness::Waiting;
                answers.push_back(a);
            }
            world.answers(answers);

            last = world.beginFrame([&](std::uint64_t key) {
                Seen s;
                const auto it = nodes.find(key);
                if (it == nodes.end())
                {
                    fail("asked for a node that was let go");
                    return s;
                }
                const Node& n = it->second;
                s.there = n.inScene || n.chunk;
                s.claimed = n.bit;
                std::copy(n.origin, n.origin + 3, s.origin);
                std::copy(n.rot, n.rot + 9, s.rotationScale);
                s.witness = n.witness;
                return s;
            }, checks, clock);
            for (const MaskWrite& m : last.masks)
            {
                if (!nodes.count(m.key))
                    fail("a mask for a node that was let go");
                else if (nodes[m.key].bit == m.claimed)
                    fail("a mask that was already so");
                else
                    nodes[m.key].bit = m.claimed;
            }
            const WorldChanges& c = last.changes;
            std::set<std::uint32_t> once;
            if (c.everythingLeft)
            {
                told.clear();
                if (!c.left.empty())
                    fail("left is listed beside everythingLeft");
            }
            for (const GroupHandle& h : c.left)
            {
                if (!told.count(h.slot) || told[h.slot].serial != h.serial || !once.insert(h.slot).second)
                    fail("left without being there");
                told.erase(h.slot);
            }
            for (const auto& e : c.entered)
            {
                if (told.count(e.handle.slot) || !once.insert(e.handle.slot).second)
                    fail("entered a slot in use");
                Told t;
                t.serial = e.handle.serial;
                t.group = e.group;
                t.readyIn = delay;
                t.never = e.group.parts[0].mesh.geometryId % 17 == 0;
                told[e.handle.slot] = t;
            }
            for (const Move& m : c.moved)
            {
                if (!told.count(m.group.slot) || told[m.group.slot].serial != m.group.serial
                    || !once.insert(m.group.slot).second)
                    fail("moved without being there");
                std::copy(std::begin(m.origin), std::end(m.origin), told[m.group.slot].group.origin);
            }
            for (std::uint64_t k : last.released)
            {
                if (nodes.at(k).bit)
                    fail("let go with the bit still on");
                nodes[k].held = false;
            }

            mostClaimed = std::max(mostClaimed, world.counts().claimed);

            // cull
            if (viewWalked)
                world.setChunks(view, [&](std::uint64_t k) {
                    nodes[k].held = true;
                    return read(k);
                });
            std::map<std::uint64_t, int> drawn; // by address
            for (const auto& [slot, t] : told)
                if (world.takes(slot))
                {
                    const std::uint64_t k = world.keyOf(slot);
                    ++drawn[k];
                    ++drawnNew;
                    if (!t.ready)
                        fail("drawn before it was ready");
                    const auto it = nodes.find(k);
                    if (it == nodes.end())
                    {
                        fail("drawn without a node");
                        continue;
                    }
                    const Node& n = it->second;
                    const bool visible = n.chunk ? viewWalked && std::count(view.begin(), view.end(), k) : n.inScene;
                    const bool right = visible && t.group.parts[0].mesh.geometryId == n.thing
                        && std::equal(n.origin, n.origin + 3, t.group.origin) && n.traits == 0;
                    if (n.missedSince >= 0)
                    {
                        ++missedSeen;
                        longestStale = std::max(longestStale, frame - n.missedSince + 1);
                    }
                    else if (!right)
                        fail(visible ? "drawn wrong" : "drawn though it is not in the scene");
                }
            for (auto& [k, n] : nodes)
            {
                const bool visible = n.chunk ? viewWalked && std::count(view.begin(), view.end(), k) : n.inScene;
                if (visible && !n.bit)
                {
                    ++drawn[k];
                    ++drawnOld;
                }
                if (n.missedSince < 0 && drawn[k] != (visible ? 1 : 0))
                    fail(drawn[k] ? "drawn twice" : "a hole");
            }
            // what nobody holds is freed
            for (auto it = nodes.begin(); it != nodes.end();)
            {
                const Node& n = it->second;
                const bool wanted = n.held || (n.chunk ? std::count(view.begin(), view.end(), it->first) > 0 : n.inScene);
                it = wanted ? std::next(it) : nodes.erase(it);
            }
            ++frame;
        }
        void steps(int n)
        {
            while (n-- > 0)
                step();
        }
        bool isNew(std::uint64_t k)
        {
            for (const auto& [slot, t] : told)
                if (world.keyOf(slot) == k && world.takes(slot))
                    return true;
            return false;
        }
    };

    void rules()
    {
        Game g;
        const auto k = g.make(false, 0);
        const Source ok = g.read(k);
        CHECK(judge(ok.group, 0) == Why::None);
        CHECK(judge(ok.group, Trait_TwoSided | Trait_VertexColour | Trait_NormalMap) == Why::None);
        CHECK(judge(ok.group, Source().traits) == Why::Traits); // nobody read it
        for (std::uint32_t bit = 0; bit < 32; ++bit) // every trait that is not allowed refuses, today's and tomorrow's
            CHECK(qualifies(1u << bit) == ((kAllowedStep1 >> bit & 1) != 0));
        CHECK(judge(Group(), 0) == Why::NoShape);
        Group b = ok.group;
        b.parts.push_back(b.parts[0]);
        b.parts[1].material.slot = kNone; // one part without: the whole stays old
        CHECK(judge(b, 0) == Why::NoMaterial);
        b = ok.group;
        b.parts[0].mesh.primitiveId = 0;
        CHECK(judge(b, 0) == Why::NoShape);
        b = ok.group;
        b.origin[1] = std::nan("");
        CHECK(judge(b, 0) == Why::BadPlace);
        b = ok.group;
        b.bounds = Box();
        CHECK(judge(b, 0) == Why::NoShape);
    }

    void liveObject()
    {
        Game g;
        const auto cup = g.addLive(5);
        g.step();
        CHECK(!g.isNew(cup)); // told, not ready
        g.steps(3);
        CHECK(g.isNew(cup));

        // a script moves it: the same frame shows it at its new place, still on the new path
        g.place(cup, 9);
        g.step();
        CHECK(g.isNew(cup) && g.last.changes.moved.size() == 1 && g.last.changes.moved[0].origin[0] == 9);
        g.place(cup, 10);
        g.place(cup, 11);
        g.step();
        CHECK(g.last.changes.moved.size() == 1 && g.last.changes.moved[0].origin[0] == 11);

        // a spell's glow: the old path from this frame on, and it does not come back by itself
        g.effect(cup);
        g.step();
        CHECK(!g.isNew(cup) && g.world.whyOld(cup) == Why::Changed);
        CHECK(g.last.gaveBack.empty()); // the hook said it, the check had nothing to find
        g.steps(5);
        CHECK(!g.isNew(cup));
        g.world.offer(g.read(cup)); // the glow is over
        g.steps(4);
        CHECK(g.isNew(cup));

        // picked up: gone in the same frame, and its address comes back as another object
        g.removeLive(cup);
        g.step();
        CHECK(!g.isNew(cup) && g.last.released.size() == 1 && g.last.changes.left.size() == 1);
        const auto other = g.addLive(50);
        CHECK(other == cup);
        g.step();
        CHECK(!g.isNew(other));
        g.steps(3);
        CHECK(g.isNew(other));

        // disabled and enabled again in one update (a script does both): one node, no hole
        g.world.drop(other);
        g.world.offer(g.read(other));
        g.step();
        CHECK(g.last.released.empty() && !g.isNew(other));
        g.steps(4);
        CHECK(g.isNew(other));

        // came and went before anybody was told
        const auto brief = g.addLive(1);
        g.removeLive(brief);
        g.step();
        CHECK(g.last.changes.empty() && g.last.masks.empty() && g.last.released.size() == 1);

        // a place that is no number
        g.nodes[other].origin[0] = std::nan("");
        g.world.move(other, g.nodes[other].origin, g.nodes[other].rot);
        g.nodes[other].origin[0] = 50;
        g.step();
        CHECK(!g.isNew(other) && g.world.whyOld(other) == Why::BadPlace);

        // not solid: known, never offered to the others
        const auto banner = g.make(false, 3);
        g.nodes[banner].traits = Trait_Controller;
        g.nodes[banner].held = true;
        g.world.offer(g.read(banner));
        g.step();
        CHECK(g.last.changes.empty() && g.world.whyOld(banner) == Why::Traits);
        CHECK(g.world.counts().old[static_cast<std::size_t>(Why::Traits)] == 1);
        CHECK(g.bad == 0);
    }

    void oldAnswers()
    {
        Game g;
        g.delay = 1000;
        const auto a = g.addLive(1);
        g.step();
        const GroupHandle first = g.last.changes.entered.at(0).handle;
        g.removeLive(a);
        g.step();
        const auto b = g.addLive(2);
        g.step();
        const GroupHandle second = g.last.changes.entered.at(0).handle;
        CHECK(first.slot == second.slot && !(first == second));
        Answer late;
        late.group = first;
        late.state = Readiness::Ready; // of the one that left
        g.world.answers({ late });
        g.step();
        CHECK(!g.isNew(b));
        late.state = Readiness::Never;
        g.world.answers({ late });
        g.step();
        CHECK(g.world.whyOld(b) == Why::None);
        CHECK(g.bad == 0);
    }

    void lostTexture()
    {
        Game g;
        const auto a = g.addLive(1);
        g.steps(4);
        CHECK(g.isNew(a));
        g.told.begin()->second.readyIn = 3; // Ready, then Waiting: the old path takes over and gives it back
        g.step();
        CHECK(!g.isNew(a) && g.last.changes.empty());
        g.steps(3);
        CHECK(g.isNew(a) && g.bad == 0);
    }

    void chunks()
    {
        Game g;
        const auto a = g.make(true, 0);
        auto b = g.make(true, 100);
        g.view = { a, b };
        g.steps(5);
        CHECK(g.isNew(a) && g.isNew(b));

        // a chunk that is only preloaded, or in another camera's view, is not offered
        const auto preloaded = g.make(true, 200);
        g.nodes[preloaded].held = true;
        g.step();
        CHECK(g.last.changes.empty());

        // a door opens: the chunk is built again without it, and the door is an object of its own, in one frame
        auto rebuilt = g.make(true, 0);
        const auto door = g.addLive(3);
        g.view = { rebuilt, b };
        g.step();
        CHECK(!g.isNew(a) && !g.isNew(rebuilt) && g.isNew(b));
        g.steps(5);
        CHECK(g.isNew(rebuilt) && g.isNew(door));

        // a step back over the border: the old chunk is drawn at once, by the new path
        g.view = { a, b };
        g.step();
        CHECK(g.isNew(a) && !g.isNew(rebuilt));
        g.view = { rebuilt, b };
        g.steps(static_cast<int>(World::kKeepFrames) + 3); // and is let go when nobody asks for it
        CHECK(!g.nodes.count(a) && g.nodes.count(b));

        // indoors, a loading screen: the view is not walked, and not one chunk stays in the picture
        g.viewWalked = false;
        g.step();
        CHECK(!g.isNew(b) && !g.isNew(rebuilt) && g.isNew(door));
        g.steps(5);
        g.viewWalked = true;
        g.step();
        CHECK(g.isNew(b) && g.isNew(rebuilt)); // back at once
        CHECK(g.bad == 0);

        // indoors for minutes: the street stays, and is drawn by the new path in the first frame outside. Nothing is read again
        const int read = g.chunksRead;
        g.viewWalked = false;
        for (int i = 0; i < 20; ++i)
        {
            g.clock += World::kAwaySeconds / 21;
            g.steps(20);
        }
        CHECK(!g.isNew(b) && g.nodes.count(b) && g.nodes[b].bit);
        g.viewWalked = true;
        g.step();
        CHECK(g.isNew(b) && g.isNew(rebuilt) && g.chunksRead == read);

        // out of another door, on another street: this one goes as if the player had walked on
        g.viewWalked = false;
        g.steps(100);
        g.viewWalked = true;
        const auto elsewhere = g.make(true, 90000); // only now: a chunk that no view and nobody holds is freed in the next step
        const auto street = std::exchange(g.view, { elsewhere });
        g.steps(static_cast<int>(World::kKeepFrames) + 3);
        CHECK(!g.nodes.count(b) && g.isNew(elsewhere));
        CHECK(!g.nodes.count(rebuilt));
        b = g.make(true, 100);
        rebuilt = g.make(true, 0);
        CHECK(street.size() == 2);
        g.view = { rebuilt, b };
        g.steps(static_cast<int>(World::kKeepFrames) + 3);
        CHECK(g.isNew(b) && g.isNew(rebuilt) && !g.nodes.count(elsewhere));

        // indoors for longer than that: the chunks are let go, an object gets the slot of one, and stays drawn when the view is back
        g.viewWalked = false;
        g.steps(static_cast<int>(World::kKeepFrames) + 3);
        CHECK(g.nodes[b].held);
        g.clock += World::kAwaySeconds + 1;
        g.step();
        CHECK(!g.nodes[b].held && !g.nodes[rebuilt].held);
        std::vector<std::uint64_t> cups;
        for (int i = 0; i < 5; ++i)
            cups.push_back(g.addLive(i));
        g.steps(5);
        g.viewWalked = true;
        g.step();
        for (auto k : cups)
            CHECK(g.isNew(k));
        g.steps(5);
        CHECK(g.isNew(b) && g.bad == 0);

        // a chunk has no moves
        g.world.move(b, g.nodes[b].origin, g.nodes[b].rot);
        g.step();
        CHECK(!g.isNew(b) && g.world.whyOld(b) == Why::ChunkMoved);
        CHECK(g.bad == 0);
    }

    // OT3-2576: whose shadow the new path casts. A sun camera has a paging view of its own.
    void sun()
    {
        Game g;
        const auto a = g.make(true, 0), b = g.make(true, 100), later = g.make(true, 200);
        const auto cup = g.addLive(3);
        g.view = { a, b };
        g.steps(5);
        CHECK(g.isNew(a) && g.isNew(b) && g.isNew(cup));
        const auto casts = [&](std::uint64_t k) { return g.world.sunTakes(g.world.slotFor(k)); };
        CHECK(casts(cup) && !casts(a)); // no chunk before a walk has named it
        g.world.sunChunks({ a, later, 12345 }); // one of them is not claimed, one is nobody's
        CHECK(casts(a) && !casts(b) && !casts(later) && casts(cup));
        g.world.sunChunks({ b }); // the next map's walk
        CHECK(!casts(a) && casts(b));

        // The main view has turned to other chunks, and the sun's camera still walks the old one: its node carries the claimed bit alone, so
        // the old path passes over it, and it has to cast here though it is not in the picture.
        g.view = { b };
        g.step();
        g.world.sunChunks({ a, b });
        CHECK(!g.isNew(a) && casts(a) && casts(b));

        // Dropped after the frame has begun: its node was claimed when the walk began, so it casts until the next one.
        const std::uint32_t slot = g.world.slotFor(cup);
        g.world.drop(cup);
        CHECK(g.world.claimed(slot) && g.world.sunTakes(slot) && g.world.groupAt(slot));
        g.nodes[cup].inScene = false;
        g.step();
        CHECK(!g.world.claimed(slot) && !g.world.sunTakes(slot) && !g.world.groupAt(slot));
        CHECK(!g.world.sunTakes(9999) && !g.world.groupAt(9999) && !g.world.sunTakes(kNone));
        CHECK(g.bad == 0);
    }

    void everything()
    {
        Game g;
        std::vector<std::uint64_t> live;
        for (int i = 0; i < 5; ++i)
            live.push_back(g.addLive(i));
        const auto c = g.make(true, 0);
        g.view = { c };
        g.steps(5);
        CHECK(g.told.size() == 6 && g.isNew(c));

        // the device is lost: the old path at once, then all six again, with their latest places
        g.place(live[2], 77);
        g.world.deviceLost();
        g.step();
        CHECK(g.last.changes.everythingLeft && g.last.changes.entered.size() == 6 && g.last.masks.size() == 6);
        CHECK(g.told.at(g.last.changes.entered[2].handle.slot).group.parts.size() == 1);
        g.steps(4);
        for (auto k : live)
            CHECK(g.isNew(k));
        CHECK(g.isNew(c));

        // a loaded save: all of it goes, also what came in with the same update
        g.addLive(8);
        for (auto k : live)
            g.nodes[k].inScene = false;
        const auto late = g.things;
        for (auto& [k, n] : g.nodes)
            if (n.thing == late)
                n.inScene = false;
        g.view.clear();
        g.world.clear();
        const auto fresh = g.addLive(9);
        g.step();
        CHECK(g.last.changes.everythingLeft && g.last.changes.entered.size() == 1 && g.last.released.size() == 7);
        CHECK(g.world.counts().known == 1);
        g.steps(4);
        CHECK(g.isNew(fresh) && g.bad == 0);
    }

    // The check: 300 groups, every hook missing once.
    void missedHooks()
    {
        for (int what = 0; what < 5; ++what)
        {
            Game g;
            std::vector<std::uint64_t> live;
            for (int i = 0; i < 300; ++i)
                live.push_back(g.addLive(i));
            g.steps(6);
            const auto k = live[123];
            CHECK(g.isNew(k));
            const Why expected[] = { Why::CheckGone, Why::CheckPlace, Why::CheckState, Why::CheckMask, Why::CheckParent };
            if (what == 0)
                g.removeLive(k, false);
            else if (what == 1)
                g.place(k, 999, false);
            else if (what == 2)
                g.effect(k, false);
            else if (what == 3)
                g.nodes[k].bit = false, g.nodes[k].missedSince = g.frame; // somebody else wrote the mask
            else
                g.nodes[k].witness.parent = 8, g.nodes[k].missedSince = g.frame;
            int found = -1;
            for (int i = 0; i < 6 && found < 0; ++i)
            {
                g.step();
                for (const GaveBack& b : g.last.gaveBack)
                    if (b.key == k && b.why == expected[what])
                        found = i;
            }
            CHECK(found >= 0 && found < 5); // 300 / 64: at most five frames
            CHECK(!g.isNew(k));
            if (what == 0)
                CHECK(!g.nodes.count(k)); // let go
            else
            {
                g.nodes[k].missedSince = -1;
                g.steps(3);
                CHECK(g.world.whyOld(k) == expected[what]); // drawn once, by the old path, and it stays there
            }
            CHECK(g.bad == 0);
        }

        // changed between offer and claim, without a hook: found before the bit goes on
        Game g;
        const auto k = g.addLive(1);
        g.step();
        g.place(k, 2, false);
        g.steps(4);
        CHECK(!g.isNew(k) && g.world.whyOld(k) == Why::CheckPlace && g.missedSeen == 0);
    }

    // Everything at once, at random.
    void random(unsigned seed, bool missing)
    {
        std::mt19937 rng(seed);
        const auto pick = [&](int n) { return static_cast<int>(rng() % static_cast<unsigned>(n)); };
        Game g;
        if (missing)
            g.checks = 8; // fewer than in the engine, or nearly every miss is found before it is drawn
        std::vector<std::uint64_t> live;
        for (int f = 0; f < 1200; ++f)
        {
            g.delay = 1 + pick(4);
            for (int i = pick(4); i > 0; --i)
            {
                const auto k = live.empty() ? 0 : live[pick(static_cast<int>(live.size()))];
                const bool hook = !missing || pick(4) != 0;
                switch (live.size() < 20 ? 0 : pick(9))
                {
                    case 0:
                    case 1:
                        if (live.size() < 150)
                            live.push_back(g.addLive(pick(1000)));
                        break;
                    case 2:
                        if (g.nodes[k].missedSince < 0)
                        {
                            g.removeLive(k, hook);
                            live.erase(std::find(live.begin(), live.end(), k));
                        }
                        break;
                    case 3:
                    case 4:
                        if (g.nodes[k].missedSince < 0)
                            g.place(k, pick(1000), hook);
                        break;
                    case 5:
                        if (g.nodes[k].missedSince < 0)
                            g.effect(k, hook);
                        break;
                    case 6: // read again; now it may be something else
                        g.nodes[k].traits = pick(3) ? 0u : std::uint32_t(Trait_Faded);
                        g.nodes[k].missedSince = -1;
                        g.world.offer(g.read(k));
                        break;
                    case 7: // paging: a chunk is built again, goes or comes
                        if (!g.view.empty() && pick(2))
                            g.view.erase(g.view.begin() + pick(static_cast<int>(g.view.size())));
                        if (g.view.size() < 60)
                            g.view.push_back(g.make(true, pick(1000)));
                        break;
                    case 8:
                        for (const auto& [a, n] : g.nodes) // one that is still held comes back
                            if (n.chunk && !std::count(g.view.begin(), g.view.end(), a) && pick(3) == 0)
                            {
                                g.view.push_back(a);
                                break;
                            }
                        break;
                }
            }
            if (pick(40) == 0)
                g.viewWalked = !g.viewWalked;
            if (pick(200) == 0)
                g.world.deviceLost();
            if (pick(300) == 0)
            {
                for (auto k : live)
                    g.nodes[k].inScene = false;
                live.clear();
                g.view.clear();
                g.world.clear();
            }
            g.step();
        }
        if (g.bad)
            std::printf("seed %u, missing hooks %d\n", seed, missing);
        CHECK(g.bad == 0);
        CHECK(g.drawnNew > 10000 && g.drawnOld > 1000); // both paths had work
        // what a missing hook leaves in the picture is gone after one round of the check
        CHECK((g.missedSeen > 0) == missing);
        CHECK(g.longestStale <= static_cast<int>((g.mostClaimed + g.checks - 1) / g.checks));
        if (seed == 1)
            std::printf("seed %u, missing hooks %d, missed seen %zu: %d drawn by the new path, %d by the old, at most %zu claimed, stale for %d frames\n",
                seed, missing, g.missedSeen, g.drawnNew, g.drawnOld, g.mostClaimed, g.longestStale);
        // and nothing piles up
        CHECK(g.world.counts().known <= live.size() + g.view.size() + 200);
        g.viewWalked = true;
        g.view.clear();
        for (auto k : live)
        {
            g.nodes[k].missedSince = -1;
            g.removeLive(k);
        }
        g.steps(static_cast<int>(World::kKeepFrames) + 2);
        CHECK(g.told.empty());
        // Removed without a hook while the old path had it: nobody looks at it again. It costs its memory, not the picture.
        CHECK(missing || (g.world.counts().known == 0 && g.nodes.empty()));
    }
}

namespace
{
    // Indoors the street stays only within a limit of memory, and the lamps of the room have nothing to do with it.
    void awayLimits()
    {
        Game g;
        g.bytes = World::kAwayBytes / 4 + 1;
        for (int i = 0; i < 6; ++i)
            g.view.push_back(g.make(true, 100 * i));
        g.steps(5);
        const auto held = [&] { return std::count_if(g.nodes.begin(), g.nodes.end(), [](const auto& n) { return n.second.held; }); };
        CHECK(held() == 6); // in the street there is no limit: they are drawn
        std::vector<LightReach> lamps{ { 0, 0, 0, 50, 1, 7 } };
        std::vector<GroupLightsWrite> out;
        g.world.lights(lamps, out);
        CHECK(out.size() == 6);
        g.viewWalked = false;
        g.steps(static_cast<int>(World::kKeepFrames)); // a loading screen is no reason
        CHECK(held() == 6);
        lamps[0].slot = 8; // another place in the frame's table
        g.world.lights(lamps, out);
        CHECK(out.empty());
        g.steps(2);
        CHECK(held() == 3 && g.bad == 0);
        g.world.lights(lamps, out);
        CHECK(out.empty());
        // back: whatever happened to the lamps meanwhile is made up for, whose list did not change is not written
        g.viewWalked = true;
        g.step();
        g.world.lights(lamps, out);
        CHECK(out.size() == 1); // the chunk at the lamp
        g.world.lights(lamps, out);
        CHECK(out.empty());
        g.steps(5);
        CHECK(held() == 6 && g.bad == 0);

        // a chunk that stays with the old path is not kept, and takes no room from the others
        Game h;
        h.bytes = World::kAwayBytes / 2;
        for (int i = 0; i < 4; ++i)
            h.view.push_back(h.make(true, 100 * i));
        const std::vector<std::uint64_t> all = h.view;
        h.nodes.at(all[0]).traits = h.nodes.at(all[1]).traits = Trait_Blend;
        h.steps(5);
        CHECK(h.nodes.at(all[0]).held && h.nodes.at(all[3]).held);
        h.viewWalked = false;
        h.steps(static_cast<int>(World::kKeepFrames) + 2);
        const auto kept = [&](std::uint64_t k) { const auto it = h.nodes.find(k); return it != h.nodes.end() && it->second.held; };
        CHECK(!kept(all[0]) && !kept(all[1]) && kept(all[2]) && kept(all[3]) && h.bad == 0);
    }

    // Every material that was asked for comes back, once.
    void materials()
    {
        World w;
        const auto look = [](std::uint64_t) { return Seen{}; };
        std::uint32_t next = 0;
        const auto source = [&](std::uint64_t key, std::size_t parts, std::uint32_t traits) {
            Source s;
            s.key = key;
            s.traits = traits;
            s.group.bounds = { { -1, -1, -1 }, { 1, 1, 1 } };
            s.group.sphere = { 0, 0, 0, 2 };
            s.group.parts.resize(parts);
            for (Part& p : s.group.parts)
            {
                p.mesh.geometryId = p.mesh.primitiveId = 1;
                p.material.slot = next++;
            }
            return s;
        };
        std::multiset<std::uint32_t> back;
        const auto frame = [&] {
            for (const MaterialHandle& h : w.beginFrame(look).unused)
                back.insert(h.slot);
        };
        const auto upTo = [&](std::uint32_t n) {
            for (std::uint32_t i = 0; i < n; ++i)
                if (back.count(i) != 1)
                    return false;
            return back.size() == n;
        };
        w.offer(source(16, 2, 0)); // 0, 1
        w.offer(source(32, 1, Trait_Blend)); // 2: refused
        Source half = source(48, 2, 0); // 3, and one the new path cannot draw
        half.group.parts[1].material.slot = kNone;
        --next;
        w.offer(std::move(half));
        frame();
        CHECK(back == (std::multiset<std::uint32_t>{ 2, 3 }));
        w.offer(source(16, 2, 0)); // 4, 5 in place of 0, 1
        frame();
        CHECK(upTo(4));
        w.change(16);
        w.drop(16);
        frame();
        CHECK(upTo(6));
        w.setChunks({ 64 }, [&](std::uint64_t key) { return source(key, 3, 0); }); // 6 to 8
        frame();
        CHECK(upTo(6));
        w.deviceLost(); // they stay: the material table keeps them too
        frame();
        CHECK(upTo(6));
        w.clear();
        frame();
        CHECK(upTo(9));
        frame();
        CHECK(upTo(9) && !w.knows(64) && w.slotFor(64) == kNone);
    }
}

int main()
{
    materials();
    rules();
    liveObject();
    oldAnswers();
    lostTexture();
    chunks();
    awayLimits();
    sun();
    everything();
    missedHooks();
    for (unsigned seed = 1; seed <= 12; ++seed)
    {
        random(seed, false);
        random(seed, true);
    }
    return CHECK_DONE();
}
