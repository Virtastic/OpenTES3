// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2583: the count of a frame's draws by pass and kind (gen/wg_count.hpp).

#include "../gen/wg_count.hpp"
#include "check.hpp"

#include <initializer_list>

using namespace omw::wg::count;

namespace
{
    // MWRender::VisMask (vismask.hpp)
    constexpr std::uint32_t Effect = 1 << 1, Actor = 1 << 3, Player = 1 << 4, Sky = 1 << 5, Water = 1 << 6,
                            SimpleWater = 1 << 7, Terrain = 1 << 8, FirstPerson = 1 << 9, Object = 1 << 10,
                            Static = 1 << 11, Weather = 1 << 13, Scene = 1 << 14, Gui = 1 << 15, Particle = 1 << 16,
                            Plants = 1 << 20, None = ~0u;
    const Masks kMasks{ Actor | Player | FirstPerson, Object, Static, Terrain, Plants, Particle | Weather, Effect, Sky,
        Water | SimpleWater, Gui };

    Kind of(std::initializer_list<std::uint32_t> path, bool near = false)
    {
        KindWalk w(kMasks);
        for (const std::uint32_t m : path)
            w.step(m, [&] { return near; });
        return w.kind();
    }

    void kinds()
    {
        const std::uint32_t root = Terrain | Static | Plants; // quadtreeworld.cpp ors its chunk managers' in
        CHECK(of({ None, Scene, root, Static, None }, true) == Kind::PagedNear);
        CHECK(of({ None, Scene, root, Static, None }, false) == Kind::PagedFar);
        CHECK(of({ None, Scene, None, Static, None }, true) == Kind::LiveStatic);
        CHECK(of({ None, Scene, root, Plants, None }) == Kind::Plants);
        CHECK(of({ None, Scene, root, Terrain }) == Kind::Ground);
        CHECK(of({ None, Scene, Terrain, None, Terrain }) == Kind::Ground); // terraingrid.cpp: no paging
        CHECK(of({ None, Scene, None, Object, None }) == Kind::LiveObject);
        CHECK(of({ None, Scene, Actor, None, Object }) == Kind::Actor); // what an actor holds
        CHECK(of({ None, Scene, Player, None }) == Kind::Actor);
        CHECK(of({ None, FirstPerson, None }) == Kind::Actor);
        CHECK(of({ None, Scene, Object, None, Particle }) == Kind::Particles); // a torch's flame
        CHECK(of({ None, Scene, Effect, None }) == Kind::Particles);
        CHECK(of({ None, Sky, None }) == Kind::Sky);
        CHECK(of({ None, Sky, Weather }) == Kind::Particles); // rain
        CHECK(of({ None, Scene, SimpleWater }) == Kind::Water);
        CHECK(of({ Gui, None }) == Kind::Interface);
        CHECK(of({ None, None }) == Kind::Other);
    }

    void passes()
    {
        CHECK(passOf("SceneCam") == Pass::Scene);
        CHECK(passOf("ShadowCamera") == Pass::Shadow0);
        CHECK(passOf("ReflectionCamera") == Pass::Reflection);
        CHECK(passOf("RefractionCamera") == Pass::Refraction);
        CHECK(passOf("LocalMap") == Pass::Other);
        CHECK(passOf("") == Pass::Other);
    }

    void triangles()
    {
        CHECK(trianglesOf(4, 9) == 3);
        CHECK(trianglesOf(5, 5) == 3);
        CHECK(trianglesOf(6, 2) == 0);
        CHECK(trianglesOf(7, 8) == 4);
        CHECK(trianglesOf(8, 6) == 4);
        CHECK(trianglesOf(1, 100) == 0); // lines
    }

    void window()
    {
        Table t;
        CHECK(!t.frame(100.0)); // the first frame starts it
        CHECK(t.json() == "{\"frames\":0,\"shadowWidths\":[],\"rows\":[]}");
        for (int i = 1; i <= 2; ++i)
        {
            Cell& c = t.at(Pass::Scene, Kind::PagedNear, Surface::Solid);
            c.leaves += 10;
            c.kept += 9;
            c.triangles += 5000;
            t.at(Pass::Other, Kind::Other, Surface::Blended).leaves += 1; // the last cell
            t.at(Pass::Other, Kind::Other, Surface::Blended).untold += 1;
            CHECK(t.frame(100.0 + 2500.0 * i) == (i == 2));
        }
        CHECK(t.json()
            == "{\"frames\":2,\"shadowWidths\":[],\"rows\":[{\"pass\":\"scene\",\"kind\":\"pagedNear\",\"surface\":\"solid\",\"leaves\":10.0,"
               "\"kept\":9.0,\"triangles\":5000,\"untold\":0.0},{\"pass\":\"other\",\"kind\":\"other\",\"surface\":"
               "\"blended\",\"leaves\":1.0,\"kept\":0.0,\"triangles\":0,\"untold\":1.0}]}");
        t.restart(5100.0);
        CHECK(t.json() == "{\"frames\":0,\"shadowWidths\":[],\"rows\":[]}");
    }
}

namespace
{
    void shadowMaps()
    {
        Table t;
        t.frame(0.0);
        int cameras[5];
        CHECK(t.shadowPass(&cameras[0], 1024.0) == Pass::Shadow0);
        CHECK(t.shadowPass(&cameras[1], 8192.4) == Pass::Shadow1);
        CHECK(t.shadowPass(&cameras[0], 1025.0) == Pass::Shadow0); // the next frame
        CHECK(t.json() == "{\"frames\":0,\"shadowWidths\":[1025,8192],\"rows\":[]}");
        t.shadowPass(&cameras[2], 1.0);
        t.shadowPass(&cameras[3], 1.0);
        CHECK(t.shadowPass(&cameras[4], 1.0) == Pass::Shadow3); // no fifth
        t.restart(1.0);
        CHECK(t.shadowPass(&cameras[4], 1.0) == Pass::Shadow0);
    }
}

namespace
{
    Fresh fresh(std::uint32_t mask, bool paged, bool near, Surface surface, std::uint32_t mode, std::uint64_t vertices)
    {
        Fresh f;
        f.mask = mask;
        f.paged = paged;
        f.near = near;
        f.surface = surface;
        f.mode = mode;
        f.vertices = vertices;
        return f;
    }

    // What the new path drew stands in the row that the same shape has when today's path draws it (the masks as in kinds()).
    void freshKinds()
    {
        const std::uint32_t root = Terrain | Static | Plants;
        const auto kind = [](std::uint32_t mask, bool paged, bool near) {
            return kindOf(kMasks, fresh(mask, paged, near, Surface::Solid, 4, 3));
        };
        CHECK(kind(Static, true, true) == of({ None, Scene, root, Static, None }, true));
        CHECK(kind(Static, true, false) == of({ None, Scene, root, Static, None }, false));
        CHECK(kind(Static, false, true) == of({ None, Scene, None, Static, None }, true)); // every live object is of the active cells
        CHECK(kind(Object, false, true) == of({ None, Scene, None, Object, None }));
        CHECK(kind(Terrain, true, false) == of({ None, Scene, root, Terrain }));
        CHECK(kind(0, false, false) == Kind::Other);
    }

    // The same frame twice: all of it leaves, then the still part of it by the new path. The triangles are the same, row by row.
    void sameSums()
    {
        struct Shape
        {
            std::uint32_t mask;
            bool paged, near;
            Surface surface;
            std::uint32_t mode;
            std::uint64_t vertices;
        };
        const Shape shapes[] = {
            { Static, true, true, Surface::Solid, 4, 300 }, { Static, true, true, Surface::Solid, 5, 52 },
            { Static, true, true, Surface::Cutout, 4, 30 }, { Static, true, false, Surface::Solid, 4, 600 },
            { Static, false, true, Surface::Solid, 4, 90 }, { Object, false, true, Surface::Solid, 4, 60 },
            { Terrain, true, false, Surface::Solid, 4, 1536 }, { Terrain, true, false, Surface::Blended, 4, 1536 },
        };
        Table old, now;
        old.frame(0.0);
        now.frame(0.0);
        for (const Pass pass : { Pass::Scene, Pass::Shadow1 })
            for (const Shape& s : shapes)
            {
                const Fresh f = fresh(s.mask, s.paged, s.near, s.surface, s.mode, s.vertices);
                Cell& leaf = old.at(pass, kindOf(kMasks, f), s.surface);
                ++leaf.leaves;
                leaf.triangles += trianglesOf(s.mode, s.vertices);
                now.add(pass, kMasks, f);
            }
        for (std::size_t p = 0; p < std::size_t(Pass::Count); ++p)
            for (std::size_t k = 0; k < std::size_t(Kind::Count); ++k)
                for (std::size_t s = 0; s < std::size_t(Surface::Count); ++s)
                {
                    const Cell& a = old.at(Pass(p), Kind(k), Surface(s));
                    const Cell& b = now.at(Pass(p), Kind(k), Surface(s));
                    CHECK(a.triangles + a.freshTriangles == b.triangles + b.freshTriangles);
                    CHECK(b.leaves == 0 && b.triangles == 0 && a.fresh == 0); // never in both columns
                    CHECK(a.leaves == b.fresh); // one primitive set each, here
                }
        CHECK(now.at(Pass::Scene, Kind::PagedNear, Surface::Solid).fresh == 2);
        CHECK(now.at(Pass::Scene, Kind::PagedNear, Surface::Solid).freshTriangles == 150);
        CHECK(now.at(Pass::Shadow1, Kind::PagedNear, Surface::Cutout).freshTriangles == 10);
        CHECK(now.at(Pass::Scene, Kind::Ground, Surface::Blended).freshTriangles == 512);
    }

    // A row of both paths, one of the new path alone, and one of today's: that one reads as it always did.
    void freshRows()
    {
        Table t;
        t.frame(0.0);
        Cell& c = t.at(Pass::Scene, Kind::PagedNear, Surface::Solid);
        c.leaves = c.kept = 1;
        c.triangles = 7;
        t.add(Pass::Scene, kMasks, fresh(Static, true, true, Surface::Solid, 4, 30));
        t.add(Pass::Shadow0, kMasks, fresh(Static, true, false, Surface::Solid, 4, 60));
        t.at(Pass::Scene, Kind::Sky, Surface::Blended).leaves = 1;
        CHECK(t.frame(5000.0));
        CHECK(t.json()
            == "{\"frames\":1,\"shadowWidths\":[],\"rows\":[{\"pass\":\"scene\",\"kind\":\"pagedNear\",\"surface\":\"solid\",\"leaves\":1.0,"
               "\"kept\":1.0,\"triangles\":7,\"untold\":0.0,\"fresh\":1.0,\"freshTriangles\":10},{\"pass\":\"scene\",\"kind\":\"sky\","
               "\"surface\":\"blended\",\"leaves\":1.0,\"kept\":0.0,\"triangles\":0,\"untold\":0.0},{\"pass\":\"shadow0\",\"kind\":"
               "\"pagedFar\",\"surface\":\"solid\",\"leaves\":0.0,\"kept\":0.0,\"triangles\":0,\"untold\":0.0,\"fresh\":1.0,"
               "\"freshTriangles\":20}]}");
        t.restart(0.0);
        CHECK(t.json() == "{\"frames\":0,\"shadowWidths\":[],\"rows\":[]}");
    }
}

int main()
{
    freshKinds();
    sameSums();
    freshRows();
    shadowMaps();
    kinds();
    passes();
    triangles();
    window();
    return CHECK_DONE();
}
