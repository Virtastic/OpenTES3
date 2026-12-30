// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 1: matrices, frame blocks and lights of a frame (gen/gen_frame.hpp).
#include "../gen/gen_frame.hpp"
#include "check.hpp"

using namespace omw::gen;

namespace
{
    // A camera at `eye`, turned by `a` round z and looking along +y, as OSG's lookAt gives it.
    void view(double a, const double (&eye)[3], double (&m)[16])
    {
        const double c = std::cos(a), s = std::sin(a);
        const double r[16] = { c, 0, s, 0, s, 0, -c, 0, 0, 1, 0, 0, 0, 0, 0, 1 };
        std::copy(r, r + 16, m);
        for (int i = 0; i < 3; ++i)
            m[12 + i] = -(eye[0] * m[i] + eye[1] * m[4 + i] + eye[2] * m[8 + i]);
    }
    bool near(double a, double b, double by = 1e-4) { return std::abs(a - b) <= by * std::max(1.0, std::abs(b)); }

    void matrices()
    {
        double v[16];
        view(0.7, { -20000, -15000, 900 }, v);
        // A door: turned round z, twice as big in one direction.
        const double at[3] = { -20480, -15360, 512 };
        const double c = std::cos(1.1), s = std::sin(1.1);
        const float axes[9] = { float(2 * c), float(2 * s), 0, float(-s), float(c), 0, 0, 0, 1 };
        GpuGroupMatrices g{};
        g.normal[3] = 9;
        groupMatrices(v, at, axes, g);
        // A corner goes the same way as through the world.
        const double p[3] = { 30, -12, 64 };
        double w[3], e[3];
        for (int i = 0; i < 3; ++i)
            w[i] = at[i] + axes[i] * p[0] + axes[3 + i] * p[1] + axes[6 + i] * p[2];
        for (int i = 0; i < 3; ++i)
            e[i] = v[i] * w[0] + v[4 + i] * w[1] + v[8 + i] * w[2] + v[12 + i];
        for (int i = 0; i < 3; ++i)
            CHECK(near(g.modelView[i] * p[0] + g.modelView[4 + i] * p[1] + g.modelView[8 + i] * p[2] + g.modelView[12 + i], e[i], 1e-3));
        // The normal of a face stays at right angles to its edges, however the thing is stretched.
        const double n[3] = { 0.6, 0.8, 0 }, along[3] = { -0.8, 0.6, 0 };
        double nv[3], tv[3];
        for (int i = 0; i < 3; ++i)
        {
            nv[i] = g.normal[i] * n[0] + g.normal[4 + i] * n[1] + g.normal[8 + i] * n[2];
            tv[i] = g.modelView[i] * along[0] + g.modelView[4 + i] * along[1] + g.modelView[8 + i] * along[2];
        }
        CHECK(std::abs(nv[0] * tv[0] + nv[1] * tv[1] + nv[2] * tv[2]) < 1e-6);
        CHECK(g.normal[3] == 0 && g.normal[7] == 0 && g.normal[11] == 0);
        // A chunk stands straight: the view's own turn, untouched.
        const float unit[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 };
        groupMatrices(v, at, unit, g);
        for (int i = 0; i < 12; ++i)
            CHECK(g.modelView[i] == static_cast<float>(v[i]));
    }

    void blocks()
    {
        std::uint32_t next = 0;
        for (const FrameMember& m : kFrameMembers) // no hole, none twice
        {
            CHECK(m.offset == next);
            next += m.count;
        }
        CHECK(next == kFrameFloats);
        float block[kFrameFloats];
        std::fill(std::begin(block), std::end(block), 7.f);
        const float fog[4] = { 0.1f, 0.2f, 0.3f, 1 }, far[2] = { 6666, 1 };
        fillFrame(kFrameMembers, block, kFrameFloats, [&](std::string_view name, const float*& values, std::size_t& count) {
            values = name == "osg_Fog_color" ? fog : name == "far" ? far : nullptr;
            count = name == "far" ? 2 : 4; // more than it asked for is not taken
            return values != nullptr;
        });
        CHECK(block[96] == 0.1f && block[99] == 1 && block[114] == 6666);
        CHECK(block[115] == 0 && block[0] == 0 && block[127] == 0); // no answer: 0
    }

    LightNow lamp(int id, float x, float radius = 256)
    {
        LightNow l;
        l.id = id;
        l.position[0] = x;
        l.radius = radius;
        l.diffuse[0] = 1;
        return l;
    }

    void lights()
    {
        double v[16];
        view(0, { 0, 0, 0 }, v);
        FrameLights f;
        f.set(v, { lamp(5, 100), lamp(9, 200), lamp(2, 300) });
        CHECK(f.gpu().size() == 3 && f.reach().size() == 3 && f.dropped() == 0);
        const std::uint32_t nine = f.reach()[1].slot, two = f.reach()[2].slot;
        CHECK(f.gpu()[nine].id == 9 && f.gpu()[nine].position[0] == 200 && f.gpu()[nine].radius == 256);
        CHECK(f.gpu()[nine].shadowSlot == -1 && f.gpu()[nine].steady == 1);
        f.shadowSlots([](std::int32_t id) { return id == 9 ? 2 : -1; }); // OT3-2576
        for (const LightReach& r : f.reach())
            CHECK(f.gpu()[r.slot].shadowSlot == (r.id == 9 ? 2 : -1));
        // One goes out: the others stay where they are, its place is empty.
        f.set(v, { lamp(2, 300), lamp(9, 210) });
        CHECK(f.reach()[0].slot == two && f.reach()[1].slot == nine && f.gpu()[nine].position[0] == 210);
        CHECK(f.gpu()[0].radius == 0 && f.gpu()[0].id == 0);
        // A new one takes it.
        f.set(v, { lamp(2, 300), lamp(9, 210), lamp(77, 1) });
        CHECK(f.reach()[2].slot == 0 && f.gpu()[0].id == 77 && f.gpu().size() == 3);
        f.set(v, {});
        CHECK(f.gpu().empty() && f.reach().empty());
        // Too many: the nearest are kept, and it is said.
        std::vector<LightNow> many;
        for (int i = 0; i < 600; ++i)
            many.push_back(lamp(i, float((i * 37) % 600) * 10));
        f.set(v, many);
        CHECK(f.gpu().size() == kMaxLights && f.dropped() == 88);
        for (const LightReach& r : f.reach())
            CHECK(r.x < 5120);
    }

    void store()
    {
        double v[16];
        view(0, { 0, 0, 0 }, v);
        GroupStore s;
        WorldChanges c;
        c.entered.resize(2);
        c.entered[0].handle.slot = 3;
        c.entered[0].group.origin[0] = 100;
        c.entered[1].handle.slot = 1;
        s.apply(c);
        CHECK(s.size() == 4);
        GroupStore::Range r = s.takeLists();
        CHECK(r.from == 1 && r.to == 4 && s.takeLists().empty());
        struct Write
        {
            std::uint32_t slot;
            GpuGroupLights list;
        };
        Write w{ 3, {} };
        w.list.count = 2;
        s.lists(std::vector<Write>{ w, { 99, {} } }); // one it was never told of is left out
        r = s.takeLists();
        CHECK(r.from == 3 && r.to == 4 && s.listData()[3].count == 2);
        // Slot 2 holds nobody, 7 is unknown.
        r = s.matrices(v, { 2, 3, 7 });
        CHECK(r.from == 3 && r.to == 4 && s.matrixData()[3].modelView[12] == 100);
        CHECK(s.matrices(v, {}).empty());
        c = {};
        c.moved.resize(1);
        c.moved[0].group.slot = 3;
        c.moved[0].origin[0] = 50;
        const float unit[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 };
        std::copy(unit, unit + 9, c.moved[0].rotationScale);
        s.apply(c);
        s.matrices(v, { 3 });
        CHECK(s.matrixData()[3].modelView[12] == 50);
        // Gone, and somebody else in the same slot: not the lights of the one before.
        c = {};
        c.left.push_back({});
        c.left[0].slot = 3;
        s.apply(c);
        CHECK(s.matrices(v, { 3 }).empty());
        c = {};
        c.entered.resize(1);
        c.entered[0].handle.slot = 3;
        s.apply(c);
        CHECK(s.listData()[3].count == 0 && s.takeLists().from == 3);
        c = {};
        c.everythingLeft = true;
        s.apply(c);
        CHECK(s.matrices(v, { 1, 3 }).empty());
    }
}

int main()
{
    store();
    matrices();
    blocks();
    lights();
    return CHECK_DONE();
}
