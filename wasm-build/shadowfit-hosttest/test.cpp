// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1415: host test of the web build's sun shadow fit (openmw/components/sceneutil/webshadowfit.hpp).
// Built and run by server/test/shadowfit.test.ts with the host g++ (no OSG, no engine build):
//   g++ -std=c++20 -I openmw wasm-build/shadowfit-hosttest/test.cpp && ./a.out
// It builds the main view's frustum the way MWShadowTechnique does (eye, yaw, pitch, fov, near, far;
// center = the middle of the 8 corners), the fixed light basis of computeShadowCameraSettings (side
// = lightDir x worldUp), and the light-space map of a world point: (p.side - (origin + cx)) / half.
// Each check prints one line; the exit code is the number of failures.

#include <components/sceneutil/webshadowfit.hpp>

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
    V cross(V o) const { return { y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x }; }
    double len() const { return std::sqrt(dot(*this)); }
    V norm() const { return *this * (1.0 / len()); }
};

struct Frustum
{
    std::vector<V> corners;
    V center;
};

static constexpr double kPi = 3.14159265358979323846;

static Frustum makeFrustum(V eye, double yawDeg, double pitchDeg, double fovY, double aspect, double n, double f)
{
    const double yaw = yawDeg * kPi / 180.0, pitch = pitchDeg * kPi / 180.0;
    const V fwd { std::sin(yaw) * std::cos(pitch), std::cos(yaw) * std::cos(pitch), std::sin(pitch) };
    const V right = fwd.cross(V { 0, 0, 1 }).norm();
    const V up = right.cross(fwd);
    Frustum fr;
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

static Basis lightBasis(V dir)
{
    Basis b;
    b.dir = dir.norm();
    V worldUp { 0, 0, 1 };
    if (std::abs(b.dir.dot(worldUp)) > 0.99)
        worldUp = { 0, 1, 0 };
    b.side = b.dir.cross(worldUp).norm();
    b.up = b.side.cross(b.dir);
    return b;
}

// The shadow map's world-space origin along side/up (the left/bottom edge) and its texel.
struct Map
{
    double ox, oy, texel, half;
};

static Map newFit(const Frustum& fr, const Basis& b, double& latch, double res)
{
    double radius = 0;
    for (const V& p : fr.corners)
        radius = std::max(radius, (p - fr.center).len());
    const Fit::Ortho o = Fit::fit(fr.center.dot(b.side), fr.center.dot(b.up), 0, 0, radius, res, latch);
    return { fr.center.dot(b.side) + o.xMin, fr.center.dot(b.up) + o.yMin, o.texel, o.half };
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

int main()
{
    const double res = 2048, fov = 60, aspect = 16.0 / 9.0, n = 1, f = 7168; // high tier: 2048 map, ~100 m
    const V eye { -11380.3, -71530.7, 210.4 }; // Seyda Neen, not on any grid
    const Basis sun = lightBasis(V { 0.35, -0.42, -0.84 });

    // Turning 360 degrees in place, several pitches.
    {
        double latch = 0, worst = 0, halfMin = 1e30, halfMax = 0;
        const Map ref = newFit(makeFrustum(eye, 0, -10, fov, aspect, n, f), sun, latch, res);
        for (double pitch : { -30.0, -10.0, 0.0, 15.0 })
            for (double yaw = 0; yaw < 360; yaw += 0.7)
            {
                const Map m = newFit(makeFrustum(eye, yaw, pitch, fov, aspect, n, f), sun, latch, res);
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
        double latch = 0, worst = 0;
        const Map ref = newFit(makeFrustum(eye, 30, -10, fov, aspect, n, f), sun, latch, res);
        for (int i = 1; i < 400; ++i)
        {
            const V p = eye + V { 0.37 * i, 1.13 * i, 0.05 * i };
            worst = std::max(worst, gridOffsetTexels(newFit(makeFrustum(p, 30, -10, fov, aspect, n, f), sun, latch, res), ref));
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
                    double latch = 0;
                    const Map ref = newFit(makeFrustum(eye, 0, 0, fov, aspect, n, far), b, latch, r);
                    for (double yaw = 0; yaw < 360; yaw += 5)
                        if (gridOffsetTexels(newFit(makeFrustum(eye, yaw, -20, fov, aspect, n, far), b, latch, r), ref) > 1e-6)
                            ++bad;
                }
        CHECK(bad == 0, "every map size, distance and sun elevation holds the grid while turning (%d off)", bad);
    }
    // The fit still covers the whole view frustum (no lost shadows at the frame edges).
    {
        double latch = 0;
        int outside = 0;
        for (double yaw = 0; yaw < 360; yaw += 3)
        {
            const Frustum fr = makeFrustum(eye, yaw, -10, fov, aspect, n, f);
            const Map m = newFit(fr, sun, latch, res);
            for (const V& p : fr.corners)
            {
                const double x = p.dot(sun.side) - m.ox, y = p.dot(sun.up) - m.oy;
                if (x < 0 || y < 0 || x > 2 * m.half || y > 2 * m.half)
                    ++outside;
            }
        }
        CHECK(outside == 0, "the fit covers every frustum corner while turning (%d outside)", outside);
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
    std::printf("%d failure(s)\n", failures);
    return failures;
}
