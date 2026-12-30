// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_STARFIELD_H
#define OPENMW_MWRENDER_STARFIELD_H

#include <algorithm>
#include <cmath>
#include <vector>

/// OT3-3716, [Shaders] web star quads: THE SMALL STARS AS A MESH. sky.frag's omwStarField works out a star in every pixel of the
/// night sky, some 1.5 ms of a weak laptop's graphics card, so low has no small stars. Here the same stars are found once, at the
/// start: a small quad for each, and a fine band for the Milky Way, one draw. What has no star costs nothing.
/// Line for line omwStarField: whoever changes one changes the other (server/test/starlite.test.ts holds them together).
/// Plain floats: that test compiles this file by itself.
namespace MWRender::StarField
{
    inline constexpr int sGrid = 64; // STAR_GRID
    inline constexpr float sShare = 0.035f; // STAR_SHARE
    inline constexpr float sRadius = 0.0015f; // STAR_RADIUS
    /// Half a quad's side, in star radii. A star is drawn 1.4 pixels wide at least, so this is enough from some 360 lines on.
    inline constexpr float sQuad = 3.f;
    inline constexpr float sWayStep = 1.5f; // degrees between the points of the Milky Way
    inline constexpr float sWayReach = 18.f; // degrees to either side; at the rim it is a third of a step of 255

    struct Vec
    {
        float x = 0.f, y = 0.f, z = 0.f;
    };

    inline Vec operator+(Vec a, Vec b) { return { a.x + b.x, a.y + b.y, a.z + b.z }; }
    inline Vec operator*(Vec a, float s) { return { a.x * s, a.y * s, a.z * s }; }
    inline float dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
    inline Vec cross(Vec a, Vec b) { return { a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x }; }
    inline Vec unit(Vec a) { return a * (1.f / std::sqrt(dot(a, a))); }

    struct Point
    {
        Vec mAt; // the direction, about unit length
        Vec mColour;
        float mAlpha = 0.f;
        float mU = 0.f, mV = 0.f; // star radii from the star's middle; 0 for the Milky Way
    };

    struct Mesh
    {
        std::vector<Point> mPoints;
        std::vector<unsigned short> mTriangles;
        int mStars = 0;
    };

    inline float hash(Vec p) // omwStarHash
    {
        const auto fract = [](float v) { return v - std::floor(v); };
        p = { fract(p.x * 0.1031f), fract(p.y * 0.1031f), fract(p.z * 0.1031f) };
        const float d = p.x * (p.z + 31.32f) + p.y * (p.y + 31.32f) + p.z * (p.x + 31.32f);
        p = { p.x + d, p.y + d, p.z + d };
        return fract((p.x + p.y) * p.z);
    }

    /// The dome's fade at the horizon (createStarDome's rows): nothing at 2 degrees, all from 14 on.
    inline float fade(Vec at)
    {
        const float degrees = std::asin(std::clamp(at.z, -1.f, 1.f)) * 57.29578f;
        return std::clamp((degrees - 2.f) / 12.f, 0.f, 1.f);
    }

    inline Vec milkyWay(Vec d)
    {
        const float off = dot(d, { 0.349f, 0.549f, 0.759f }) / 0.16f;
        const float drift = std::sin(dot(d, { 6.f, -4.f, 3.f }) + 2.4f * std::sin(dot(d, { -5.f, 9.f, 4.f })));
        const float dust = 0.6f + 0.4f * drift * std::sin(dot(d, { 11.f, 5.f, -8.f }) + 1.9f * drift);
        return Vec{ 0.55f, 0.6f, 0.75f } * (std::exp(-off * off) * dust * 0.06f);
    }

    inline void addStar(Mesh& mesh, Vec centre, Vec colour)
    {
        const float alpha = fade(centre);
        if (alpha <= 0.f)
            return;
        const Vec right = unit(cross(std::abs(centre.z) < 0.9f ? Vec{ 0.f, 0.f, 1.f } : Vec{ 1.f, 0.f, 0.f }, centre));
        const Vec up = cross(centre, right);
        const auto first = static_cast<unsigned short>(mesh.mPoints.size());
        for (int i = 0; i < 4; ++i)
        {
            const float u = i == 0 || i == 3 ? -sQuad : sQuad, v = i < 2 ? -sQuad : sQuad;
            mesh.mPoints.push_back({ centre + right * (u * sRadius) + up * (v * sRadius), colour, alpha, u, v });
        }
        for (int i : { 0, 1, 2, 0, 2, 3 })
            mesh.mTriangles.push_back(static_cast<unsigned short>(first + i));
        ++mesh.mStars;
    }

    inline void addMilkyWay(Mesh& mesh)
    {
        const Vec pole = unit({ 0.349f, 0.549f, 0.759f });
        const Vec a = unit(cross(pole, { 0.f, 0.f, 1.f })), b = cross(pole, a);
        constexpr int around = static_cast<int>(360.f / sWayStep), rows = static_cast<int>(2.f * sWayReach / sWayStep) + 1;
        constexpr float radians = 0.017453293f;
        std::vector<int> place(static_cast<size_t>(around * rows), -1);
        const auto direction = [&](int along, int row) {
            const float t = static_cast<float>(along) * sWayStep * radians;
            const float beside = (static_cast<float>(row) * sWayStep - sWayReach) * radians;
            return (a * std::cos(t) + b * std::sin(t)) * std::cos(beside) + pole * std::sin(beside);
        };
        const auto point = [&](int along, int row) {
            int& at = place[static_cast<size_t>((along % around) * rows + row)];
            if (at < 0)
            {
                at = static_cast<int>(mesh.mPoints.size());
                const Vec d = direction(along % around, row);
                mesh.mPoints.push_back({ d, milkyWay(d), fade(d), 0.f, 0.f });
            }
            return static_cast<unsigned short>(at);
        };
        for (int along = 0; along < around; ++along)
            for (int row = 0; row + 1 < rows; ++row)
            {
                if (fade(direction(along, row)) + fade(direction(along + 1, row)) + fade(direction(along, row + 1))
                        + fade(direction(along + 1, row + 1))
                    <= 0.f)
                    continue; // under the horizon
                const unsigned short p = point(along, row), q = point(along + 1, row), r = point(along + 1, row + 1),
                                     s = point(along, row + 1);
                for (unsigned short v : { p, q, r, p, r, s })
                    mesh.mTriangles.push_back(v);
            }
    }

    inline Mesh build()
    {
        Mesh mesh;
        addMilkyWay(mesh);
        for (int side = 0; side < 6; ++side)
            for (int i = -sGrid; i < sGrid; ++i)
                for (int j = -sGrid; j < sGrid; ++j)
                {
                    const Vec key{ static_cast<float>(i) + 97.f, static_cast<float>(j) + 97.f, static_cast<float>(side) * 41.f + 13.f };
                    const auto more = [&](float by) { return hash({ key.x + by, key.y + by, key.z + by }); };
                    if (!(hash(key) < sShare))
                        continue;
                    const float u = (static_cast<float>(i) + 0.5f + 0.6f * (more(17.f) - 0.5f)) / sGrid;
                    const float v = (static_cast<float>(j) + 0.5f + 0.6f * (more(43.f) - 0.5f)) / sGrid;
                    const float out = side % 2 == 0 ? -1.f : 1.f;
                    const Vec centre = unit(side < 2 ? Vec{ u, v, out } : side < 4 ? Vec{ out, u, v } : Vec{ u, out, v });
                    const float bright = more(71.f), warm = more(5.f);
                    const float shine = 0.18f + 0.82f * bright * bright * bright * bright;
                    const Vec cold{ 0.72f, 0.82f, 1.f }, gold{ 1.f, 0.86f, 0.72f };
                    addStar(mesh, centre, (cold * (1.f - warm) + gold * warm) * shine);
                }
        return mesh;
    }
}

#endif
