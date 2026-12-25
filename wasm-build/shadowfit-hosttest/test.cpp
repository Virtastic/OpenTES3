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
            Basis b0 {};
            for (int i = 0; i < 600; ++i)
            {
                const Basis b = lightBasis(sunAt(hour + i / 60.0 * 30.0 / 3600.0));
                const V walked = eye + V { 3.1 * i, 1.7 * i, 0.05 * i }; // over 200 units a second
                const Frustum still = makeFrustum(eye, 30, -10, fov, aspect, n, shortFar);
                const Map z = zeroFit(still, b, zero, res), s = newFit(still, b, stand, res),
                          t = newFit(makeFrustum(eye, 1.5 * i, -10, fov, aspect, n, shortFar), b, turn, res),
                          w = newFit(makeFrustum(walked, 30, -10, fov, aspect, n, shortFar), b, walk, res);
                if (i)
                {
                    ++frames;
                    // How far the zero point's pattern really ran, whole texels included.
                    const double ran = std::max(std::abs(eye.dot(b.side) - eye.dot(b0.side)), std::abs(eye.dot(b.up) - eye.dot(b0.up))) / z.texel;
                    zeroWorst = std::max(zeroWorst, ran);
                    zeroSum += ran;
                    zeroLost += patternStep(z0, b0, z, b, eye + V { 0, 0, -128 }) > 0.05;
                    for (V d : { V { 0, 0, -128 }, V { 200, 0, -128 }, V { 0, -200, -128 }, V { -140, 140, -128 } })
                    {
                        standing = std::max(standing, patternStep(s0, b0, s, b, eye + d));
                        turning = std::max(turning, patternStep(t0, b0, t, b, eye + d));
                        walking = std::max(walking, patternStep(w0, b0, w, b, walked + d));
                    }
                    far1000 = std::max(far1000, patternStep(s0, b0, s, b, eye + V { 700, 700, -128 }));
                }
                z0 = z, s0 = s, t0 = t, w0 = w, b0 = b;
            }
        }
        CHECK(zeroWorst > 5 && zeroLost > frames / 2,
            "a grid laid out from the world's zero point runs %.1f texels a frame (mean %.1f); %d of %d frames show it",
            zeroWorst, zeroSum / frames, zeroLost, frames);
        CHECK(standing < 0.05, "standing under a moving sun the pattern stays on the ground (worst %.3f texel a frame, 1000 units off %.3f)", standing, far1000);
        CHECK(turning < 0.05, "turning under a moving sun too (worst %.3f)", turning);
        CHECK(walking < 0.05, "walking under a moving sun too, with no jump anywhere (worst %.3f)", walking);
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
    std::printf("%d failure(s)\n", failures);
    return failures;
}
