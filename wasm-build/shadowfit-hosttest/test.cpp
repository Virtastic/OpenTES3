// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1415: host test of the web build's sun shadow fit (openmw/components/sceneutil/webshadowfit.hpp).
// Built and run by server/test/shadowfit.test.ts with the host g++ (no OSG, no engine build):
//   g++ -std=c++20 -I openmw wasm-build/shadowfit-hosttest/test.cpp && ./a.out
// It builds the main view's frustum the way MWShadowTechnique does (eye, yaw, pitch, fov, near, far;
// center = the middle of the 8 corners), the fixed light basis of computeShadowCameraSettings (side
// = lightDir x north), and the light-space map of a world point: (p.side - (origin + cx)) / half.
// Each check prints one line; the exit code is the number of failures.

#include <components/sceneutil/webshadowfit.hpp>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>

namespace Fit = SceneUtil::WebShadowFit;

static int failures = 0;
#define CHECK(cond, ...)                                                                                              \
    do                                                                                                                 \
    {                                                                                                                  \
        const bool ok_ = (cond);                                                                                       \
        std::printf("%s ", ok_ ? "ok  " : "FAIL");                                                                     \
        std::printf(__VA_ARGS__);                                                                                      \
        std::printf("\n");                                                                                             \
        if (!ok_)                                                                                                      \
            ++failures;                                                                                                \
    } while (0)

struct V
{
    double x, y, z;
    V operator+(V o) const { return { x + o.x, y + o.y, z + o.z }; }
    V operator-(V o) const { return { x - o.x, y - o.y, z - o.z }; }
    V operator*(double s) const { return { x * s, y * s, z * s }; }
    double dot(V o) const { return x * o.x + y * o.y + z * o.z; }
    double operator*(V o) const { return dot(o); }
    V cross(V o) const { return { y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x }; }
    double len() const { return std::sqrt(dot(*this)); }
    V norm() const { return *this * (1.0 / len()); }
};

struct Frustum
{
    std::vector<V> corners;
    V center, eye;
};

static constexpr double kPi = 3.14159265358979323846;

static Frustum makeFrustum(V eye, double yawDeg, double pitchDeg, double fovY, double aspect, double n, double f)
{
    const double yaw = yawDeg * kPi / 180.0, pitch = pitchDeg * kPi / 180.0;
    const V fwd { std::sin(yaw) * std::cos(pitch), std::cos(yaw) * std::cos(pitch), std::sin(pitch) };
    const V right = fwd.cross(V { 0, 0, 1 }).norm();
    const V up = right.cross(fwd);
    Frustum fr;
    fr.eye = eye;
    for (double d : { n, f })
    {
        const double h = d * std::tan(fovY * kPi / 360.0), w = h * aspect;
        for (int sx : { -1, 1 })
            for (int sy : { -1, 1 })
                fr.corners.push_back(eye + fwd * d + right * (w * sx) + up * (h * sy));
    }
    V c { 0, 0, 0 };
    for (const V& p : fr.corners)
        c = c + p;
    fr.center = c * (1.0 / fr.corners.size());
    return fr;
}

struct Basis
{
    V dir, side, up;
};

static Basis lightBasis(V dir, V axis = { 0, 1, 0 }, V other = { 0, 0, 1 })
{
    Basis b;
    b.dir = dir.norm();
    if (std::abs(b.dir.dot(axis)) > 0.99)
        axis = other;
    b.side = b.dir.cross(axis).norm();
    b.up = b.side.cross(b.dir);
    return b;
}

// The shadow map's world-space origin along side/up (the left/bottom edge) and its texel.
struct Map
{
    double ox, oy, texel, half;
};

// What the engine keeps per view camera: the size's latch and the grid (finding 2162).
struct View
{
    double half = 0;
    Fit::Grid<V> grid;
};

static Map newFit(const Frustum& fr, const Basis& b, View& view, double res)
{
    double radius = 0;
    for (const V& p : fr.corners)
        radius = std::max(radius, (p - fr.center).len());
    view.grid.follow(fr.eye, b.side, b.up);
    const V ahead = fr.center - fr.eye;
    const Fit::Ortho o = Fit::fit(view.grid.side + ahead * b.side, view.grid.up + ahead * b.up, 0, 0, radius, res, view.half);
    return { fr.center.dot(b.side) + o.xMin, fr.center.dot(b.up) + o.yMin, o.texel, o.half };
}

// Before finding 2162: the coordinate counted from the world's zero point.
static Map zeroFit(const Frustum& fr, const Basis& b, View& view, double res)
{
    double radius = 0;
    for (const V& p : fr.corners)
        radius = std::max(radius, (p - fr.center).len());
    const Fit::Ortho o = Fit::fit(fr.center * b.side, fr.center * b.up, 0, 0, radius, res, view.half);
    return { fr.center.dot(b.side) + o.xMin, fr.center.dot(b.up) + o.yMin, o.texel, o.half };
}

// The sunlight's direction at an hour of the day: WeatherManager::update's orbit and
// RenderingManager::setSunDirection with "match sunlight to sun" on (the web page's setting).
static V sunAt(double hour)
{
    const double orbit = 1.0 - 2.0 * (hour - 6.0) / 14.0;
    return V { -400.0 * orbit, 75.0, -(400.0 - std::abs(400.0 * orbit)) };
}

// Masser's light at a height over the horizon (degrees): NightLight::fromMoon, 35 degrees off north.
static V masserAt(double rose)
{
    const double up = rose * kPi / 180.0, north = 35.0 * kPi / 180.0, beside = 0.18 * std::sin(up) * std::sin(up);
    const V to { -std::cos(up) * std::sin(north) + beside * std::cos(north), std::cos(up) * std::cos(north) + beside * std::sin(north), std::sin(up) };
    return to.norm() * -1.0;
}

// Square to his path: NightLight::Light::mBesideX, mBesideY.
static const V kBesideMasser { std::cos(35.0 * kPi / 180.0), std::sin(35.0 * kPi / 180.0), 0 };

// Where a ground point lies on the map's texels, along one axis.
static double onTexels(const Map& m, const Basis& b, V p, bool alongUp)
{
    return alongUp ? (p.dot(b.up) - m.oy) / m.texel : (p.dot(b.side) - m.ox) / m.texel;
}

// How far (in texels, 0 to 0.5) the texel pattern moved over the ground at p between two frames. Moving the map by
// whole texels is no move.
static double patternStep(const Map& was, const Basis& wasB, const Map& is, const Basis& isB, V p)
{
    double worst = 0;
    for (bool up : { false, true })
    {
        const double t = onTexels(is, isB, p, up) - onTexels(was, wasB, p, up);
        worst = std::max(worst, std::abs(t - std::round(t)));
    }
    return worst;
}

// The release 8 fit: the corner box in center-relative light coords, pow2 half, the snap taken
// relative to frustum.center.
static Map oldFit(const Frustum& fr, const Basis& b, double& latch, double res)
{
    double xMin = 0, xMax = 0, yMin = 0, yMax = 0;
    for (const V& p : fr.corners)
    {
        const V d = p - fr.center;
        xMin = std::min(xMin, d.dot(b.side));
        xMax = std::max(xMax, d.dot(b.side));
        yMin = std::min(yMin, d.dot(b.up));
        yMax = std::max(yMax, d.dot(b.up));
    }
    double half = Fit::pow2Ceil(0.5 * std::max(xMax - xMin, yMax - yMin));
    if (half < latch)
        half = latch;
    else
        latch = half;
    const double texel = 2 * half / res;
    const double cx = std::floor(0.5 * (xMin + xMax) / texel) * texel;
    const double cy = std::floor(0.5 * (yMin + yMax) / texel) * texel;
    return { fr.center.dot(b.side) + cx - half, fr.center.dot(b.up) + cy - half, texel, half };
}

// How far (in texels) a map's grid is off the world-anchored grid of the reference: 0 = the same
// texel lattice, so a world point lands on the same place inside its texel.
static double gridOffsetTexels(const Map& a, const Map& ref)
{
    double worst = 0;
    for (double d : { a.ox - ref.ox, a.oy - ref.oy })
    {
        const double t = d / ref.texel;
        worst = std::max(worst, std::abs(t - std::round(t)));
    }
    return worst;
}

// One cascade as the shader and the cull see it, in the light's side/up coordinates of the world.
struct Shown
{
    double centre[2], half;
    double lo[2], hi[2]; // the casters drawn into it
};

// The view's edges as cropShadowCameraToMainFrustum hands them to snugCrop.
static Fit::ViewRays raysOf(const Frustum& fr, const Basis& b)
{
    Fit::ViewRays r {};
    const V fwd = (fr.center - fr.eye).norm(), eye = fr.eye - fr.center;
    r.eye[0] = eye * b.side, r.eye[1] = eye * b.up;
    for (int i = 0; i < 4; ++i)
    {
        const V edge = fr.corners[4 + i] - fr.eye;
        const double depth = edge * fwd;
        r.ray[i][0] = edge * b.side / depth, r.ray[i][1] = edge * b.up / depth;
        r.spread = std::max(r.spread, (edge * (1 / depth) - fwd).len());
    }
    return r;
}

struct Pair
{
    Shown map[2];
    double texel[2], nextFrom;
};

struct SnugView
{
    Fit::Grid<V> grid;
    double latch[2] = { 0, 0 };
};

// The two cascades with "web snug fit": the loop over the cascades in MWShadowTechnique::cull. nearest: the nearest thing in
// view, which the split may not lie before (webCascadeSplit). own: false hands snugCrop no end of its own, as before the review.
static Pair snugPair(const Frustum& fr, const Basis& b, SnugView& view, double res, double tierSplit, double to, double nearest = 1, bool own = true)
{
    const double split = std::clamp(tierSplit, nearest, to);
    view.grid.follow(fr.eye, b.side, b.up);
    const V ahead = fr.center - fr.eye;
    const double grid[2] = { view.grid.side + ahead * b.side, view.grid.up + ahead * b.up };
    const double at[2] = { fr.center * b.side, fr.center * b.up };
    Pair p {};
    double from = 0;
    for (int i = 0; i < 2; ++i)
    {
        const Fit::Crop c = Fit::snugCrop(raysOf(fr, b), i ? std::min(split, from) : 0, i ? to : split, i == 1, grid, res, view.latch[i],
            own ? (i ? to : tierSplit) : 1e30);
        p.map[i].half = c.half, p.texel[i] = c.texel;
        for (int k = 0; k < 2; ++k)
            p.map[i].centre[k] = at[k] + c.centre[k], p.map[i].lo[k] = at[k] + c.lo[k], p.map[i].hi[k] = at[k] + c.hi[k];
        if (i == 0)
            p.nextFrom = from = c.nextFrom;
    }
    return p;
}

// The two cascades without it: a power of two round the slice's box (the largest of every look so far), the casters of the box.
static Pair plainPair(V eye, double yaw, double pitch, const Basis& b, double (&latch)[2], double res, double shape, double split, double to)
{
    Pair p {};
    for (int i = 0; i < 2; ++i)
    {
        const Frustum fr = makeFrustum(eye, yaw, pitch, 60, shape, i ? split : 1, i ? to : split);
        Shown& m = p.map[i];
        double side = 0;
        for (int k = 0; k < 2; ++k)
        {
            m.lo[k] = 1e30, m.hi[k] = -1e30;
            for (const V& c : fr.corners)
                m.lo[k] = std::min(m.lo[k], c * (k ? b.up : b.side)), m.hi[k] = std::max(m.hi[k], c * (k ? b.up : b.side));
            m.centre[k] = 0.5 * (m.lo[k] + m.hi[k]);
            side = std::max(side, 0.5 * (m.hi[k] - m.lo[k]));
        }
        m.half = latch[i] = std::max(latch[i], Fit::pow2Ceil(side));
        p.texel[i] = 2 * m.half / res;
    }
    return p;
}

// How much of the shadow of a small thing is missing where it falls on p (0: none, 1: all): shadows_fragment.glsl's mix of the
// two maps, each without the casters outside its own box. A shadow and what throws it have the same side and up.
static double missing(const Pair& maps, const Basis& b, V p)
{
    const double at[2] = { p * b.side, p * b.up };
    double remaining = 1, lost = 0, last = 1;
    for (const Shown& m : maps.map)
    {
        double edge = 1;
        bool drawn = true;
        for (int k = 0; k < 2; ++k)
        {
            const double uv = 0.5 + 0.5 * (at[k] - m.centre[k]) / m.half;
            edge = std::min({ edge, uv, 1 - uv });
            drawn = drawn && at[k] >= m.lo[k] - 1e-6 && at[k] <= m.hi[k] + 1e-6;
        }
        if (edge <= 0)
            continue;
        last = drawn ? 0 : 1;
        const double weight = std::clamp((edge - 0.05) / 0.1, 0.0, 1.0);
        lost += remaining * weight * last;
        remaining *= 1 - weight;
    }
    return lost + remaining * last;
}

int main()
{
    const double res = 2048, fov = 60, aspect = 16.0 / 9.0, n = 1, f = 7168; // high tier: 2048 map, ~100 m
    const V eye { -11380.3, -71530.7, 210.4 }; // Seyda Neen, not on any grid
    const Basis sun = lightBasis(V { 0.35, -0.42, -0.84 });

    // Turning 360 degrees in place, several pitches.
    {
        View view;
        double worst = 0, halfMin = 1e30, halfMax = 0;
        const Map ref = newFit(makeFrustum(eye, 0, -10, fov, aspect, n, f), sun, view, res);
        for (double pitch : { -30.0, -10.0, 0.0, 15.0 })
            for (double yaw = 0; yaw < 360; yaw += 0.7)
            {
                const Map m = newFit(makeFrustum(eye, yaw, pitch, fov, aspect, n, f), sun, view, res);
                worst = std::max(worst, gridOffsetTexels(m, ref));
                halfMin = std::min(halfMin, m.half);
                halfMax = std::max(halfMax, m.half);
            }
        CHECK(halfMin == halfMax, "turning in place keeps the ortho size (half %.0f..%.0f)", halfMin, halfMax);
        CHECK(worst < 1e-6, "turning in place keeps the shadow texel grid (worst off-grid %.2e texel)", worst);
    }
    // The release 8 fit drifts off its grid while turning (the bug this fixes).
    {
        double latch = 0, worst = 0;
        // let the grow-only latch settle first, as a few seconds of play would
        for (double yaw = 0; yaw < 360; yaw += 1)
            oldFit(makeFrustum(eye, yaw, -10, fov, aspect, n, f), sun, latch, res);
        const Map ref = oldFit(makeFrustum(eye, 0, -10, fov, aspect, n, f), sun, latch, res);
        for (double yaw = 0; yaw < 360; yaw += 0.7)
            worst = std::max(worst, gridOffsetTexels(oldFit(makeFrustum(eye, yaw, -10, fov, aspect, n, f), sun, latch, res), ref));
        CHECK(worst > 0.1, "the old center-relative snap slides %.2f texel while turning (its latched half %.0f)", worst, ref.half);
    }
    // Walking: the grid stays the world's grid (whole-texel steps only), whatever the stride.
    {
        View view;
        double worst = 0;
        const Map ref = newFit(makeFrustum(eye, 30, -10, fov, aspect, n, f), sun, view, res);
        for (int i = 1; i < 400; ++i)
        {
            const V p = eye + V { 0.37 * i, 1.13 * i, 0.05 * i };
            worst = std::max(worst, gridOffsetTexels(newFit(makeFrustum(p, 30, -10, fov, aspect, n, f), sun, view, res), ref));
        }
        CHECK(worst < 1e-6, "walking moves the shadow map by whole texels only (worst off-grid %.2e texel)", worst);
    }
    // Several tiers' map sizes and distances, a low sun, and the noon fallback basis.
    {
        int bad = 0;
        for (double r : { 512.0, 1024.0, 2048.0 })
            for (double far : { 3584.0, 5120.0, 7168.0 })
                for (V dir : { V { 0.9, 0.1, -0.2 }, V { 0.0, 0.0, -1.0 } })
                {
                    const Basis b = lightBasis(dir);
                    View view;
                    const Map ref = newFit(makeFrustum(eye, 0, 0, fov, aspect, n, far), b, view, r);
                    for (double yaw = 0; yaw < 360; yaw += 5)
                        if (gridOffsetTexels(newFit(makeFrustum(eye, yaw, -20, fov, aspect, n, far), b, view, r), ref) > 1e-6)
                            ++bad;
                }
        CHECK(bad == 0, "every map size, distance and sun elevation holds the grid while turning (%d off)", bad);
    }
    // The fit still covers the whole view frustum (no lost shadows at the frame edges).
    {
        View view;
        int outside = 0;
        for (double yaw = 0; yaw < 360; yaw += 3)
        {
            const Frustum fr = makeFrustum(eye, yaw, -10, fov, aspect, n, f);
            const Map m = newFit(fr, sun, view, res);
            for (const V& p : fr.corners)
            {
                const double x = p.dot(sun.side) - m.ox, y = p.dot(sun.up) - m.oy;
                if (x < 0 || y < 0 || x > 2 * m.half || y > 2 * m.half)
                    ++outside;
            }
        }
        CHECK(outside == 0, "the fit covers every frustum corner while turning (%d outside)", outside);
    }
    // Finding 2162: the sun moves (30 game seconds a second, 60 frames a second), at every hour of the day; the player
    // stands, turns, or walks. The pattern may turn about the player, but not run through the ground.
    {
        const double shortFar = 512; // texel 1, as in the near cascade
        double zeroWorst = 0, zeroSum = 0, standing = 0, turning = 0, walking = 0, far1000 = 0;
        int frames = 0, zeroLost = 0;
        for (double hour = 6.5; hour < 19.6; hour += 0.5)
        {
            View zero, stand, turn, walk;
            Map z0 {}, s0 {}, t0 {}, w0 {};
            Basis b0 {}, a0 {};
            for (int i = 0; i < 600; ++i)
            {
                const V light = sunAt(hour + i / 60.0 * 30.0 / 3600.0);
                const Basis b = lightBasis(light), a = lightBasis(light, { 0, 0, 1 }, { 0, 1, 0 }); // a: as it was, from up
                const V walked = eye + V { 3.1 * i, 1.7 * i, 0.05 * i }; // over 200 units a second
                const Frustum still = makeFrustum(eye, 30, -10, fov, aspect, n, shortFar);
                const Map z = zeroFit(still, a, zero, res), s = newFit(still, b, stand, res),
                          t = newFit(makeFrustum(eye, 1.5 * i, -10, fov, aspect, n, shortFar), b, turn, res),
                          w = newFit(makeFrustum(walked, 30, -10, fov, aspect, n, shortFar), b, walk, res);
                if (i)
                {
                    ++frames;
                    // How far the zero point's pattern really ran, whole texels included.
                    const double ran = std::max(std::abs(eye.dot(a.side) - eye.dot(a0.side)), std::abs(eye.dot(a.up) - eye.dot(a0.up))) / z.texel;
                    zeroWorst = std::max(zeroWorst, ran);
                    zeroSum += ran;
                    zeroLost += patternStep(z0, a0, z, a, eye + V { 0, 0, -128 }) > 0.05;
                    for (V d : { V { 0, 0, -128 }, V { 200, 0, -128 }, V { 0, -200, -128 }, V { -140, 140, -128 } })
                    {
                        standing = std::max(standing, patternStep(s0, b0, s, b, eye + d));
                        turning = std::max(turning, patternStep(t0, b0, t, b, eye + d));
                        walking = std::max(walking, patternStep(w0, b0, w, b, walked + d));
                    }
                    far1000 = std::max(far1000, patternStep(s0, b0, s, b, eye + V { 700, 700, -128 }));
                }
                z0 = z, s0 = s, t0 = t, w0 = w, b0 = b, a0 = a;
            }
        }
        CHECK(zeroWorst > 5 && zeroLost > frames / 2,
            "a grid laid out from the world's zero point runs %.1f texels a frame (mean %.1f); %d of %d frames show it",
            zeroWorst, zeroSum / frames, zeroLost, frames);
        CHECK(standing < 0.05, "standing under a moving sun the pattern stays on the ground (worst %.3f texel a frame, 1000 units off %.3f)", standing, far1000);
        CHECK(turning < 0.05, "turning under a moving sun too (worst %.3f)", turning);
        CHECK(walking < 0.05, "walking under a moving sun too, with no jump anywhere (worst %.3f)", walking);
    }
    // Finding 2167: the axes are taken from north, not from up. Texels a second that the pattern runs over the ground 300 units
    // from the player (the shadows in front of their feet), whole ones included.
    {
        const auto runs = [&](auto light, double from, double to, double perSecond, V axis, V other) {
            double worst = 0;
            for (double a = from; a < to; a += (to - from) / 400)
            {
                const Basis b0 = lightBasis(light(a), axis, other), b1 = lightBasis(light(a + perSecond * 0.1), axis, other);
                for (int k = 0; k < 8; ++k)
                {
                    const V d { 300 * std::sin(k * kPi / 4), 300 * std::cos(k * kPi / 4), -128 };
                    worst = std::max(worst, 10 * std::max(std::abs(d * (b1.side - b0.side)), std::abs(d * (b1.up - b0.up))));
                }
            }
            return worst; // texel 1
        };
        const V up { 0, 0, 1 }, north { 0, 1, 0 };
        const double hoursPerSecond = 30.0 / 3600.0, degreesPerSecond = 180.0 / 23.0 * hoursPerSecond; // Masser: MoonModel's least speed, 180 degrees in 23 hours
        const double sunUp = runs(sunAt, 9, 17, hoursPerSecond, up, north), sunNorth = runs(sunAt, 9, 17, hoursPerSecond, north, up);
        const double moonUp = runs(masserAt, 20, 160, degreesPerSecond, up, north), moonBeside = runs(masserAt, 20, 160, degreesPerSecond, kBesideMasser, up);
        CHECK(sunUp > 1.5 && moonUp > 1.5, "axes taken from up run %.2f texels a second under the sun, %.2f under Masser", sunUp, moonUp);
        CHECK(sunNorth < 0.5 * sunUp, "axes taken from north run %.2f under the sun", sunNorth);
        CHECK(moonBeside < 0.25 * moonUp, "and %.2f under Masser, from the axis square to his own path", moonBeside);
    }
    // Finding 2167, (1): the axis never comes close to the light, so the other axis is never taken and nothing flips. (2): the
    // cascades' texels are no larger than with the axis from up.
    {
        const V north { 0, 1, 0 }, up { 0, 0, 1 };
        double sun = 0, unmatched = 0, masser = 0, step = 0;
        V before {};
        for (int i = 0; i <= 14 * 3600; ++i) // every game second of the day; the night's unseen sun goes the same way back
        {
            const V d = sunAt(6 + i / 3600.0).norm();
            sun = std::max(sun, std::abs(d * north));
            unmatched = std::max(unmatched, std::abs(V { -400.0 * (1 - i / (7.0 * 3600)), 75, -100 }.norm() * north)); // "match sunlight to sun" off
            const V side = lightBasis(d).side;
            if (i)
                step = std::max(step, (side - before).len());
            before = side;
        }
        for (double rose = 0; rose <= 180; rose += 0.01)
        {
            const V d = masserAt(rose), side = lightBasis(d, kBesideMasser).side;
            masser = std::max(masser, std::abs(d * kBesideMasser));
            if (rose > 0)
                step = std::max(step, (side - before).len());
            before = side;
        }
        const double room = std::abs(V { 1, -45 * kPi / 180, -45 * kPi / 180 }.norm() * north); // RenderingManager::configureAmbient's own light
        const double dark = std::abs(V { 0, 0, -1 } * north); // NightLight::fromMoon with the moon out
        CHECK(std::max({ sun, unmatched, masser, room, dark }) < 0.85,
            "north stays clear of the light, 0.99 is the limit: sun %.2f (%.2f when not matched), Masser %.2f, a room %.2f, no moon %.2f",
            sun, unmatched, masser, room, dark);
        CHECK(step < 0.001, "the axes never flip from one step of the light to the next (largest turn %.5f)", step);

        // cropShadowCameraToMainFrustum: the light-space box of the view's slice, half its larger side, a power of two, grown over
        // every look round (the latch).
        struct Tier { const char* name; double res, from, to; };
        const auto texelOf = [&](const Tier& t, V light, V axis, V other, double shape, double turn) {
            const Basis b = lightBasis(light, axis, other);
            double half = 0;
            for (double pitch : { -50.0, -20.0, 0.0, 20.0, 50.0 })
                for (double yaw = 0; yaw < 360; yaw += turn)
                {
                    const Frustum fr = makeFrustum(V { 0, 0, 0 }, yaw, pitch, fov, shape, t.from, t.to);
                    double lo[2] = { 1e30, 1e30 }, hi[2] = { -1e30, -1e30 };
                    for (const V& p : fr.corners)
                        for (int k : { 0, 1 })
                        {
                            const double c = p * (k ? b.up : b.side);
                            lo[k] = std::min(lo[k], c), hi[k] = std::max(hi[k], c);
                        }
                    half = std::max(half, 0.5 * std::max(hi[0] - lo[0], hi[1] - lo[1]));
                }
            return 2 * Fit::pow2Ceil(half) / t.res;
        };
        int worse = 0;
        for (double hour : { 8.0, 12.0, 16.0, 20.0, 24.0 })
            for (const Tier& t : { Tier { "low", 2048, 1, 512 }, Tier { "mid near", 2048, 1, 768 }, Tier { "mid far", 2048, 768, 3072 },
                     Tier { "high near", 4096, 1, 1024 }, Tier { "high far", 4096, 1024, 4096 } })
            {
                const V light = hour < 24 ? sunAt(hour) : masserAt(80);
                const double was = texelOf(t, light, up, north, aspect, 1), is = texelOf(t, light, hour < 24 ? north : kBesideMasser, up, aspect, 1);
                worse += is > was;
                std::printf("     texel at %02.0f:00, %s: %.2f before, %.2f now\n", hour, t.name, was, is);
            }
        CHECK(worse == 0, "no cascade has larger texels than before, at 8, 12, 16 and 20 o'clock and with Masser high (%d larger)", worse);

        // The engine keeps a cascade's largest size until the page is loaded again (sStableCropHalf), so what a player has is
        // the largest over all hours they played. By a sunrise and a whole day it must be what it was; a while before that it
        // may be larger: how many of the hours from 6 to 20 end with a larger one, counted from 6 o'clock on.
        int atTheEnd = 0;
        for (double shape : { 1.5, 1.6, 1.7, 16.0 / 9.0, 2.1, 2.2, 2.3 })
            for (const Tier& t : { Tier { "low", 2048, 1, 512 }, Tier { "mid near", 2048, 1, 768 }, Tier { "mid far", 2048, 768, 3072 },
                     Tier { "high near", 4096, 1, 1024 }, Tier { "high far", 4096, 1024, 4096 } })
            {
                double was = 0, is = 0;
                int hours = 0;
                for (double hour = 6; hour <= 20; hour += 0.5)
                {
                    was = std::max(was, texelOf(t, sunAt(hour), up, north, shape, 6));
                    is = std::max(is, texelOf(t, sunAt(hour), north, up, shape, 6));
                    hours += is > was;
                }
                if (hours)
                    std::printf("     window %.2f, %s: larger for %.1f of the 14 hours (%.2f before, %.2f now at the end)\n", shape, t.name, hours * 0.5, was, is);
                atTheEnd += is > was;
            }
        CHECK(atTheEnd == 0, "played through a whole day no window shape ends with larger texels than before (%d of 35 do)", atTheEnd);
    }
    // The cascade's crop snaps to its own, finer texels in the base map's clip space (cropShadowCameraToMainFrustum), so
    // it lies on the base's grid: a base moved by whole texels moves it by whole texels.
    {
        View view;
        const Map ref = newFit(makeFrustum(eye, 0, -10, fov, aspect, n, f), sun, view, res);
        double worst = 0;
        for (int i = 0; i < 400; ++i)
        {
            const Map m = newFit(makeFrustum(eye + V { 0.37 * i, 1.13 * i, 0 }, 0.9 * i, -10, fov, aspect, n, f), sun, view, res);
            for (double cropHalf : { 1.0, 0.5, 0.125 })
            {
                const double cropTexel = 2 * cropHalf / res; // clip units
                const double c = std::floor(0.31 * std::sin(i) / cropTexel) * cropTexel;
                const auto crop = [&](const Map& base, double centre) {
                    return Map { base.ox + base.half * (1 + centre - cropHalf), base.oy + base.half * (1 + centre - cropHalf), base.texel * cropHalf, base.half * cropHalf };
                };
                worst = std::max(worst, gridOffsetTexels(crop(m, c), crop(ref, 0)));
            }
        }
        CHECK(worst < 1e-6, "the cascade crops follow the base's grid (worst off-grid %.2e texel)", worst);
    }
    // A teleport lays the grid out anew: the same place under the same sun gives the same map, whatever came before.
    // An eye that is not a number does not stay in it.
    {
        View fresh, used;
        const Frustum here = makeFrustum(eye, 30, -10, fov, aspect, n, f);
        const Map ref = newFit(here, sun, fresh, res);
        for (int i = 0; i < 300; ++i)
            newFit(makeFrustum(V { 20000.7 + 3.3 * i, 5000.1, 90 }, i, 0, fov, aspect, n, f), lightBasis(sunAt(9 + i * 0.001)), used, res);
        CHECK(gridOffsetTexels(newFit(here, sun, used, res), ref) < 1e-9, "after a teleport the grid is the place's own");
        used.grid.follow(V { std::nan(""), 0, 0 }, sun.side, sun.up);
        CHECK(gridOffsetTexels(newFit(here, sun, used, res), ref) < 1e-9, "one eye that is not a number is forgotten");
    }
    // OT3-2128: a caster between the sun and the view (a house behind the player) is inside the map's depth range.
    // The cascade crop took the near plane from the view slice's corners; without GL_DEPTH_CLAMP what stands in
    // front of it is clipped away and its shadow with it.
    {
        const double sceneRadius = 200000; // the base ortho: from the scene's bound to the last receiver
        int oldLost = 0, lost = 0, receiversLost = 0, houses = 0;
        double widest = 0;
        for (double elev : { 15.0, 30.0, 45.0, 60.0 })
            for (double far : { 512.0, 900.0, 4096.0 }) // low's map, high's first and last cascade
                for (double yaw = 0; yaw < 360; yaw += 15)
                {
                    const double e = elev * kPi / 180.0;
                    const Basis b = lightBasis(V { 0, std::cos(e), -std::sin(e) }); // the sun stands in the south
                    const Frustum fr = makeFrustum(eye, yaw, 0, fov, aspect, n, far);
                    double nearest = 1e30, farthest = -1e30;
                    for (const V& p : fr.corners)
                    {
                        nearest = std::min(nearest, p.dot(b.dir));
                        farthest = std::max(farthest, p.dot(b.dir));
                    }
                    // NDC of the base ortho, -1 at the scene's sunward bound, +1 at the last receiver.
                    const double base = eye.dot(b.dir) - sceneRadius, unitsPerNdc = 0.5 * (farthest - base);
                    const auto ndc = [&](double depth) { return (depth - base) / unitsPerNdc - 1.0; };
                    const double nearNow = Fit::casterNear(ndc(nearest), unitsPerNdc);
                    widest = std::max(widest, (1.0 - nearNow) * unitsPerNdc);
                    if (nearNow > ndc(nearest) || nearNow < -1.0)
                        ++receiversLost;
                    // A house wall 300 units south of the player (between them and the sun), and a hill top 5000 off.
                    for (const V& p : { V { 0, -300, 0 }, V { 0, -300, 600 }, V { 0, -5000, 3000 } })
                    {
                        const double d = ndc((V { eye.x, eye.y, 0 } + p).dot(b.dir));
                        ++houses;
                        oldLost += d < ndc(nearest);
                        lost += d < nearNow;
                    }
                }
        CHECK(oldLost > houses / 3, "a near plane at the view slice loses %d of %d casters towards the sun", oldLost, houses);
        CHECK(lost == 0, "none is lost now (%d)", lost);
        CHECK(receiversLost == 0, "the near plane never moves away from the sun or past the scene (%d)", receiversLost);
        // A 24-bit step stays far below a shadow texel (0.5 unit and more).
        CHECK(widest / 16777216.0 < 0.005, "the depth range stays fine (%.0f units, a step of %.4f)", widest, widest / 16777216.0);
        CHECK(Fit::casterNear(-0.9, 30000) == -1.0, "a small scene (an interior) keeps its own bound");
    }
    // OT3-3353, finding 2172: "web snug fit".
    {
        struct Tier { const char* name; double res, split, to, half[2]; }; // half: worked out by hand for a 16:9 window
        const Tier tiers[] = { { "high, built-in graphics", 2048, 1024, 4096, { 1280, 5120 } }, { "high", 4096, 1024, 4096, { 1280, 5120 } },
            { "mid", 2048, 768, 3072, { 960, 3840 } } };
        const V north { 0, 1, 0 }, up { 0, 0, 1 };
        const Basis lights[] = { lightBasis(sunAt(8), north, up), lightBasis(sunAt(12.99), north, up), lightBasis(sunAt(16), north, up), lightBasis(masserAt(80), kBesideMasser, up) };
        int wrongSize = 0, larger = 0, moved = 0, tooFine = 0;
        double offGrid = 0, worstSnug = 0, plainAhead = 1;
        for (const Tier& t : tiers)
            for (double shape : { 4.0 / 3, 1.6, 16.0 / 9, 21.0 / 9 })
            {
                double points = 0, plainGone = 0, area[2][2] = {};
                double texelPlain[2] = {}, texelSnug[2] = {}, nextFrom = 0;
                for (const Basis& b : lights)
                {
                    double latch[2] = {};
                    for (double pitch : { -50.0, -20.0, 0.0, 20.0, 50.0 })
                        for (double yaw = 0; yaw < 360; yaw += 5)
                            plainPair(eye, yaw, pitch, b, latch, t.res, shape, t.split, t.to);
                    SnugView view;
                    Pair ref {};
                    for (double pitch : { -50.0, -20.0, 0.0, 20.0 })
                        for (double yaw = 0; yaw < 360; yaw += 15)
                        {
                            const V at = eye + V { 3.7 * yaw, 1.3 * yaw, 0.1 * yaw }; // turning and walking
                            const Frustum fr = makeFrustum(at, yaw, pitch, fov, shape, 1, t.to);
                            const Pair plain = plainPair(at, yaw, pitch, b, latch, t.res, shape, t.split, t.to), snug = snugPair(fr, b, view, t.res, t.split, t.to);
                            if (!ref.map[0].half)
                                ref = snug;
                            nextFrom = snug.nextFrom;
                            for (int i = 0; i < 2; ++i)
                            {
                                moved += snug.map[i].half != ref.map[i].half;
                                texelPlain[i] = std::max(texelPlain[i], plain.texel[i]), texelSnug[i] = snug.texel[i];
                                const auto lattice = [&](const Pair& p) { return Map { p.map[i].centre[0] - p.map[i].half, p.map[i].centre[1] - p.map[i].half, p.texel[i], p.map[i].half }; };
                                offGrid = std::max(offGrid, gridOffsetTexels(lattice(snug), lattice(ref)));
                            }
                            const V fwd = (fr.center - fr.eye).norm(), right = fwd.cross(up).norm(), over = right.cross(fwd);
                            const double h = std::tan(fov * kPi / 360), w = h * shape;
                            for (double x = -1; x <= 1.001; x += 0.25)
                                for (double y = -1; y <= 1.001; y += 0.25)
                                    for (double d = 24; d <= t.to; d += t.to / 48)
                                    {
                                        const V p = at + (fwd + right * (w * x) + over * (h * y)) * d;
                                        ++points;
                                        plainGone += missing(plain, b, p) > 0.5;
                                        worstSnug = std::max(worstSnug, missing(snug, b, p));
                                    }
                            // What each map has to draw: ground in view, 128 below the eye, inside its box.
                            if (pitch == 0)
                                for (double d = 16; d < t.to; d += 32)
                                    for (double l = -w * d; l < w * d; l += 32)
                                    {
                                        const V p = at + fwd * d + right * l - up * 128;
                                        for (int i = 0; i < 2; ++i)
                                            for (int s = 0; s < 2; ++s)
                                            {
                                                const Shown& m = (s ? snug : plain).map[i];
                                                area[s][i] += p * b.side >= m.lo[0] && p * b.side <= m.hi[0] && p * b.up >= m.lo[1] && p * b.up <= m.hi[1];
                                            }
                                    }
                        }
                    // Level, due north near noon: a person a quarter past the split. The box ends in front of them, the map does not.
                    if (&b == &lights[1])
                        plainAhead = std::min(plainAhead, missing(plainPair(eye, 0, 0, b, latch, t.res, shape, t.split, t.to), b, eye + V { 0, 1.25 * t.split, -128 }));
                }
                for (int i = 0; i < 2; ++i)
                {
                    wrongSize += shape == 16.0 / 9 && texelSnug[i] != 2 * t.half[i] / t.res;
                    larger += &t == &tiers[0] && texelSnug[i] >= texelPlain[i] && shape > 1.5;
                }
                tooFine += !(nextFrom > 0.5 * t.split && nextFrom < t.split);
                std::printf("     %s, window %.2f: a texel near %.2f, was %.2f; far %.2f, was %.2f; the far map's casters from %.0f; %.1f%% of what is in view had no shadow of small things;"
                            " ground drawn near %.2f times, far %.2f times what it was\n",
                    t.name, shape, texelSnug[0], texelPlain[0], texelSnug[1], texelPlain[1], nextFrom, 100 * plainGone / points, area[1][0] / area[0][0], area[1][1] / area[0][1]);
            }
        CHECK(wrongSize == 0, "in a 16:9 window the maps have the sizes worked out by hand (%d do not)", wrongSize);
        CHECK(larger == 0, "built-in graphics on high get finer texels near and far in every window (%d are not)", larger);
        CHECK(moved == 0 && offGrid < 1e-6, "turning and walking change neither the size (%d) nor the grid (%.2e texel)", moved, offGrid);
        CHECK(plainAhead > 0.99, "the old crop: a person a quarter past the split, due north near noon, has no shadow (%.2f of it missing)", plainAhead);
        CHECK(worstSnug < 1e-9, "snug: no shadow is missing anywhere in view, whatever the light, the look and the window (worst %.3f)", worstSnug);
        CHECK(tooFine == 0, "the far map begins a little before the split, not at the eye (%d)", tooFine);

        // Low has one map: the last one, all of it read, and only its slice's casters.
        SnugView view;
        const Frustum fr = makeFrustum(eye, 30, -10, fov, aspect, 1, 512);
        double latch = 0;
        const double grid[2] = { 0, 0 };
        const Fit::Crop low = Fit::snugCrop(raysOf(fr, lights[0]), 0, 512, true, grid, 2048, latch, 512);
        CHECK(low.half == 640, "low's one map: %.3f units a texel, was 1", low.texel);
        // Finding 1398: a view that is not a number does not stay in the size.
        Fit::ViewRays bad = raysOf(fr, lights[0]);
        bad.spread = std::nan("");
        Fit::snugCrop(bad, 0, 512, true, grid, 2048, latch, 512);
        CHECK(latch == 640, "one view that is not a number is forgotten (%.0f)", latch);

        // Nothing near in view (looking up at a far hill, levitating): the split moves out to the nearest thing. That frame's size
        // is not kept, and nothing is missing in it.
        const Basis& noon = lights[1];
        SnugView kept, was;
        double worst = 0, texelUp = 0, least = 1e9;
        const Frustum level = makeFrustum(eye, 10, 0, fov, aspect, 1, 4096);
        const Pair first = snugPair(level, noon, kept, 2048, 1024, 4096);
        snugPair(level, noon, was, 2048, 1024, 4096, 1, false);
        for (double nearest : { 1100.0, 1900.0, 3000.0, 4000.0 })
        {
            const Frustum above = makeFrustum(eye, 10, 40, fov, aspect, 1, 4096); // the engine's corners do not know the nearest thing, only the split does
            const Pair raised = snugPair(above, noon, kept, 2048, 1024, 4096, nearest);
            snugPair(above, noon, was, 2048, 1024, 4096, nearest, false);
            texelUp = std::max(texelUp, raised.texel[0]), least = std::min(least, raised.texel[0]);
            const V fwd = (above.center - above.eye).norm(), right = fwd.cross(up).norm(), over = right.cross(fwd);
            const double h = std::tan(fov * kPi / 360), w = h * aspect;
            for (double x = -1; x <= 1.001; x += 0.25)
                for (double y = -1; y <= 1.001; y += 0.25)
                    for (double d = nearest; d <= 4096; d += 64)
                        worst = std::max(worst, missing(raised, noon, eye + (fwd + right * (w * x) + over * (h * y)) * d));
        }
        const Pair again = snugPair(level, noon, kept, 2048, 1024, 4096), stuck = snugPair(level, noon, was, 2048, 1024, 4096, 1, false);
        CHECK(worst < 1e-9 && texelUp > 2 * least, "with nothing near, the near map reaches as far as it must (%.2f to %.2f units a texel) and misses nothing (%.3f)", least, texelUp, worst);
        CHECK(again.texel[0] == 1.25 && again.texel[0] == first.texel[0] && again.texel[1] == first.texel[1], "and afterwards it is as fine as before (%.2f and %.2f units a texel)", again.texel[0], again.texel[1]);
        CHECK(stuck.texel[0] > 3, "keeping that size would leave it at %.2f for the session", stuck.texel[0]);
    }
    // OT3-3500, finding 2173: the crop without "web snug fit" keeps its largest size in units. The first map of a player who walks
    // about, as cull and cropShadowCameraToMainFrustum make it: the base map, the slice's box cut to it, the size kept.
    {
        struct Tier { const char* name; double split, to, right; }; // right: half the first map's width when one was never in a room
        const Tier tiers[] = { { "high", 1024, 4096, 2048 }, { "mid", 768, 3072, 1024 }, { "low", 512, 512, 1024 } };
        const Basis b = lightBasis(sunAt(12.99), V { 0, 1, 0 }, V { 0, 0, 1 });
        struct Player
        {
            const Tier& t;
            bool share; // the old way: the size is kept as a share of the base map, and from every frame
            double base = 0, latch = 0;
        };
        // One frame. nearest: the nearest thing in view; people: half the box round the people of a room, 0 outdoors (indoors only
        // they throw shadows, and the base map is cut to them). Returns half the first map's width and height in units.
        const auto frame = [&](Player& p, double yaw, double pitch, double nearest, double farthest, const double (&people)[2], double (&half)[2]) {
            const double to = std::min(p.t.to, farthest), end = std::clamp(p.t.split, nearest, to);
            const Frustum all = makeFrustum(eye, yaw, pitch, fov, aspect, nearest, to), slice = makeFrustum(eye, yaw, pitch, fov, aspect, nearest, end);
            double radius = 0;
            for (const V& c : all.corners)
                radius = std::max(radius, (c - all.center).len());
            p.base = std::max(p.base, Fit::pow2Ceil(radius));
            double box[2], scale[2];
            for (int k = 0; k < 2; ++k)
            {
                double lo = 1e30, hi = -1e30;
                for (const V& c : slice.corners)
                    lo = std::min(lo, c * (k ? b.up : b.side)), hi = std::max(hi, c * (k ? b.up : b.side));
                scale[k] = 1 / (people[k] > 0 ? people[k] : p.base);
                box[k] = std::min(1.0, 0.5 * (hi - lo) * scale[k]);
            }
            double cut[2];
            if (p.share)
                cut[0] = cut[1] = p.latch = std::max(p.latch, Fit::pow2Ceil(std::max(box[0], box[1])));
            else
                Fit::cropShare(box, scale, end > p.t.split + 1, p.latch, cut);
            for (int k = 0; k < 2; ++k)
                half[k] = cut[k] / scale[k];
        };
        const double none[2] = { 0, 0 }, people[2] = { 180, 95 };
        double half[2];
        const auto street = [&](Player& p) {
            for (double pitch : { -50.0, -20.0, 0.0, 20.0, 50.0 })
                for (double yaw = 0; yaw < 360; yaw += 5)
                    frame(p, yaw, pitch, 1, 20000, none, half);
            return half[0];
        };
        const auto room = [&](Player& p) {
            for (double yaw = 0; yaw < 360; yaw += 5)
                frame(p, yaw, 0, 1, 420, people, half);
        };
        const auto upAtAHill = [&](Player& p) {
            frame(p, 10, 40, 0.75 * p.t.to, 20000, none, half);
            return half[0];
        };
        int wrong = 0, moved = 0, coarse = 0, still = 0;
        for (const Tier& t : tiers)
        {
            Player never { t, false }, first { t, false }, between { t, false }, up { t, false }, was { t, true }, wasUp { t, true };
            const double right = street(never);
            wrong += right != t.right;
            for (double yaw = 0; yaw < 360; yaw += 0.7)
            {
                frame(never, yaw, 12, 1, 20000, none, half);
                moved += half[0] != right || half[1] != right;
            }
            room(first), street(between), room(between);
            // Indoors after outdoors: the whole of the room's own map, as fine as before, nobody cut off.
            coarse += std::abs(half[0] - people[0]) > 1e-9 || std::abs(half[1] - people[1]) > 1e-9;
            wrong += street(first) != right || street(between) != right;
            street(up);
            const double hill = upAtAHill(up);
            wrong += street(up) != right || (t.split < t.to && hill <= right);
            room(was), street(wasUp), upAtAHill(wasUp);
            const double afterRoom = street(was), afterHill = street(wasUp);
            still += t.split < t.to && (afterRoom < 4 * right || afterHill < 2 * right);
            std::printf("     %s: the first map is %.0f units wide; kept as a share it was %.0f after a room and %.0f after a look at a far hill\n",
                t.name, 2 * right, 2 * afterRoom, 2 * afterHill);
        }
        CHECK(wrong == 0, "a room, before or in between, and a look at a far hill leave the street's first map as it was (%d do not)", wrong);
        CHECK(moved == 0, "turning on the spot never changes the size (%d looks do)", moved);
        CHECK(coarse == 0, "in a room after the street the map is the room's own, all of it (%d are not)", coarse);
        CHECK(still == 0, "the old way, a share: four times as wide after a room, twice after the hill, on high and medium (%d are not)", still);
        // One frame that is not a number, or has nothing in it, is not kept.
        double latch = 2048, cut[2];
        const double scale[2] = { 1 / 8192.0, 1 / 8192.0 };
        for (const double bad : { std::nan(""), 0.0, -1.0 })
        {
            const double box[2] = { bad, bad };
            Fit::cropShare(box, scale, false, latch, cut);
        }
        CHECK(latch == 2048 && cut[0] == 1 && cut[1] == 1, "a view that is not a number keeps the size (%.0f)", latch);
    }

    // OT3-3673: a window made four times as wide as high (the upper half of a wide screen) and back again.
    {
        const Basis b = lightBasis(sunAt(12.99), V { 0, 1, 0 }, V { 0, 0, 1 });
        const V eye { -12000, -70000, 200 };
        struct Kept
        {
            double shape = 0;
            unsigned int shapes = 0;
            Fit::Kept base, crop;
        };
        // One frame of medium's first map (to 760 of 4096 units): half the base map and half the first map, in units.
        const auto frame = [&](Kept& k, bool mended, double yaw, double aspect, double (&half)[2]) {
            const bool other = Fit::shapeChanged(k.shape, aspect);
            if (mended && other)
                ++k.shapes;
            const Frustum all = makeFrustum(eye, yaw, 0, 60, aspect, 1, 4096), slice = makeFrustum(eye, yaw, 0, 60, aspect, 1, 760);
            double radius = 0;
            for (const V& c : all.corners)
                radius = std::max(radius, (c - all.center).len());
            half[0] = Fit::fit(0, 0, 0, 0, radius, 1024, k.base.at(k.shapes)).half;
            double box[2], scale[2] = { 1 / half[0], 1 / half[0] }, share[2];
            for (int axis = 0; axis < 2; ++axis)
            {
                double lo = 1e30, hi = -1e30;
                for (const V& c : slice.corners)
                    lo = std::min(lo, c * (axis ? b.up : b.side)), hi = std::max(hi, c * (axis ? b.up : b.side));
                box[axis] = std::min(1.0, 0.5 * (hi - lo) * scale[axis]);
            }
            Fit::cropShare(box, scale, false, k.crop.at(k.shapes), share);
            half[1] = share[0] * half[0];
        };
        const auto around = [&](Kept& k, bool mended, double aspect, double (&half)[2]) {
            for (double yaw = 0; yaw < 360; yaw += 5)
                frame(k, mended, yaw, aspect, half);
        };
        double right[2], wide[2], after[2], before[2];
        Kept now, was;
        around(now, true, 16.0 / 9, right), around(now, true, 4, wide), around(now, true, 16.0 / 9, after);
        around(was, false, 16.0 / 9, before), around(was, false, 4, before), around(was, false, 16.0 / 9, before);
        std::printf("     half the base and the first map: %.0f and %.0f units, %.0f and %.0f in a wide and low window; back again %.0f and %.0f, before %.0f and %.0f\n",
            right[0], right[1], wide[0], wide[1], after[0], after[1], before[0], before[1]);
        CHECK(after[0] == right[0] && after[1] == right[1], "back in the old window the shadows are as fine as they were (%.0f, not %.0f)", after[1], right[1]);
        CHECK(before[1] >= 2 * right[1], "the old way: at least twice as coarse for good (%.0f after %.0f)", before[1], right[1]);
        // What is no other window: a turn, a picture a few pixels smaller, a frame that is not a number.
        const unsigned int shapes = now.shapes;
        double half[2];
        for (const double aspect : { 16.0 / 9, 1919.0 / 1080, 1685.0 / 949, 16.0 / 9 })
            around(now, true, aspect, half);
        double kept = 1.5;
        const bool none = Fit::shapeChanged(kept, std::nan("")) || Fit::shapeChanged(kept, 0) || Fit::shapeChanged(kept, 1 / 0.0);
        CHECK(now.shapes == shapes && !none && kept == 1.5, "a turn, rounding and a frame that is not a number let nothing go (%u times)", now.shapes - shapes);
    }
    std::printf("%d failure(s)\n", failures);
    return failures;
}
