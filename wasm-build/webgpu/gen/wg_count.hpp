// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2583: what a frame's draws are. Every leaf the bridge draws, by the pass it is drawn in, the kind of
// thing it belongs to, and whether it is solid, cut out (alpha tested) or blended, with the kept ones and the
// triangles. ?wgcount=1 only: walking the node path of every culled drawable costs time, so a run that counts
// is not a run that measures milliseconds.
//
// Published as globalThis.__omwWgCount, means per frame of the last 5 s:
//   { frames, shadowWidths: [units], rows: [{ pass, kind, surface, leaves, kept, triangles, untold }] }
// shadow0..3: the sun's maps, numbered as the window first saw them; shadowWidths says how much world each covers.
// untold: leaves whose triangles are not known here (a skinned body, particles: they draw themselves).
//
// With ?wgen=1 the shapes that the new path drew are no leaves any more. A row that has some says so in two more columns:
//   fresh, freshTriangles: shapes drawn by the new path, after its view test, and their triangles.
// What a frame holds is therefore triangles + freshTriangles, and that is what is compared with a page without ?wgen=1.
// NOT leaves + fresh: a leaf is a drawable, a fresh one is one draw, and a drawable of several primitive sets is one leaf and
// several draws. Nothing is culled or merged on the card, so nothing is counted that is not drawn. What the new path draws beside
// today's picture is not in the table: the shadow maps of lamps (?wglampshadow=, their draws are in __omwWgen.lampShadows).
//
// Pure (test/wg_count_test.cpp). The masks are MWRender::VisMask's, given by the bridge.
#pragma once

#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>

namespace omw::wg::count
{
    enum class Pass : std::uint8_t { Scene, Shadow0, Shadow1, Shadow2, Shadow3, Reflection, Refraction, Other, Count };
    enum class Kind : std::uint8_t
    {
        PagedNear, // merged statics of the cells around the player (the active grid)
        PagedFar, // merged statics beyond them
        LiveStatic, // a node of its own: a static, door or activator outside the paging
        LiveObject, // containers, lights, items, flora to pick
        Actor,
        Ground,
        Plants, // groundcover
        Particles, // and effects, rain and snow
        Sky,
        Water,
        Interface,
        Other,
        Count
    };
    enum class Surface : std::uint8_t { Solid, Cutout, Blended, Count };

    inline const char* name(Pass p)
    {
        constexpr const char* n[] = { "scene", "shadow0", "shadow1", "shadow2", "shadow3", "reflection", "refraction", "other" };
        return p < Pass::Count ? n[std::size_t(p)] : "?";
    }
    inline const char* name(Kind k)
    {
        constexpr const char* n[] = { "pagedNear", "pagedFar", "liveStatic", "liveObject", "actor", "ground", "plants",
            "particles", "sky", "water", "interface", "other" };
        return k < Kind::Count ? n[std::size_t(k)] : "?";
    }
    inline const char* name(Surface s)
    {
        constexpr const char* n[] = { "solid", "cutout", "blended" };
        return s < Surface::Count ? n[std::size_t(s)] : "?";
    }

    // The cameras' names: Constants::SceneCamera, mwshadowtechnique.cpp, water.cpp. Table::shadowPass tells the maps apart.
    inline Pass passOf(std::string_view camera)
    {
        if (camera == "SceneCam")
            return Pass::Scene;
        if (camera == "ShadowCamera")
            return Pass::Shadow0;
        if (camera == "ReflectionCamera")
            return Pass::Reflection;
        if (camera == "RefractionCamera")
            return Pass::Refraction;
        return Pass::Other;
    }

    struct Masks
    {
        std::uint32_t actor = 0, object = 0, still = 0, terrain = 0, plants = 0, particles = 0, effect = 0, sky = 0,
                      water = 0, interface = 0;
    };

    // The kind from the masks on the way down, the root first. A node nobody gave a mask has all bits and says
    // nothing. The first node that says what it is decides (a sword is the actor's, not an object), except that
    // particles are particles wherever they hang. ObjectPaging's chunks are "still" under the terrain's root,
    // which has the terrain's bit beside others; the bridge says whether one is of the active grid (pagedNear).
    class KindWalk
    {
    public:
        explicit KindWalk(const Masks& masks)
            : m(masks)
        {
        }
        // `near`: asked only for a chunk of the paging.
        template <class Near>
        void step(std::uint32_t mask, Near&& near)
        {
            if (mask == ~0u)
                return;
            if (mask & m.particles)
                mParticles = true;
            if (mKind != Kind::Other)
                return;
            if (mask & m.interface)
                mKind = Kind::Interface;
            else if (mask & m.sky)
                mKind = Kind::Sky;
            else if (mask & m.water)
                mKind = Kind::Water;
            else if (mask == m.still)
                mKind = !mUnderTerrain ? Kind::LiveStatic : near() ? Kind::PagedNear : Kind::PagedFar;
            else if (mask == m.plants)
                mKind = Kind::Plants;
            else if (mask == m.terrain && mUnderTerrain)
                mKind = Kind::Ground;
            else if (mask & m.terrain)
                mUnderTerrain = true;
            else if (mask & m.actor)
                mKind = Kind::Actor;
            else if (mask & m.object)
                mKind = Kind::LiveObject;
            else if (mask & m.effect)
                mKind = Kind::Particles;
        }
        Kind kind() const { return mParticles ? Kind::Particles : mKind; }

    private:
        const Masks m;
        Kind mKind = Kind::Other;
        bool mUnderTerrain = false;
        bool mParticles = false;
    };

    // GL's primitive modes (osg::PrimitiveSet::Mode has the same values).
    inline std::uint64_t trianglesOf(std::uint32_t mode, std::uint64_t vertices)
    {
        switch (mode)
        {
            case 4: return vertices / 3; // TRIANGLES
            case 5: // STRIP
            case 6: // FAN
            case 9: return vertices < 3 ? 0 : vertices - 2; // POLYGON
            case 7: return vertices / 4 * 2; // QUADS
            case 8: return vertices < 4 ? 0 : (vertices / 2 - 1) * 2; // QUAD_STRIP
            default: return 0;
        }
    }

    struct Cell
    {
        std::uint64_t leaves = 0, kept = 0, triangles = 0, untold = 0;
        std::uint64_t fresh = 0, freshTriangles = 0; // by the new path
    };

    // A shape that the new path drew. `mask`: of the node that says what it is, as KindWalk would have met it.
    struct Fresh
    {
        std::uint32_t mask = 0;
        bool paged = false, near = false; // of a chunk of the paging; of the active grid
        Surface surface = Surface::Solid;
        std::uint32_t mode = 4; // GL's
        std::uint64_t vertices = 0; // indices
    };
    // The same kind that KindWalk finds for the shape when today's path draws it.
    inline Kind kindOf(const Masks& m, const Fresh& f)
    {
        if (f.mask & m.terrain) // a piece of land is a chunk of the new path too
            return Kind::Ground;
        if (f.mask == m.still)
            return !f.paged ? Kind::LiveStatic : f.near ? Kind::PagedNear : Kind::PagedFar;
        return f.mask & m.object ? Kind::LiveObject : Kind::Other;
    }

    class Table
    {
    public:
        Cell& at(Pass p, Kind k, Surface s)
        {
            return mCells[(std::size_t(p) * std::size_t(Kind::Count) + std::size_t(k)) * std::size_t(Surface::Count)
                + std::size_t(s)];
        }
        void add(Pass p, const Masks& masks, const Fresh& f)
        {
            Cell& c = at(p, kindOf(masks, f), f.surface);
            ++c.fresh;
            c.freshTriangles += trianglesOf(f.mode, f.vertices);
        }
        // Every shadow map is drawn by a camera of the same name: `camera` tells one from another, `width` is the
        // world its map covers. More than four would share the last.
        Pass shadowPass(const void* camera, double width)
        {
            std::size_t i = 0;
            while (i < mShadowCount && mShadows[i] != camera)
                ++i;
            if (i == mShadowCount && mShadowCount < mShadows.size())
                mShadows[mShadowCount++] = camera;
            i = i < mShadows.size() ? i : mShadows.size() - 1;
            mWidths[i] = width;
            return Pass(std::size_t(Pass::Shadow0) + i);
        }
        // A frame begins. True when the window is over: publish json(), then restart().
        bool frame(double nowMs)
        {
            if (mStart < 0)
            {
                restart(nowMs);
                return false;
            }
            ++mFrames; // the one that just ended
            return nowMs - mStart >= 5000.0;
        }
        void restart(double nowMs)
        {
            mCells = {};
            mFrames = 0;
            mShadowCount = 0;
            mStart = nowMs;
        }
        std::string json()
        {
            std::string out = "{\"frames\":" + std::to_string(mFrames) + ",\"shadowWidths\":[";
            for (std::size_t i = 0; i < mShadowCount; ++i)
                out += (i ? "," : "") + std::to_string(std::isfinite(mWidths[i]) ? std::llround(mWidths[i]) : 0);
            out += "],\"rows\":[";
            bool first = true;
            for (std::size_t p = 0; p < std::size_t(Pass::Count); ++p)
                for (std::size_t k = 0; k < std::size_t(Kind::Count); ++k)
                    for (std::size_t s = 0; s < std::size_t(Surface::Count); ++s)
                    {
                        const Cell& c = at(Pass(p), Kind(k), Surface(s));
                        if ((!c.leaves && !c.fresh) || !mFrames)
                            continue;
                        const double n = double(mFrames);
                        char row[256];
                        std::snprintf(row, sizeof row,
                            "%s{\"pass\":\"%s\",\"kind\":\"%s\",\"surface\":\"%s\",\"leaves\":%.1f,\"kept\":%.1f,"
                            "\"triangles\":%.0f,\"untold\":%.1f",
                            first ? "" : ",", name(Pass(p)), name(Kind(k)), name(Surface(s)), double(c.leaves) / n,
                            double(c.kept) / n, double(c.triangles) / n, double(c.untold) / n);
                        out += row;
                        if (c.fresh)
                        {
                            std::snprintf(row, sizeof row, ",\"fresh\":%.1f,\"freshTriangles\":%.0f", double(c.fresh) / n,
                                double(c.freshTriangles) / n);
                            out += row;
                        }
                        out += '}';
                        first = false;
                    }
            return out + "]}";
        }

    private:
        std::array<Cell, std::size_t(Pass::Count) * std::size_t(Kind::Count) * std::size_t(Surface::Count)> mCells{};
        std::array<const void*, 4> mShadows{};
        std::array<double, 4> mWidths{};
        std::size_t mShadowCount = 0;
        std::uint64_t mFrames = 0;
        double mStart = -1.0;
    };
}
