// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Host test of gen/gen_lampshadow.hpp: which lamps have a shadow, when a map is drawn again, that a map and the shader mean the same
// place, and how a shader copy is rewritten. `wgsl <in> <out>` rewrites a file of copies' text (server/test/webgpu-genlampshadow.test.ts).
#include "../gen/gen_lampshadow.hpp"
#include "../gen/gen_lights_cluster.hpp"
#include "check.hpp"

#include <fstream>
#include <iterator>
#include <random>

namespace
{
    using namespace omw::gen;

    LightNow lamp(int id, float x, float bright = 1, float reach = 500)
    {
        LightNow l;
        l.id = id;
        l.position[0] = x;
        l.position[2] = 200;
        l.radius = reach;
        l.diffuse[0] = l.diffuse[1] = l.diffuse[2] = bright;
        return l;
    }
    int held(const LampPicker& p)
    {
        int n = 0;
        for (const ShadowLamp& s : p.lamps())
            n += !s.free();
        return n;
    }
    void drawAll(LampPicker& p)
    {
        for (ShadowLamp& s : p.lamps())
            if (!s.free())
                s.drawn = true, s.stale = false;
    }

    void picker()
    {
        const double eye[3] = { 0, 0, 120 };
        LampPicker p(2);
        std::vector<LightNow> now{ lamp(1, 100), lamp(2, -300), lamp(3, 900) };
        const auto frames = [&](int n, bool wanted = true) {
            float most = 0; // the largest step a shadow makes in one frame
            for (int i = 0; i < n; ++i)
            {
                std::vector<std::pair<int, float>> before;
                for (const ShadowLamp& s : p.lamps())
                    before.push_back({ s.id, s.weight });
                p.update(now, eye, 0.02, wanted);
                for (std::size_t k = 0; k < before.size(); ++k)
                    if (p.lamps()[k].id == before[k].first)
                        most = std::max(most, std::abs(p.lamps()[k].weight - before[k].second));
                    else
                        most = std::max(most, before[k].second);
                drawAll(p);
            }
            return most;
        };
        frames(20);
        CHECK(held(p) == 0); // not still for half a second yet
        frames(10);
        CHECK(held(p) == 2 && p.find(1) >= 0 && p.find(2) >= 0 && p.find(3) == -1);
        CHECK(p.lamps()[0].weight < 0.2f);
        CHECK(frames(60) <= 0.034f);
        CHECK(p.lamps()[0].weight == 1.f && p.lamps()[1].weight == 1.f);

        // A lamp whose map is not drawn shows nothing, however long it takes.
        LampPicker waits(1);
        for (int i = 0; i < 100; ++i)
            waits.update(now, eye, 0.02, true);
        CHECK(held(waits) == 1 && waits.lamps()[0].weight == 0.f && waits.lamps()[0].stale);

        // Flicker chooses nobody: the third is as bright as the second at its best, and the second goes nearly dark now and then.
        std::vector<LightNow> flicker{ lamp(1, 100), lamp(2, -400), lamp(3, 420) };
        now = flicker;
        for (int i = 0; i < 300; ++i)
        {
            now[1].diffuse[0] = now[1].diffuse[1] = now[1].diffuse[2] = i % 2 ? 1.f : 0.2f;
            frames(1);
        }
        CHECK(p.find(2) >= 0 && p.find(3) == -1 && p.lamps()[1].weight == 1.f);

        // Clearly better, but only for a moment: nothing happens. For a second: the old one fades out, then the new one in, no jump.
        now = { lamp(1, 100), lamp(2, -400), lamp(3, 420) };
        now[2].diffuse[1] = 5;
        frames(40);
        CHECK(p.find(2) >= 0 && !p.lamps()[1].leaving);
        CHECK(frames(100) <= 0.034f);
        CHECK(p.find(2) == -1 && p.find(3) >= 0 && p.find(1) >= 0);
        CHECK(frames(100) <= 0.034f && p.lamps()[1].weight == 1.f);

        // Carried: no shadow from the frame on in which it moves. Out: gone with its light.
        now[0].position[0] += 1;
        frames(1);
        CHECK(p.find(1) == -1);
        for (int i = 0; i < 100; ++i)
        {
            now[0].position[0] += 1;
            frames(1);
            CHECK(p.find(1) == -1);
        }
        now.pop_back();
        frames(1);
        CHECK(p.find(3) == -1);

        // Outdoors all fade.
        now = { lamp(1, 100), lamp(2, -300) };
        frames(100);
        CHECK(held(p) == 2);
        CHECK(frames(40, false) <= 0.034f && held(p) == 0);

        // A light that takes light away, one without a lamp, one that is off, one far off.
        now = { lamp(1, 100), lamp(2, 100), lamp(3, 100, 0), lamp(4, 4000), lamp(5, 100, 0), lamp(6, 100) };
        now[0].flags = Light_Negative;
        now[1].flags = Light_NoModel;
        for (int i : { 4, 5 }) // OT3-1249: it takes a share of the room's light, as gen_frame_osg.cpp marks it; its colour does not matter
        {
            now[i].flags = Light_Negative;
            std::fill(std::begin(now[i].ambient), std::end(now[i].ambient), -0.85f);
        }
        frames(100);
        CHECK(held(p) == 0);

        // A loading screen of ten seconds is one short step.
        LampPicker q(4);
        now = { lamp(1, 100) };
        for (int i = 0; i < 40; ++i)
            q.update(now, eye, 0.02, true), drawAll(q);
        const float at = q.lamps()[0].weight;
        q.update(now, eye, 10, true);
        CHECK(at < 0.7f && q.lamps()[0].weight - at < 0.17f);
        CHECK(LampPicker(9).lamps().size() == kMaxShadowLamps && LampPicker(0).lamps().empty());
    }

    WorldChanges::Enter thing(std::uint32_t slot, double x, double z, float size = 20, std::uint32_t flags = Group_CastsLamp)
    {
        WorldChanges::Enter e;
        e.handle.slot = slot;
        e.handle.serial = 1;
        e.group.origin[0] = x;
        e.group.origin[2] = z;
        e.group.flags = flags;
        for (int i = 0; i < 3; ++i)
            e.group.bounds.min[i] = -size, e.group.bounds.max[i] = size;
        e.group.sphere = { 0, 0, 0, size * 1.7320508f };
        e.group.parts.resize(1);
        e.group.parts[0].material.slot = 7;
        return e;
    }

    void casters()
    {
        const auto solid = [](const MaterialHandle& m) { return m.slot != 8; };
        std::vector<ShadowLamp> lamps(2);
        lamps[0].id = 5;
        lamps[0].position[2] = 200;
        lamps[0].reach = 300;
        LampCasters c;
        WorldChanges w;
        w.entered = { thing(0, 50, 20), thing(1, 0, 200), thing(2, 0, 400), thing(3, 900, 20), thing(4, 20, 20, 20, Group_CastsSun), thing(5, 30, 20),
            thing(6, 0, 150, 45) };
        w.entered[5].group.parts[0].material.slot = 8; // holes
        c.apply(w, solid);
        c.mark(lamps);
        CHECK(lamps[0].stale && !lamps[1].stale);
        std::vector<std::uint32_t> round;
        c.round(lamps[0], round);
        // 1 is the lamp's own body, 2 hangs above it, 3 is out of its light, 4 is a wall. 6, right under it, is a table.
        CHECK((round == std::vector<std::uint32_t>{ 6, 0 }));
        CHECK((c.at(0).parts == std::vector<std::uint32_t>{ 0 }));

        const auto after = [&](const WorldChanges& changes) {
            lamps[0].stale = false;
            c.apply(changes, solid);
            c.mark(lamps);
            return lamps[0].stale;
        };
        CHECK(!after({}));
        Move m;
        m.group.slot = 3;
        m.group.serial = 1;
        m.origin[0] = 1000;
        const float unit[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 };
        std::copy(unit, unit + 9, m.rotationScale);
        w = {};
        w.moved = { m };
        CHECK(!after(w)); // out of its light before and after
        w.moved[0].origin[0] = 100;
        CHECK(after(w)); // into it
        w.moved[0].origin[0] = 1000;
        CHECK(after(w)); // out of it
        w.moved[0].group = {};
        w.moved[0].group.slot = 0;
        w.moved[0].group.serial = 9;
        CHECK(!after(w)); // of one that is no more
        w = {};
        GroupHandle h;
        h.slot = 4;
        h.serial = 1;
        w.left = { h };
        CHECK(!after(w)); // a wall
        w.left[0].slot = 0;
        CHECK(after(w));
        c.round(lamps[0], round);
        CHECK((round == std::vector<std::uint32_t>{ 6 }));
        w = {};
        w.everythingLeft = true;
        CHECK(after(w));
        c.round(lamps[0], round);
        CHECK(round.empty());

        // Turned and scaled: the body test and the sphere follow.
        WorldChanges::Enter big = thing(0, 0, 0);
        const float turned[9] = { 0, 3, 0, -3, 0, 0, 0, 0, 3 };
        std::copy(turned, turned + 9, big.group.rotationScale);
        big.group.bounds.min[2] = 0;
        big.group.bounds.max[2] = 70; // 210 in the world: the lamp at 200 is inside
        big.group.sphere = { 0, 10, 0, 5 };
        w = {};
        w.entered = { big };
        CHECK(after(w));
        CHECK(std::abs(c.at(0).centre[0] + 30) < 1e-9 && std::abs(c.at(0).radius - 15) < 1e-9);
        c.round(lamps[0], round);
        CHECK(round.empty());
        lamps[0].position[2] = 220;
        c.round(lamps[0], round);
        CHECK(round.size() == 1);
    }

    // The map draws a point where the shader looks for it, and what lies behind it from the lamp is in its shadow.
    void sameplace()
    {
        std::mt19937 random(3);
        const auto any = [&](double a, double b) { return std::uniform_real_distribution<double>(a, b)(random); };
        for (int n = 0; n < 2000; ++n)
        {
            LightNow l = lamp(1, float(any(-3e4, 3e4)), 1, float(any(150, 900)));
            LampPicker p(1);
            const double eye[3] = { l.position[0], l.position[1], l.position[2] };
            for (int i = 0; i < 80; ++i)
                p.update({ l }, eye, 0.02, true), drawAll(p);
            const ShadowLamp& s = p.lamps()[0];

            // any turned view
            const double yaw = any(-3, 3), pitch = any(-1.5, 1.5), cy = std::cos(yaw), sy = std::sin(yaw), cp = std::cos(pitch), sp = std::sin(pitch);
            const double right[3] = { cy, sy, 0 }, ahead[3] = { -sy * cp, cy * cp, sp }, up[3] = { sy * sp, -cy * sp, cp };
            double view[16] = {};
            for (int r = 0; r < 3; ++r)
                view[r * 4] = right[r], view[r * 4 + 1] = up[r], view[r * 4 + 2] = -ahead[r];
            for (int c = 0; c < 3; ++c)
                view[12 + c] = -(eye[0] * view[c] + eye[1] * view[4 + c] + eye[2] * view[8 + c]) + any(-50, 50);
            view[15] = 1;
            GpuLampShadows block;
            lampShadowBlock(view, p, block);
            CHECK(block.lamp[0][0] == s.weight && s.weight > 0);

            // a corner of a turned and scaled shape, somewhere under the lamp
            const double size = any(0.5, 2), turn = any(-3, 3);
            const float axes[9] = { float(size * std::cos(turn)), float(size * std::sin(turn)), 0, float(-size * std::sin(turn)), float(size * std::cos(turn)), 0, 0, 0, float(size) };
            const double below = any(20, s.reach * 0.6), side = below * any(0, 3), round = any(-3, 3);
            const double at[3] = { s.position[0] + side * std::cos(round), s.position[1] + side * std::sin(round), s.position[2] - below };
            const float corner[3] = { float(any(-20, 20)), float(any(-20, 20)), float(any(-20, 20)) };
            double origin[3];
            for (int i = 0; i < 3; ++i)
                origin[i] = at[i] - (double(axes[i]) * corner[0] + double(axes[3 + i]) * corner[1] + double(axes[6 + i]) * corner[2]);
            double m[16], clip[4];
            lampWorldToClip(s.position, s.reach, m);
            for (int i = 0; i < 4; ++i)
            {
                clip[i] = m[12 + i];
                for (int r = 0; r < 3; ++r)
                    clip[i] += (origin[r] + double(axes[r]) * corner[0] + double(axes[3 + r]) * corner[1] + double(axes[6 + r]) * corner[2]) * m[r * 4 + i];
            }
            const double x = clip[0] / clip[3], y = clip[1] / clip[3], z = clip[2] / clip[3];
            CHECK(std::abs(clip[3] - below) < 1e-6 && z > 0 && z < 1);

            // what the shader makes of a point `on` times as far from the lamp
            const auto shader = [&](double on, double (&out)[3]) {
                double away[3] = {};
                for (int c = 0; c < 3; ++c)
                    for (int r = 0; r < 3; ++r)
                        away[c] += (at[r] - s.position[r]) * on * view[r * 4 + c];
                double w[3] = {};
                for (int r = 0; r < 3; ++r)
                    for (int c = 0; c < 3; ++c)
                        w[r] += block.toWorld[r][c] * away[c];
                const double deep = -w[2];
                out[0] = w[0] / (deep * 3.7320508);
                out[1] = w[1] / (deep * 3.7320508);
                out[2] = block.lamp[0][1] + block.lamp[0][2] / std::max(deep * 0.99 - 0.5, 4.0);
            };
            double itself[3], behind[3];
            shader(1, itself);
            shader(1.1, behind);
            const double texel = 2.0 / kLampMapSize;
            CHECK(std::abs(itself[0] - x) < texel / 10 && std::abs(itself[1] - y) < texel / 10);
            CHECK(std::abs(behind[0] - x) < texel / 10 && std::abs(behind[1] - y) < texel / 10);
            CHECK(itself[2] < z); // not in its own shadow
            CHECK(behind[2] > z); // but what is behind it is
        }
        // Near plane and end of the light are 0 and 1.
        const LampDepth d = lampDepth(400);
        CHECK_NEAR(d.a + d.b / kLampNear, 0, 1e-12);
        CHECK_NEAR(d.a + d.b / 400, 1, 1e-12);
    }

    const std::string kCopy = "struct GenGroupLights {\ncount: u32,\npairs: array<u32, 16>,\n}\n@group(0) @binding(4) \nvar<storage, read> gen_groupLights: "
                              "array<GenGroupLights>;\nvar<private> gen_group: u32;\nfn gen_light(i: i32) -> u32 {\nlet pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\n"
                              "return (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\n}\nfn clusterFade_u0028_vf3_u003b_f1_u003b(viewPos_1: ptr<function, vec3<f32>>, radius: "
                              "ptr<function, f32>) -> f32 {\nreturn 1f;\n}\nfn sum() {\nvar i: i32;\ni = 0i;\nloop {\nlet _e1 = i;\nlet _e2 = "
                              "i32(gen_groupLights[gen_group].count);\nif (_e1 < _e2) {\nlet _e3 = gen_lights[gen_light(_e1)].column;\ncontinue;\n} else {\nbreak;\n}\n}\n}\n"
                              "@fragment \nfn main(@location(0) passViewPos: vec3<f32>, @location(15) @interpolate(flat) gen_g: u32) -> FragmentOutput {\ngen_group = gen_g;\nsum();\n}\n";

    std::string swapped(std::string s, const std::string& a, const std::string& b)
    {
        const std::size_t at = s.find(a);
        CHECK(at != std::string::npos);
        return s.replace(at, a.size(), b);
    }
    void shader()
    {
        std::string cells, out, error;
        const std::string shade = "return gen_lampShadow((*viewPos_1));\n}\n";
        CHECK(lampShadowWgsl(kCopy, out, error));
        CHECK(out.find(shade) != std::string::npos && out.find("var<private> gen_lamp: u32;") != std::string::npos);
        CHECK(out.find("gen_lamp = (pair") != std::string::npos && out.find("return 1f;\n}\nfn sum") == std::string::npos);
        CHECK(lampCellsWgsl(kCopy, cells, error) && lampShadowWgsl(cells, out, error));
        CHECK(out.find(shade) != std::string::npos);
        const std::string own = "var<private> gen_lamp: u32;";
        CHECK(out.find(own) != std::string::npos && out.find(own, out.find(own) + 1) == std::string::npos);
        // the other order of the two functions
        std::string turned = swapped(kCopy, "return 1f;\n}\n", "return 1f;\n}\nfn gen_light(i: i32) -> u32 {\nlet pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\n"
                                                             "return (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\n}\n");
        turned = swapped(turned, "fn gen_light(i: i32) -> u32 {\nlet pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\nreturn (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\n}\n", "");
        CHECK(lampShadowWgsl(turned, out, error) && out.find(shade) != std::string::npos && out.find("gen_lamp = (pair") > out.find(shade));

        CHECK(lampShadowWgsl("fn main() {\n}\n", out, error) && out == "fn main() {\n}\n");
        for (const auto& [a, b] : { std::pair<std::string, std::string>{ "return 1f;", "return 0.5f;" }, { "fn clusterFade_", "fn otherFade_" },
                 { "& 0xffffu", "& 0x7fffu" }, { "(viewPos_1: ptr<function, vec3<f32>>, radius: ptr<function, f32>)", "(radius: ptr<function, f32>, viewPos_1: ptr<function, vec3<f32>>)" } })
        {
            error.clear();
            CHECK(!lampShadowWgsl(swapped(kCopy, a, b), out, error) && out.empty() && !error.empty());
        }
    }

    int rewrite(const char* from, const char* to)
    {
        std::ifstream in(from, std::ios::binary);
        const std::string source{ std::istreambuf_iterator<char>(in), {} };
        std::string cells, list, cell, error;
        if (!lampShadowWgsl(source, list, error) || !lampCellsWgsl(source, cells, error) || !lampShadowWgsl(cells, cell, error))
        {
            std::printf("%s\n", error.c_str());
            return 1;
        }
        std::ofstream(std::string(to) + ".list.wgsl", std::ios::binary) << list;
        std::ofstream(std::string(to) + ".cell.wgsl", std::ios::binary) << cell;
        return 0;
    }
}

int main(int argc, char** argv)
{
    if (argc == 4 && std::string(argv[1]) == "wgsl")
        return rewrite(argv[2], argv[3]);
    picker();
    casters();
    sameplace();
    shader();
    std::printf("%d checks, %d failed\n", omwcheck::passes() + omwcheck::failures(), omwcheck::failures());
    return omwcheck::failures() ? 1 : 0;
}
