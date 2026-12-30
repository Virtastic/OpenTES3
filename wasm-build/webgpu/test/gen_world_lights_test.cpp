// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The light list of a group (gen/world_lights.hpp, OT3-2592) against today's rule, which chooses again for every node
// in every frame: choosing only when something near changed must give the same list, held lights included.
#include "../gen/world.hpp"
#include "check.hpp"

#include <map>
#include <random>

using namespace omw::gen;

namespace
{
    // LightListCallback::pushLightState, in world space
    struct Today
    {
        std::vector<int> held;
        std::vector<std::uint32_t> slots;
        void choose(const Sphere& s, const std::vector<LightReach>& lights, std::uint32_t ignored, std::size_t max)
        {
            std::vector<SceneUtil::LightCut::Light> c;
            std::vector<std::uint32_t> places;
            for (const LightReach& l : lights)
                if (static_cast<std::uint32_t>(l.id) != ignored && touches(s, l.x, l.y, l.z, l.reach))
                {
                    c.push_back({ l.x, l.y, l.z, l.reach, l.id });
                    places.push_back(l.slot);
                }
            std::vector<std::size_t> out;
            SceneUtil::LightCut::select({ s.x, s.y, s.z, s.r }, c, max, held, out);
            held.clear();
            slots.clear();
            for (std::size_t i : out)
            {
                held.push_back(c[i].id);
                slots.push_back(places[i]);
            }
        }
    };

    std::vector<std::uint32_t> unpack(const GpuGroupLights& g)
    {
        std::vector<std::uint32_t> v;
        for (std::uint32_t i = 0; i < g.count; ++i)
            v.push_back(g.packed[i / 2] >> (i % 2 * 16) & 0xffff);
        return v;
    }

    void spheres()
    {
        Group g;
        g.origin[0] = 1000;
        const float turned[9] = { 0, 2, 0, -2, 0, 0, 0, 0, 1 }; // a quarter turn, twice as large along two axes
        std::copy(turned, turned + 9, g.rotationScale);
        const Sphere s = toWorld(g, { 1, 0, 3, 5 });
        CHECK_NEAR(s.x, 1000, 1e-3);
        CHECK_NEAR(s.y, 2, 1e-6);
        CHECK_NEAR(s.z, 3, 1e-6);
        CHECK_NEAR(s.r, 10, 1e-6);
        CHECK(toWorld(g, Sphere()).r < 0);
        CHECK(!touches(Sphere(), 0, 0, 0, 1e9f)); // an empty node has no lights
        CHECK(touches({ 0, 0, 0, 1 }, 3, 0, 0, 2) && !touches({ 0, 0, 0, 1 }, 3.01f, 0, 0, 2));
    }

    void small()
    {
        LightChooser c;
        GpuGroupLights out{};
        const Sphere s{ 0, 0, 0, 10 };
        c.newFrame({});
        CHECK(c.choose(0, s, kNone, out) && out.count == 0); // an empty list has to be written too
        CHECK(!c.choose(0, s, kNone, out));

        std::vector<LightReach> l{ { 5, 0, 0, 10, 9, 0 }, { 0, 5, 0, 10, 4, 1 }, { 500, 0, 0, 10, 1, 2 } };
        c.newFrame(l);
        CHECK(c.choose(0, s, kNone, out));
        CHECK((unpack(out) == std::vector<std::uint32_t>{ 1, 0 })); // by light id, not by place
        CHECK(c.choose(1, s, 4, out)); // its own torch does not light it
        CHECK((unpack(out) == std::vector<std::uint32_t>{ 0 }));

        l[2].x = 400; // far away: nobody chooses again
        c.newFrame(l);
        CHECK(!c.choose(0, s, kNone, out));
        l[0].slot = 7; // the same light in another place of the table
        c.newFrame(l);
        CHECK(c.choose(0, s, kNone, out) && (unpack(out) == std::vector<std::uint32_t>{ 1, 7 }));
        l.erase(l.begin()); // faded out
        c.newFrame(l);
        CHECK(c.choose(0, s, kNone, out) && (unpack(out) == std::vector<std::uint32_t>{ 1 }));
        l[0].slot = kNone; // the table is full
        c.newFrame(l);
        CHECK(c.choose(0, s, kNone, out) && out.count == 0);
    }

    void againstToday(unsigned seed, std::size_t max)
    {
        std::mt19937 rng(seed);
        const auto f = [&](float a, float b) { return std::uniform_real_distribution<float>(a, b)(rng); };
        constexpr int kGroups = 60;
        std::vector<LightReach> lights;
        int ids = 0;
        const auto light = [&] {
            LightReach l;
            l.x = f(-1000, 1000), l.y = f(-1000, 1000), l.z = f(0, 200), l.reach = f(100, 900), l.id = ++ids;
            return l;
        };
        for (int i = 0; i < 120; ++i)
            lights.push_back(light());
        std::vector<Sphere> spheres;
        for (int i = 0; i < kGroups; ++i)
            spheres.push_back({ f(-1000, 1000), f(-1000, 1000), 0, f(10, 600) });

        LightChooser c;
        std::vector<Today> today(kGroups);
        std::map<int, GpuGroupLights> gpu;
        int different = 0, written = 0, full = 0, asked = 0;
        for (int frame = 0; frame < 300; ++frame)
        {
            if (rng() % 2)
                lights[rng() % lights.size()] = light();
            if (rng() % 3 == 0)
                lights[0].x += f(-20, 20); // the player's torch
            if (rng() % 10 == 0 && lights.size() > 60)
                lights.erase(lights.begin() + static_cast<int>(rng() % lights.size()));
            std::shuffle(lights.begin(), lights.end(), rng); // the scene's order is not ours
            for (LightReach& l : lights)
                l.slot = static_cast<std::uint32_t>(l.id % 512);
            if (rng() % 5 == 0)
                spheres[rng() % kGroups].x += f(-100, 100);
            c.newFrame(lights, max);
            for (int i = 0; i < kGroups; ++i)
            {
                const std::uint32_t ignored = i == 3 ? 5u : kNone;
                today[i].choose(spheres[i], lights, ignored, max);
                GpuGroupLights out{};
                ++asked;
                if (c.choose(static_cast<std::size_t>(i), spheres[i], ignored, out))
                    gpu[i] = out, ++written;
                different += unpack(gpu[i]) != today[i].slots;
                full += today[i].slots.size() == max;
            }
        }
        CHECK(different == 0);
        CHECK(full > 1000); // the cut had work
        CHECK(written < asked); // and most groups had none
    }

    void throughWorld()
    {
        World w;
        Source s;
        s.key = 16;
        s.group.flags = Group_Lit | Group_Moves;
        s.group.bounds = { { -1, -1, -1 }, { 1, 1, 1 } };
        s.group.sphere = { 0, 0, 0, 1 };
        s.lightSphere = { 0, 0, 0, 50 }; // the whole node reaches further than what is claimed
        s.group.parts.resize(1);
        s.group.parts[0].mesh.geometryId = s.group.parts[0].mesh.primitiveId = 1;
        s.group.parts[0].material.slot = 0;
        s.traits = 0;
        Source far = s;
        far.key = 32;
        far.group.flags = 0; // a distant chunk has no list
        w.offer(s);
        w.offer(far);
        const auto look = [](std::uint64_t) { return Seen(); };
        std::vector<GroupLightsWrite> out;
        const std::vector<LightReach> lamp{ { 60, 0, 0, 20, 3, 11 } };
        w.lights(lamp, out);
        CHECK(out.empty()); // nobody was told of it
        w.beginFrame(look);
        w.lights(lamp, out);
        CHECK(out.size() == 1 && unpack(out[0].list) == std::vector<std::uint32_t>{ 11 }); // written before it is claimed
        w.lights(lamp, out);
        CHECK(out.empty());
        const float turn[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 };
        w.move(16, { 1000, 0, 0 }, turn);
        w.beginFrame(look);
        w.lights(lamp, out);
        CHECK(out.size() == 1 && out[0].list.count == 0);
        w.deviceLost(); // the buffer is gone: written again though nothing changed
        w.beginFrame(look);
        w.lights(lamp, out);
        CHECK(out.size() == 1);
    }
}

int main()
{
    spheres();
    small();
    for (unsigned seed = 1; seed <= 6; ++seed)
        againstToday(seed, seed % 2 ? 8 : 32);
    throughWorld();
    return CHECK_DONE();
}
