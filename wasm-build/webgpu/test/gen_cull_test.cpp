// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Part cull's view test (gen/gen_cull.hpp) against a plain cull that shares no code with it: it takes the eight corners of
// every box through the whole matrix and looks at them in clip space, over random scenes and views.

#include "../gen/gen_cull.hpp"
#include "check.hpp"

#include <algorithm>
#include <limits>
#include <random>

using namespace omw::gen;

namespace
{
    struct M4
    {
        double m[16] = {};
        double& at(int r, int c) { return m[r * 4 + c]; }
        double at(int r, int c) const { return m[r * 4 + c]; }
    };

    // a first, then b (rows on the left, as OSG)
    M4 mul(const M4& a, const M4& b)
    {
        M4 o;
        for (int r = 0; r < 4; ++r)
            for (int c = 0; c < 4; ++c)
                for (int k = 0; k < 4; ++k)
                    o.at(r, c) += a.at(r, k) * b.at(k, c);
        return o;
    }

    struct Rng
    {
        std::mt19937 gen{ 20261222 };
        double in(double a, double b) { return a + (b - a) * (gen() / 4294967296.0); }
        bool chance(double p) { return in(0, 1) < p; }
    };

    // columns of a rotation from three angles
    void rotation(Rng& r, double (&q)[9])
    {
        const double a = r.in(0, 6.283), b = r.in(-1.5, 1.5), c = r.in(0, 6.283);
        const double ca = std::cos(a), sa = std::sin(a), cb = std::cos(b), sb = std::sin(b), cc = std::cos(c), sc = std::sin(c);
        const double m[9] = { ca * cb, sa * cb, -sb, ca * sb * sc - sa * cc, sa * sb * sc + ca * cc, cb * sc,
            ca * sb * cc + sa * sc, sa * sb * cc - ca * sc, cb * cc };
        std::copy(m, m + 9, q);
    }

    M4 matrixOf(const double* origin, const float* axes)
    {
        M4 o;
        for (int i = 0; i < 3; ++i)
            for (int k = 0; k < 3; ++k)
                o.at(i, k) = axes[i * 3 + k];
        for (int k = 0; k < 3; ++k)
            o.at(3, k) = origin[k];
        o.at(3, 3) = 1;
        return o;
    }

    Box randomBox(Rng& r, double spread, double size)
    {
        Box b;
        for (int i = 0; i < 3; ++i)
        {
            const double c = r.in(-spread, spread), h = r.in(0, size);
            b.min[i] = float(c - h);
            b.max[i] = float(c + h);
        }
        return b;
    }

    Group randomGroup(Rng& r)
    {
        Group g;
        double q[9];
        rotation(r, q);
        const double scale = r.chance(0.5) ? 1 : r.in(0.5, 2);
        for (int i = 0; i < 9; ++i)
            g.rotationScale[i] = float(q[i] * scale);
        for (int i = 0; i < 2; ++i)
            g.origin[i] = 100000 + r.in(-9000, 9000);
        g.origin[2] = r.in(-800, 800);
        g.flags = Group_Lit | (r.chance(0.5) ? Group_CastsSun : 0u);
        const double size = r.chance(0.3) ? 1500 : r.chance(0.5) ? 100 : 8;
        const int n = 1 + int(r.in(0, 6));
        for (int i = 0; i < n; ++i)
        {
            Part p;
            p.mesh.bounds = randomBox(r, size, size);
            for (int k = 0; k < 3; ++k)
            {
                g.bounds.min[k] = i ? std::min(g.bounds.min[k], p.mesh.bounds.min[k]) : p.mesh.bounds.min[k];
                g.bounds.max[k] = i ? std::max(g.bounds.max[k], p.mesh.bounds.max[k]) : p.mesh.bounds.max[k];
            }
            g.parts.push_back(p);
        }
        double rr = 0;
        for (int k = 0; k < 3; ++k)
            rr += std::pow(double(g.bounds.max[k]) - g.bounds.min[k], 2) / 4;
        g.sphere = { (g.bounds.min[0] + g.bounds.max[0]) / 2, (g.bounds.min[1] + g.bounds.max[1]) / 2,
            (g.bounds.min[2] + g.bounds.max[2]) / 2, float(std::sqrt(rr) * 1.0001) };
        return g;
    }

    // Planes from the combined GL matrix; the pass gets a reversed 0..1 depth, which must not matter.
    void finish(View& v, const M4& view, const M4& gl)
    {
        const M4 all = mul(view, gl);
        for (int i = 0; i < 6; ++i)
        {
            double len = 0;
            for (int r = 0; r < 4; ++r)
                v.planes[i][r] = all.at(r, 3) + (i % 2 ? -1 : 1) * all.at(r, i / 2);
            for (int r = 0; r < 3; ++r)
                len += v.planes[i][r] * v.planes[i][r];
            for (int r = 0; r < 4; ++r)
                v.planes[i][r] /= std::sqrt(len);
        }
        M4 pass = gl;
        for (int r = 0; r < 4; ++r)
            pass.at(r, 2) = (gl.at(r, 3) - gl.at(r, 2)) / 2;
        std::copy(view.m, view.m + 16, v.worldToView);
        std::copy(pass.m, pass.m + 16, v.projection);
        v.reversedZ = true;
        v.width = 1920;
        v.height = 1080;
    }

    M4 cameraAt(Rng& r, const double* eye)
    {
        double q[9];
        rotation(r, q);
        M4 view;
        for (int i = 0; i < 3; ++i)
            for (int k = 0; k < 3; ++k)
                view.at(i, k) = q[k * 3 + i];
        for (int k = 0; k < 3; ++k)
            view.at(3, k) = -(eye[0] * view.at(0, k) + eye[1] * view.at(1, k) + eye[2] * view.at(2, k));
        view.at(3, 3) = 1;
        return view;
    }

    M4 perspective(double fovy, double aspect, double zn, double zf)
    {
        M4 p;
        p.at(1, 1) = 1 / std::tan(fovy / 2);
        p.at(0, 0) = p.at(1, 1) / aspect;
        p.at(2, 2) = -(zf + zn) / (zf - zn);
        p.at(2, 3) = -1;
        p.at(3, 2) = -2 * zf * zn / (zf - zn);
        return p;
    }

    M4 ortho(double half, double zn, double zf)
    {
        M4 p;
        p.at(0, 0) = p.at(1, 1) = 1 / half;
        p.at(2, 2) = -2 / (zf - zn);
        p.at(3, 2) = -(zf + zn) / (zf - zn);
        p.at(3, 3) = 1;
        return p;
    }

    struct Plain
    {
        std::vector<PartInView> parts;
        std::vector<std::uint32_t> slots;
        double nearest = std::numeric_limits<double>::infinity(), farthest = -std::numeric_limits<double>::infinity();
        int close = 0; // so near a border that rounding decides: such a view proves nothing about equality
    };

    // `open`: the plane that is left out (-1: none)
    Plain plainCull(const std::vector<Group>& groups, const std::vector<bool>& claimed, const View& v, const M4& view,
        const M4& gl, int open)
    {
        Plain out;
        for (std::uint32_t slot = 0; slot < groups.size(); ++slot)
        {
            const Group& g = groups[slot];
            if (!claimed[slot] || (g.flags & v.wantedFlags) != v.wantedFlags || (g.flags & v.excludedFlags))
                continue;
            const M4 toView = mul(matrixOf(g.origin, g.rotationScale), view), toClip = mul(toView, gl);
            if (v.smallFeaturePixels > 0)
            {
                // the size of the sphere on the screen, straight from the projection of an upright view
                double depth = -toView.at(3, 2), scale = 0;
                const float c[3] = { g.sphere.x, g.sphere.y, g.sphere.z };
                for (int i = 0; i < 3; ++i)
                {
                    depth -= c[i] * toView.at(i, 2);
                    scale += double(g.rotationScale[i]) * g.rotationScale[i];
                }
                const double fx = gl.at(0, 0) * v.width / 2, fy = gl.at(1, 1) * v.height / 2;
                // Pixels a unit at distance 1. OSG adds half the window to the projection's third row before it takes the
                // length, so its pixels are not quite the screen's: 1.3 times as many at 1080p and 60 degrees.
                const double halfW = v.width / 2., halfH = v.height / 2.;
                const double unit = std::sqrt((fx * fx + fy * fy + halfW * halfW + halfH * halfH) / 2);
                const double pixels = g.sphere.r * std::sqrt(scale) * unit * 2 / depth; // across
                if (std::abs(pixels - v.smallFeaturePixels) < 1e-4)
                    ++out.close;
                if (depth > 0 && pixels < v.smallFeaturePixels)
                    continue;
            }
            bool any = false;
            for (std::uint32_t part = 0; part < g.parts.size(); ++part)
            {
                const Box& b = g.parts[part].mesh.bounds;
                double best[6], from = 1e300, to = -1e300;
                std::fill(best, best + 6, -1e300);
                for (int corner = 0; corner < 8; ++corner)
                {
                    const double p[4] = { corner & 1 ? b.max[0] : b.min[0], corner & 2 ? b.max[1] : b.min[1],
                        corner & 4 ? b.max[2] : b.min[2], 1 };
                    double clip[4] = {}, z = 0;
                    for (int r = 0; r < 4; ++r)
                    {
                        z += p[r] * toView.at(r, 2);
                        for (int c = 0; c < 4; ++c)
                            clip[c] += p[r] * toClip.at(r, c);
                    }
                    from = std::min(from, -z);
                    to = std::max(to, -z);
                    for (int i = 0; i < 6; ++i)
                        best[i] = std::max(best[i], clip[3] + (i % 2 ? -1 : 1) * clip[i / 2]);
                }
                bool outside = false;
                for (int i = 0; i < 6; ++i)
                    if (i != open)
                    {
                        outside = outside || best[i] < 0;
                        if (std::abs(best[i]) < 1e-7)
                            ++out.close;
                    }
                if (outside || (to < 0 && v.kind != ViewKind::Shadow))
                    continue;
                any = true;
                out.parts.push_back({ slot, part });
                out.nearest = std::min(out.nearest, from);
                out.farthest = std::max(out.farthest, to);
            }
            if (any)
                out.slots.push_back(slot);
        }
        return out;
    }

    GroupHandle handle(std::uint32_t slot, std::uint32_t serial = 1)
    {
        GroupHandle h;
        h.slot = slot;
        h.serial = serial;
        return h;
    }

    void randomViews()
    {
        Rng r;
        std::size_t seen = 0, all = 0;
        int small = 0, behindSun = 0, close = 0;
        for (int scene = 0; scene < 12; ++scene)
        {
            std::vector<Group> groups;
            std::vector<bool> claimed;
            WorldChanges changes;
            for (std::uint32_t i = 0; i < 300; ++i)
            {
                groups.push_back(randomGroup(r));
                claimed.push_back(r.chance(0.8));
                changes.entered.push_back({ handle(i), groups[i] });
            }
            // some move at once, as people do
            for (std::uint32_t i = 0; i < 300; i += 7)
            {
                Move m;
                m.group = handle(i);
                const Group to = randomGroup(r);
                std::copy(to.origin, to.origin + 3, m.origin);
                std::copy(to.rotationScale, to.rotationScale + 9, m.rotationScale);
                std::copy(to.origin, to.origin + 3, groups[i].origin);
                std::copy(to.rotationScale, to.rotationScale + 9, groups[i].rotationScale);
                changes.moved.push_back(m);
            }
            ViewTest test;
            test.apply(changes);
            const auto takes = [&](std::uint32_t slot) { return bool(claimed[slot]); };
            for (int n = 0; n < 50; ++n)
            {
                View v;
                const double eye[3] = { 100000 + r.in(-6000, 6000), 100000 + r.in(-6000, 6000), r.in(-300, 600) };
                const M4 view = cameraAt(r, eye);
                const bool shadow = n % 5 == 4;
                const M4 gl = shadow ? ortho(r.in(500, 6000), 1, r.in(2000, 9000))
                                     : perspective(r.in(0.5, 1.6), r.in(0.6, 2.4), r.in(1, 5), r.in(3000, 24576));
                finish(v, view, gl);
                int open = -1;
                if (shadow)
                {
                    v.kind = ViewKind::Shadow;
                    v.wantedFlags = Group_CastsSun;
                    open = 4; // the plane towards the sun
                    const double none[4] = { 0, 0, 0, 1 };
                    std::copy(none, none + 4, v.planes[open]);
                }
                else
                {
                    v.kind = n % 5 == 3 ? ViewKind::WaterMirror : ViewKind::Main;
                    v.smallFeaturePixels = v.kind == ViewKind::Main ? 3.f : 30.f;
                    v.excludedFlags = n % 3 ? 0u : std::uint32_t(Group_CastsSun);
                }
                const Plain want = plainCull(groups, claimed, v, view, gl, open);
                GroupsInView got;
                std::vector<PartInView> parts;
                test.test(v, takes, got, &parts);
                seen += parts.size();
                all += 1;
                close += want.close;
                if (want.close)
                    continue;
                CHECK(got.slots == want.slots);
                CHECK(parts == want.parts);
                if (want.parts.empty())
                    CHECK(got.farDepth < got.nearDepth);
                else
                {
                    CHECK_NEAR(got.nearDepth, want.nearest, 1e-6);
                    CHECK_NEAR(got.farDepth, want.farthest, 1e-6);
                }
                // both rules must have had something to do
                View without = v;
                without.smallFeaturePixels = 0;
                GroupsInView more;
                test.test(without, takes, more);
                small += int(more.slots.size() - got.slots.size());
                behindSun += shadow && got.nearDepth < 0;
            }
        }
        CHECK(seen > all * 20);
        CHECK(small > 100);
        CHECK(behindSun > 10);
        CHECK(close < 5);
    }

    // A camera at the origin that looks along +y, far plane at 1000.
    View simpleView()
    {
        M4 view;
        view.at(0, 0) = view.at(2, 1) = view.at(3, 3) = 1;
        view.at(1, 2) = -1;
        View v;
        finish(v, view, perspective(1.0, 16.0 / 9, 1, 1000));
        return v;
    }

    Group oneBox(double y, float half = 10)
    {
        Group g;
        g.origin[1] = y;
        Part p;
        p.mesh.bounds = { { -half, -half, -half }, { half, half, half } };
        g.bounds = p.mesh.bounds;
        g.sphere = { 0, 0, 0, half * 1.7321f };
        g.parts.push_back(p);
        return g;
    }

    void comingAndGoing()
    {
        ViewTest test;
        const View v = simpleView();
        GroupsInView got;
        using Slots = std::vector<std::uint32_t>;
        Slots old; // what the old path draws
        const auto slots = [&] {
            test.test(v, [&](std::uint32_t s) { return std::find(old.begin(), old.end(), s) == old.end(); }, got);
            return got.slots;
        };

        CHECK(slots().empty());
        CHECK(got.farDepth < got.nearDepth);

        WorldChanges in;
        in.entered.push_back({ handle(2), oneBox(100) });
        in.entered.push_back({ handle(0), oneBox(500) });
        test.apply(in);
        CHECK((slots() == Slots{ 0, 2 })); // by slot, not by arrival
        CHECK_NEAR(got.nearDepth, 90, 1e-9);
        CHECK_NEAR(got.farDepth, 510, 1e-9);

        // what the old path draws is not in the list and does not feed the range: it feeds OSG's
        old = { 0 };
        CHECK((slots() == Slots{ 2 }));
        CHECK_NEAR(got.farDepth, 110, 1e-9);
        old = { 0, 2 };
        CHECK(slots().empty());
        CHECK(got.farDepth < got.nearDepth);
        old.clear();

        // an old handle changes nothing
        WorldChanges stale;
        stale.left = { handle(2, 9), handle(50) };
        Move away;
        away.group = handle(0, 9);
        stale.moved.push_back(away);
        test.apply(stale);
        CHECK((slots() == Slots{ 0, 2 }));

        // the slot is used again in the same changes
        WorldChanges swap;
        swap.left = { handle(2) };
        swap.entered.push_back({ handle(2, 2), oneBox(200) });
        test.apply(swap);
        CHECK((slots() == Slots{ 0, 2 }));
        old = { 0 };
        CHECK((slots() == Slots{ 2 }));
        CHECK_NEAR(got.nearDepth, 190, 1e-9);
        old.clear();
        WorldChanges late;
        late.left = { handle(2) }; // the owner before
        test.apply(late);
        CHECK((slots() == Slots{ 0, 2 }));

        WorldChanges gone;
        gone.everythingLeft = true;
        gone.entered.push_back({ handle(1), oneBox(300) });
        test.apply(gone);
        CHECK((slots() == Slots{ 1 }));
    }

    bool all(std::uint32_t) { return true; }

    void edges()
    {
        const View v = simpleView();
        GroupsInView got;
        std::vector<PartInView> parts;

        // across the eye: in, and the near depth is negative, as OSG has it. Beyond the far plane: out.
        {
            ViewTest test;
            WorldChanges in;
            in.entered.push_back({ handle(0), oneBox(0) });
            in.entered.push_back({ handle(1), oneBox(1011) });
            in.entered.push_back({ handle(2), oneBox(1009) });
            test.apply(in);
            test.test(v, all, got);
            CHECK((got.slots == std::vector<std::uint32_t>{ 0, 2 }));
            CHECK_NEAR(got.nearDepth, -10, 1e-9);
            CHECK_NEAR(got.farDepth, 1019, 1e-9);
        }
        // the parts are tested one by one, and an empty box is always in and gives no range
        {
            Group g = oneBox(400);
            Part side = g.parts[0], empty = g.parts[0];
            side.mesh.bounds = { { 2000, -10, -10 }, { 2020, 10, 10 } };
            empty.mesh.bounds = Box();
            g.bounds.max[0] = 2020;
            g.sphere.r = 2100;
            g.parts = { side, g.parts[0], empty };
            Group onlyEmpty = oneBox(-500);
            onlyEmpty.parts[0].mesh.bounds = Box();
            ViewTest test;
            WorldChanges in;
            in.entered.push_back({ handle(0), g });
            in.entered.push_back({ handle(1), onlyEmpty });
            test.apply(in);
            test.test(v, all, got, &parts);
            CHECK((parts == std::vector<PartInView>{ { 0, 1 }, { 0, 2 }, { 1, 0 } }));
            CHECK((got.slots == std::vector<std::uint32_t>{ 0, 1 }));
            CHECK_NEAR(got.nearDepth, 390, 1e-9);
            CHECK_NEAR(got.farDepth, 410, 1e-9);
        }
        // small features go by the group's sphere, whatever the boxes are
        {
            Group tiny = oneBox(900, 0.5f), held = tiny;
            held.sphere.r = 50;
            ViewTest test;
            WorldChanges in;
            in.entered.push_back({ handle(0), tiny });
            in.entered.push_back({ handle(1), held });
            test.apply(in);
            View pixels = v;
            pixels.smallFeaturePixels = 3;
            test.test(pixels, all, got);
            CHECK((got.slots == std::vector<std::uint32_t>{ 1 }));
            test.test(v, all, got);
            CHECK(got.slots.size() == 2);
        }
        // a finer shape that sticks out keeps its part in view, and is forgotten when it is taken back
        {
            ViewTest test;
            Group g = oneBox(400);
            g.origin[0] = 3000;
            WorldChanges in;
            in.entered.push_back({ handle(0), g });
            test.apply(in);
            test.test(v, all, got);
            CHECK(got.slots.empty());
            WorldChanges fine;
            Refine refine;
            refine.group = handle(0);
            refine.finer.push_back(g.parts[0].mesh);
            refine.finer[0].bounds.min[0] = -3000;
            refine.groupBounds = refine.finer[0].bounds;
            fine.refined.push_back(refine);
            test.apply(fine);
            test.test(v, all, got);
            CHECK(got.slots.size() == 1);
            fine.refined[0].finer.clear();
            fine.refined[0].groupBounds = g.bounds;
            test.apply(fine);
            test.test(v, all, got);
            CHECK(got.slots.empty());
        }
    }
}

int main()
{
    randomViews();
    comingAndGoing();
    edges();
    return CHECK_DONE();
}
