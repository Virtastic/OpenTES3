// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2576: depth-only views of the new path (gen/gen_depth.hpp), and the view test for them (gen/gen_cull.hpp).
#include "../gen/gen_depth.hpp"
#include "../scene_logic.cpp"
#include "check.hpp"

#include <random>

using namespace omw::gen;

namespace
{
    struct Rng
    {
        std::mt19937 gen{ 20261224 };
        double in(double a, double b) { return a + (b - a) * (gen() / 4294967296.0); }
    };

    // A camera of the sun: looks along -z of its own space, `half` wide, from `n` to `f` in front of it.
    struct Sun
    {
        double view[16] = {}, projection[16] = {};
        double right[3], up[3], back[3], eye[3];
        double half, n, f;
        Sun(Rng& r, double halfWidth, double nearest, double farthest)
            : half(halfWidth)
            , n(nearest)
            , f(farthest)
        {
            const double a = r.in(0, 6.28), e = r.in(0.4, 1.5);
            back[0] = std::cos(a) * std::cos(e), back[1] = std::sin(a) * std::cos(e), back[2] = std::sin(e);
            const double flat = std::hypot(back[0], back[1]);
            right[0] = -back[1] / flat, right[1] = back[0] / flat, right[2] = 0;
            up[0] = back[1] * right[2] - back[2] * right[1];
            up[1] = back[2] * right[0] - back[0] * right[2];
            up[2] = back[0] * right[1] - back[1] * right[0];
            for (double& v : eye)
                v = r.in(-90000, 90000);
            for (int i = 0; i < 3; ++i)
            {
                view[i * 4] = right[i], view[i * 4 + 1] = up[i], view[i * 4 + 2] = back[i];
                view[12] -= eye[i] * right[i], view[13] -= eye[i] * up[i], view[14] -= eye[i] * back[i];
            }
            view[15] = 1;
            projection[0] = projection[5] = 1 / half;
            projection[10] = -2 / (f - n), projection[14] = -(f + n) / (f - n), projection[15] = 1;
        }
        // Where a place of the world lands in a map: x and y from -1 to 1 with GL's row order (y down in WebGPU's clip space), z from 0 to 1.
        void lands(const double* p, double* out) const
        {
            double d[3] = { p[0] - eye[0], p[1] - eye[1], p[2] - eye[2] };
            out[0] = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / half;
            out[1] = -(d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / half;
            out[2] = (-(d[0] * back[0] + d[1] * back[1] + d[2] * back[2]) - n) / (f - n);
        }
        std::vector<Plane> sides() const // four, inward
        {
            std::vector<Plane> out;
            for (int i = 0; i < 4; ++i)
            {
                const double* axis = i < 2 ? right : up;
                const double s = i % 2 ? -1 : 1;
                out.push_back({ s * axis[0], s * axis[1], s * axis[2],
                    half - s * (eye[0] * axis[0] + eye[1] * axis[1] + eye[2] * axis[2]) });
            }
            return out;
        }
    };

    WorldChanges::Enter group(std::uint32_t slot, const double* at, double size, std::uint32_t flags)
    {
        WorldChanges::Enter e;
        e.handle.slot = slot;
        e.handle.serial = 1;
        std::copy(at, at + 3, e.group.origin);
        e.group.flags = flags;
        const float s = static_cast<float>(size);
        e.group.bounds = { { -s, -s, -s }, { s, s, s } };
        e.group.sphere = { 0, 0, 0, s * 1.74f };
        e.group.parts.resize(1);
        e.group.parts[0].mesh.bounds = e.group.bounds;
        return e;
    }

    // A shape's corner through the matrix that the card gets lands where the light really sees it.
    void places()
    {
        Rng r;
        DepthShape shape;
        shape.depth = OmwWgpu::TexFormat::Depth32Float;
        for (int turn = 0; turn < 200; ++turn)
        {
            const Sun sun(r, r.in(300, 6000), r.in(-2000, 0), r.in(5000, 20000));
            double clip[16];
            depthWorldToClip(sun.view, sun.projection, shape, clip);
            WorldChanges c;
            double at[3];
            for (int i = 0; i < 3; ++i)
                at[i] = sun.eye[i] + r.in(-3000, 3000);
            c.entered.push_back(group(5, at, 100, Group_CastsSun));
            Group& g = c.entered[0].group;
            const double turnBy = r.in(0, 6.28), size = r.in(0.5, 3);
            const float axes[9] = { float(std::cos(turnBy) * size), float(std::sin(turnBy) * size), 0, float(-std::sin(turnBy) * size),
                float(std::cos(turnBy) * size), 0, 0, 0, float(size) };
            std::copy(axes, axes + 9, g.rotationScale);
            ViewTest test;
            test.apply(c);
            DepthViews views;
            views.newFrame();
            CHECK(views.add(clip, { { 5, 0 } }, test) == 0 && views.matrices().size() == 1);
            const float p[3] = { float(r.in(-100, 100)), float(r.in(-100, 100)), float(r.in(-100, 100)) };
            double world[3], want[3];
            for (int i = 0; i < 3; ++i)
                world[i] = at[i] + p[0] * axes[i] + p[1] * axes[3 + i] + p[2] * axes[6 + i];
            sun.lands(world, want);
            // as the shader multiplies: columns, in float
            const auto& m = views.matrices()[0];
            float got[4];
            for (int i = 0; i < 4; ++i)
                got[i] = m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i];
            // a twentieth of a texel of a map of 4096, though the place is 90000 units from the world's middle
            CHECK_NEAR(got[0], want[0], 2.0 / 4096 / 20);
            CHECK_NEAR(got[1], want[1], 2.0 / 4096 / 20);
            CHECK_NEAR(got[2], want[2], 1e-5);
            CHECK(got[3] == 1.f);
        }
    }

    void lists()
    {
        WorldChanges c;
        const double at[3] = {};
        for (std::uint32_t slot : { 2u, 4u })
            c.entered.push_back(group(slot, at, 1, 0));
        c.entered[1].group.parts.resize(3);
        ViewTest test;
        test.apply(c);
        const double one[16] = { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 };
        DepthViews views;
        for (int frame = 0; frame < 2; ++frame)
        {
            views.newFrame();
            // 3 is not in: nothing of it, and nobody else's matrix moves
            CHECK(views.add(one, { { 2, 0 }, { 3, 0 }, { 4, 0 }, { 4, 2 } }, test) == 0);
            CHECK(views.add(one, {}, test) == 1);
            CHECK(views.add(one, { { 4, 1 } }, test) == 2);
            CHECK(views.views() == 3 && views.matrices().size() == 3);
            CHECK(views.end(0) - views.begin(0) == 3 && views.end(1) == views.begin(1) && views.end(2) - views.begin(2) == 1);
            CHECK(views.begin(0)[0] == (DepthViews::Draw{ 2, 0, 0 }) && views.begin(0)[1] == (DepthViews::Draw{ 4, 0, 1 }));
            CHECK(views.begin(0)[2] == (DepthViews::Draw{ 4, 2, 1 }) && views.begin(2)[0] == (DepthViews::Draw{ 4, 1, 2 }));
        }
    }

    // What a map gets: everything in its square, on the light's side however far, and only what casts from the sun.
    void casters()
    {
        Rng r;
        int in = 0, behind = 0, out = 0;
        for (int turn = 0; turn < 40; ++turn)
        {
            const Sun sun(r, 1000, 0, 8000);
            WorldChanges c;
            std::vector<std::array<double, 3>> where;
            for (std::uint32_t slot = 0; slot < 60; ++slot)
            {
                double at[3];
                for (int i = 0; i < 3; ++i)
                    at[i] = sun.eye[i] + r.in(-2500, 2500);
                where.push_back({ at[0], at[1], at[2] });
                c.entered.push_back(group(slot, at, 1, slot % 10 == 9 ? 0u : std::uint32_t(Group_CastsSun)));
            }
            ViewTest test;
            test.apply(c);
            View v;
            v.kind = ViewKind::Shadow;
            v.wantedFlags = Group_CastsSun;
            std::copy(sun.view, sun.view + 16, v.worldToView);
            std::copy(sun.projection, sun.projection + 16, v.projection);
            for (double(&plane)[4] : v.planes)
                plane[3] = 1;
            const std::vector<Plane> sides = sun.sides();
            GroupsInView seen;
            std::vector<PartInView> parts;
            test.test(v, [](std::uint32_t slot) { return slot != 0; }, seen, &parts, &sides);
            for (std::uint32_t slot = 0; slot < 60; ++slot)
            {
                double p[3];
                sun.lands(where[slot].data(), p);
                const double most = std::max(std::abs(p[0]), std::abs(p[1]));
                if (std::abs(most - 1) < 0.01)
                    continue; // on the edge
                const bool want = slot != 0 && slot % 10 != 9 && most < 1;
                CHECK(std::binary_search(seen.slots.begin(), seen.slots.end(), slot) == want);
                in += want, out += !want, behind += want && p[2] < 0;
            }
            CHECK(parts.size() == seen.slots.size());
            // No planes given: as before. And a list longer than OSG allows takes nothing away.
            GroupsInView all, many;
            test.test(v, [](std::uint32_t) { return true; }, all);
            CHECK(all.slots.size() == 54);
            std::vector<Plane> lots(40, Plane{ 0, 0, 0, 1 });
            test.test(v, [](std::uint32_t) { return true; }, many, nullptr, &lots);
            CHECK(many.slots == all.slots);
        }
        CHECK(in > 100 && out > 100 && behind > 50);
    }

    void state()
    {
        using namespace OmwWgpu;
        DepthShape shape;
        CHECK(shape == DepthShape());
        shape.depth = TexFormat::Depth32Float;
        shape.offsetFactor = 1.1f;
        shape.offsetUnits = 4.f;
        CHECK(shape != DepthShape());
        const PipelineState s = derivePipelineState(depthState(shape), Topology::TriangleList, true, shape.convention());
        CHECK(s.depthWrite && s.depthCompare == CompareFunc::Less && s.cull == CullMode::None && !s.drawsNothing);
        CHECK(s.depthBias == 4 && s.depthBiasSlopeScale == 1.1f);

        const std::vector<std::pair<VertexSlot, std::uint32_t>> slots = { { VertexSlot::Normal, 0 }, { VertexSlot::Position, 0 } };
        std::vector<VertexAttributeDesc> attributes(2);
        attributes[1].format = VertexFormat::Float32x3;
        attributes[1].offset = 12;
        attributes[1].stride = attributes[0].stride = 32;
        DepthKey list, strip;
        CHECK(depthKeyOf(slots, attributes, Topology::TriangleList, IndexFormat::Uint32, list));
        CHECK(list.format == VertexFormat::Float32x3 && list.offset == 12 && list.stride == 32 && list.strip == IndexFormat::Undefined);
        CHECK(depthKeyOf(slots, attributes, Topology::TriangleStrip, IndexFormat::Uint32, strip) && strip.strip == IndexFormat::Uint32);
        CHECK((list < strip) != (strip < list));
        CHECK(!depthKeyOf(slots, attributes, Topology::LineList, IndexFormat::Uint16, list));

        // a leaf: where its texture coordinates lie, the comparison, and its vertex colours only where they stand for the material's
        std::vector<std::pair<VertexSlot, std::uint32_t>> leafSlots = { { VertexSlot::TexCoord, 1 }, { VertexSlot::Position, 0 },
            { VertexSlot::TexCoord, 0 }, { VertexSlot::Color, 0 } };
        std::vector<VertexAttributeDesc> leaf(4);
        for (std::uint32_t i = 0; i < 4; ++i)
            leaf[i].format = i == 3 ? VertexFormat::Unorm8x4 : i == 1 ? VertexFormat::Float32x3 : VertexFormat::Float32x2, leaf[i].offset = i * 12, leaf[i].stride = 48;
        DepthKey plain, tested, other;
        CHECK(depthKeyOf(leafSlots, leaf, Topology::TriangleList, IndexFormat::Uint16, plain) && plain.test == kTestAlways);
        tested = other = plain;
        CHECK(testedKeyOf(leafSlots, leaf, 0x0204, 0, tested) && tested.uvOffset == 24 && tested.colour == VertexFormat::Invalid);
        CHECK((plain < tested) != (tested < plain));
        CHECK(testedKeyOf(leafSlots, leaf, 0x0204, 2, other) && other.colour == VertexFormat::Unorm8x4 && other.colourOffset == 36);
        CHECK((other < tested) != (tested < other));
        CHECK(!testedKeyOf(leafSlots, leaf, 0x0200, 0, other = plain)); // nothing passes: today's shadow pass leaves it out
        leaf[3].buffer = PerDrawBuffer; // one colour for the whole shape
        CHECK(!testedKeyOf(leafSlots, leaf, 0x0204, 2, other = plain) && testedKeyOf(leafSlots, leaf, 0x0204, 0, other = plain));
        leafSlots[2].second = 2;
        CHECK(!testedKeyOf(leafSlots, leaf, 0x0204, 0, other = plain));
        CHECK(!depthKeyOf({ { VertexSlot::Normal, 0 } }, attributes, Topology::TriangleList, IndexFormat::Uint16, list));
    }

    void ready()
    {
        DepthReady ready;
        const auto everybody = [](std::uint32_t) { return true; };
        CHECK(ready.all(everybody));
        WorldChanges c;
        const double at[3] = {};
        c.entered = { group(1, at, 1, 0), group(2, at, 1, 0) };
        ready.apply(c);
        CHECK(!ready.all(everybody) && ready.all([](std::uint32_t slot) { return slot > 2; }));
        const auto say = [&](std::uint32_t slot, Readiness state) {
            Answer a;
            a.group.slot = slot;
            a.group.serial = 1;
            a.state = state;
            ready.tell({ a });
        };
        say(1, Readiness::Ready);
        CHECK(!ready.all(everybody));
        say(2, Readiness::Ready);
        CHECK(ready.all(everybody));
        say(1, Readiness::Waiting); // its shape was uploaded again
        CHECK(!ready.all(everybody));
        WorldChanges gone;
        gone.left.push_back(c.entered[0].handle);
        ready.apply(gone);
        CHECK(ready.all(everybody));
        say(2, Readiness::Never);
        CHECK(!ready.all(everybody)); // until it is no longer claimed
        WorldChanges all;
        all.everythingLeft = true;
        ready.apply(all);
        CHECK(ready.all(everybody));
    }
}

int main()
{
    places();
    lists();
    casters();
    state();
    ready();
    return CHECK_DONE();
}
