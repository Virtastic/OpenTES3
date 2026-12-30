// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// osg/gen_ground_osg.cpp with OSG's own nodes (OT3-2602): built and run by build.sh beside gen_world_osg_test.cpp. The promise: in
// every frame each piece of ground in the view comes from exactly one path, with all of its passes, while pieces come in, go, and
// give way to others of another detail. TerrainDrawable is the engine's class; the few members that need its light manager and its
// composite maps are stand-ins here, and what its accept() does with the claimed flag is server/test/webgpu-genground.test.ts's.
#include "../../gen/gen_pack.hpp" // before OSG

#include "../../osg/gen_ground_osg.hpp"
#include "../../test/check.hpp"

#include <components/sceneutil/positionattitudetransform.hpp>
#include <components/terrain/terraindrawable.hpp>

#include <osg/ClusterCullingCallback>
#include <osg/PrimitiveSet>

#include <map>
#include <random>
#include <set>

namespace SceneUtil
{
    class LightListCallback : public osg::Referenced
    {
    };
}
namespace Terrain
{
    class CompositeMap : public osg::Referenced
    {
    };
    class CompositeMapRenderer : public osg::Referenced
    {
    };
    TerrainDrawable::TerrainDrawable() = default;
    TerrainDrawable::~TerrainDrawable() = default;
    TerrainDrawable::TerrainDrawable(const TerrainDrawable& c, const osg::CopyOp& op)
        : osg::Geometry(c, op)
    {
    }
    void TerrainDrawable::accept(osg::NodeVisitor& nv) { osg::Geometry::accept(nv); }
    void TerrainDrawable::compileGLObjects(osg::RenderInfo&) const {}
    void TerrainDrawable::setPasses(const PassVector& p) { mPasses = p; }
    void TerrainDrawable::setLightListCallback(SceneUtil::LightListCallback* c) { mLightListCallback = c; }
}

using namespace omw::gen;
using Pat = SceneUtil::PositionAttitudeTransform;
using Piece = Terrain::TerrainDrawable;

namespace
{
    constexpr unsigned kTerrain = 1 << 8;
    enum Kind : std::uint64_t // of a pass, as MaterialDesc::state
    {
        One = kStateGround | 3ull << 3, // LEQUAL
        First = One | kStateBlendFirst,
        Add = kStateGround | 2ull << 3 | kStateBlendAdd, // EQUAL
    };

    struct Table : GroundMaterials
    {
        std::map<const osg::StateSet*, std::uint64_t> kinds;
        std::map<std::uint32_t, std::uint64_t> out; // handles in use
        std::set<const osg::StateSet*> never, notYet;
        const osg::StateSet* root = nullptr;
        std::uint32_t next = 0;
        int asked = 0;
        MaterialHandle acquireGround(const std::vector<const osg::StateSet*>& chain, const osg::Geometry&, bool& later) override
        {
            ++asked;
            MaterialHandle h;
            CHECK(chain.size() == 2 && chain[0] == root && kinds.count(chain[1]));
            if (notYet.count(chain[1]))
                later = true;
            if (never.count(chain[1]) || notYet.count(chain[1]))
                return h;
            h.slot = next++;
            out[h.slot] = kinds[chain[1]];
            return h;
        }
        std::uint64_t stateOf(MaterialHandle h) const override
        {
            const auto it = out.find(h.slot);
            return it == out.end() ? 0 : it->second;
        }
    };

    struct Scene
    {
        World world;
        Table table;
        GroundOsg side{ world, table, kTerrain };
        osg::ref_ptr<osg::StateSet> root = new osg::StateSet;
        std::vector<osg::ref_ptr<osg::Group>> view;
        std::map<std::uint32_t, std::pair<std::uint32_t, Group>> told;
        std::map<std::uint32_t, int> age;
        int bad = 0, frame = 0;
        std::size_t byNew = 0, byOld = 0, gaveBack = 0;
        bool indoors = false; // the view is not walked, whatever `view` holds
        double clock = 0;

        Scene() { table.root = root; }
        osg::ref_ptr<osg::Group> piece(float x, std::vector<std::uint64_t> kinds, bool lit = true)
        {
            osg::ref_ptr<Piece> p = new Piece;
            osg::ref_ptr<osg::Vec3Array> v = new osg::Vec3Array;
            for (int i = 0; i < 4; ++i)
                v->push_back(osg::Vec3f(i & 1 ? 1024.f : -1024.f, i & 2 ? 1024.f : -1024.f, 10.f * i));
            p->setVertexArray(v);
            osg::ref_ptr<osg::DrawElementsUShort> e = new osg::DrawElementsUShort(GL_TRIANGLES);
            for (int i : { 0, 1, 2, 2, 1, 3 })
                e->push_back(i);
            p->addPrimitiveSet(e);
            p->setStateSet(root);
            Piece::PassVector passes;
            for (std::uint64_t k : kinds)
            {
                passes.push_back(new osg::StateSet);
                table.kinds[passes.back()] = k;
            }
            p->setPasses(passes);
            if (lit)
                p->setLightListCallback(new SceneUtil::LightListCallback);
            p->setNodeMask(kTerrain);
            osg::ref_ptr<Pat> place = new Pat;
            place->setPosition(osg::Vec3f(x, 0, 0));
            place->addChild(p);
            place->addChild(new osg::Group); // its paging chunk
            return place;
        }
        static Piece& of(osg::Group& place) { return static_cast<Piece&>(*place.getChild(0)); }
        static std::uint64_t key(osg::Group& place) { return reinterpret_cast<std::uintptr_t>(static_cast<const osg::Geometry*>(&of(place))); }
        bool claimed(osg::Group& place) const
        {
            const std::uint32_t slot = world.slotFor(key(place));
            return slot != kNone && world.takes(slot);
        }

        void step()
        {
            ++frame;
            std::vector<Answer> answers;
            for (auto& [slot, t] : told)
                if (++age[slot] == 2)
                {
                    Answer a;
                    a.group.slot = slot;
                    a.group.serial = t.first;
                    a.state = Readiness::Ready;
                    answers.push_back(a);
                }
            world.answers(answers);
            side.feed();
            const WorldFrame f = world.beginFrame([&](std::uint64_t k) { return side.look(k); }, World::kChecksPerFrame, clock);
            for (const MaskWrite& w : f.masks)
                CHECK(side.write(w));
            if (f.changes.everythingLeft)
                told.clear();
            for (const GroupHandle& h : f.changes.left)
                told.erase(h.slot);
            for (const auto& e : f.changes.entered)
            {
                told[e.handle.slot] = { e.handle.serial, e.group };
                age[e.handle.slot] = 0;
            }
            for (std::uint64_t k : f.released)
                CHECK(side.release(k));
            for (const MaterialHandle& h : f.unused)
                CHECK(table.out.erase(h.slot) == 1); // each once
            gaveBack += f.gaveBack.size();
            if (indoors)
            {
                for (const auto& [slot, t] : told)
                    bad += world.takes(slot); // the street is not in a room's picture
                return;
            }

            std::vector<osg::Group*> places;
            for (const auto& p : view)
                places.push_back(p.get());
            std::map<std::uint64_t, bool> old; // what today's path will leave out is settled before its walk
            for (const auto& p : view)
                old[key(*p)] = !of(*p).isClaimed();
            side.inView(places);
            std::vector<std::uint64_t> keys;
            side.addKeys(keys);
            world.setChunks(keys, [&](std::uint64_t k) {
                CHECK(side.has(k));
                return side.read(k);
            });
            std::map<std::uint64_t, int> drawn;
            for (const auto& [slot, t] : told)
            {
                if (!world.takes(slot))
                    continue;
                CHECK(side.kindOf(slot) == kTerrain);
                const std::uint64_t k = world.keyOf(slot);
                ++drawn[k];
                ++byNew;
                for (const auto& p : view)
                    if (key(*p) == k)
                    {
                        const Piece& piece = of(*p);
                        bool same = t.second.parts.size() == piece.getPasses().size()
                            && t.second.origin[0] == static_cast<Pat&>(*p).getPosition().x() && t.second.origin[1] == 0;
                        for (std::size_t i = 0; same && i < t.second.parts.size(); ++i) // all passes, in their order
                            same = table.stateOf(t.second.parts[i].material) == table.kinds.at(piece.getPasses()[i].get())
                                && t.second.parts[i].mesh.geometryId == k;
                        if (!same && ++bad < 10)
                            std::printf("frame %d: a piece with other passes or elsewhere\n", frame);
                    }
            }
            for (const auto& p : view)
            {
                CHECK(of(*p).getNodeMask() == kTerrain); // never touched: shadows, water and the map find it as ever
                byOld += old[key(*p)];
                if (int(old[key(*p)]) + drawn[key(*p)] != 1 && ++bad < 10)
                    std::printf("frame %d: a piece drawn %d times\n", frame, int(old[key(*p)]) + drawn[key(*p)]);
                drawn.erase(key(*p));
            }
            if (!drawn.empty() && ++bad < 10)
                std::printf("frame %d: a piece that is not in the view\n", frame);
        }
        void steps(int n)
        {
            for (int i = 0; i < n; ++i)
                step();
        }
    };

    void comesAndGoes()
    {
        Scene s;
        const auto a = s.piece(4096, { First, Add, Add }), b = s.piece(12288, { One }, false);
        s.view = { a, b };
        s.steps(6);
        CHECK(s.claimed(*a) && s.claimed(*b) && s.bad == 0 && s.gaveBack == 0 && s.byNew > 0 && s.byOld > 0);
        const Group& near = *s.world.groupOf(Scene::key(*a));
        CHECK(near.parts.size() == 3 && (near.flags & Group_Lit) && !(near.flags & Group_CastsSun) && near.bounds.max[2] == 30.f && near.sphere.r > 1024.f);
        CHECK(!(s.world.groupOf(Scene::key(*b))->flags & Group_Lit));
        // out of the view for a moment, and back: nothing is read again
        const int asked = s.table.asked;
        s.view = { b };
        s.steps(5);
        CHECK(!s.claimed(*a));
        s.view = { a, b };
        s.steps(1);
        CHECK(s.claimed(*a) && s.table.asked == asked);
        // another detail: the four quarters take its place, and it is let go
        s.view = { b, s.piece(3584, { First }), s.piece(4608, { First, Add }) };
        s.steps(int(World::kKeepFrames) + 5);
        CHECK(!Scene::of(*a).isClaimed() && s.side.held() == 3 && s.claimed(*s.view[1]) && s.claimed(*s.view[2]));
        s.view.clear();
        s.steps(int(World::kKeepFrames) + 5);
        CHECK(s.side.held() == 0 && s.table.out.empty() && s.told.empty() && s.bad == 0 && s.gaveBack == 0);
    }

    // Indoors: a piece of ours waits for the player to step out again and is not read a second time. One that stays with today's path is
    // let go: a large one would keep its composite map.
    void indoors()
    {
        Scene s;
        const auto a = s.piece(4096, { First, Add }), large = s.piece(12288, { One }), order = s.piece(20480, { Add, First });
        s.table.never.insert(Scene::of(*large).getPasses()[0]);
        s.view = { a, large, order };
        s.steps(6);
        CHECK(s.claimed(*a) && s.side.held() == 3);
        s.indoors = true;
        s.steps(int(World::kKeepFrames));
        CHECK(s.side.held() == 3); // a loading screen
        s.clock += World::kAwaySeconds / 2;
        s.steps(100);
        CHECK(s.side.held() == 1 && s.world.slotFor(Scene::key(*a)) != kNone && s.table.out.size() == 2);
        const int asked = s.table.asked;
        s.view = { a };
        s.indoors = false;
        s.step();
        CHECK(s.claimed(*a) && s.table.asked == asked);
        s.indoors = true;
        s.steps(int(World::kKeepFrames) + 5);
        CHECK(s.side.held() == 1);
        s.clock += World::kAwaySeconds + 1;
        s.steps(2);
        CHECK(s.side.held() == 0 && s.table.out.empty() && !Scene::of(*a).isClaimed() && s.bad == 0 && s.gaveBack == 0);
        s.indoors = false;
        s.steps(6);
        CHECK(s.claimed(*a) && s.bad == 0);
    }

    // What World counts towards its limit: the shape's own numbers, and for what is not worth keeping more than the limit.
    void counted()
    {
        Scene s;
        const auto a = s.piece(0, { First, Add }), never = s.piece(4096, { One }), callback = s.piece(8192, { One });
        s.table.never.insert(Scene::of(*never).getPasses()[0]);
        Scene::of(*callback).setCullCallback(new osg::NodeCallback);
        s.side.inView({ a.get(), never.get(), callback.get() });
        CHECK(s.side.read(Scene::key(*a)).bytes == 4 * 12 + 6 * 2); // four corners, six indices of two bytes
        CHECK(s.side.read(Scene::key(*never)).bytes > World::kAwayBytes && s.side.read(Scene::key(*callback)).bytes > World::kAwayBytes);
    }

    void staysOld()
    {
        Scene s;
        const auto never = s.piece(0, { First, Add, Add }), order = s.piece(4096, { Add, First }), alien = s.piece(8192, { First, First }),
                   callback = s.piece(12288, { One }), good = s.piece(16384, { First, Add });
        s.table.never.insert(Scene::of(*never).getPasses()[1]);
        Scene::of(*callback).setCullCallback(new osg::NodeCallback);
        s.view = { never, order, alien, callback, good };
        s.steps(8);
        CHECK(!s.claimed(*never) && !s.claimed(*order) && !s.claimed(*alien) && !s.claimed(*callback) && s.claimed(*good));
        CHECK(s.table.out.size() == 2 && s.bad == 0); // what the others had asked for came back
    }

    void later()
    {
        Scene s;
        const auto a = s.piece(0, { First, Add });
        const osg::StateSet* second = Scene::of(*a).getPasses()[1];
        s.table.notYet.insert(second);
        s.view = { a };
        s.steps(5);
        CHECK(!s.claimed(*a) && s.table.out.empty());
        s.table.notYet.clear();
        s.steps(int(GroundOsg::kQuietFrames) + 6);
        CHECK(s.claimed(*a) && s.bad == 0);
        // every shader is made again: old meanwhile, then new
        const int asked = s.table.asked;
        s.side.reread();
        s.steps(1);
        CHECK(!s.claimed(*a));
        s.steps(6);
        CHECK(s.claimed(*a) && s.table.asked == asked + 2 && s.table.out.size() == 2 && s.bad == 0);
    }

    // What nobody announces is found by the check, and the piece is drawn by today's path from then on.
    void found()
    {
        for (int what = 0; what < 3; ++what)
        {
            Scene s;
            const auto a = s.piece(0, { First, Add });
            s.view = { a };
            s.steps(6);
            CHECK(s.claimed(*a));
            Piece& p = Scene::of(*a);
            if (what == 0)
            {
                osg::ref_ptr<osg::StateSet> pass = new osg::StateSet;
                s.table.kinds[pass] = One;
                p.setPasses({ pass });
            }
            if (what == 1)
                p.getVertexArray()->dirty();
            if (what == 2)
                p.getPrimitiveSet(0)->dirty();
            s.world.beginFrame([&](std::uint64_t k) { return s.side.look(k); });
            CHECK(s.world.slotFor(Scene::key(*a)) == kNone);
        }
        // the same piece elsewhere
        Scene s;
        const auto a = s.piece(0, { One });
        s.view = { a };
        s.steps(6);
        static_cast<Pat&>(*a).setPosition(osg::Vec3f(64, 0, 0));
        std::vector<osg::Group*> places{ a.get() };
        s.side.inView(places);
        CHECK(s.world.slotFor(Scene::key(*a)) == kNone);
    }

    // A teleport: many at once, read over several frames, drawn once in each.
    void many()
    {
        Scene s;
        for (int i = 0; i < 150; ++i)
            s.view.push_back(s.piece(1000.f * i, i % 3 ? std::vector<std::uint64_t>{ First, Add } : std::vector<std::uint64_t>{ One }));
        s.step();
        CHECK(s.side.held() == GroundOsg::kNewPieces);
        s.steps(10);
        for (const auto& p : s.view)
            CHECK(s.claimed(*p));
        std::mt19937 random(7);
        const auto all = s.view;
        for (int i = 0; i < 300; ++i)
        {
            s.view.clear();
            for (const auto& p : all)
                if (random() % 4)
                    s.view.push_back(p);
            if (i % 50 == 20)
                s.side.reread();
            if (i % 90 == 30)
                s.world.clear();
            s.step();
        }
        CHECK(s.bad == 0 && s.gaveBack == 0 && s.byNew > 15000 && s.byOld > 0);
    }

    void end()
    {
        osg::ref_ptr<osg::Group> a;
        {
            Scene s;
            a = s.piece(0, { One });
            s.view = { a };
            s.steps(6);
            CHECK(Scene::of(*a).isClaimed());
        }
        CHECK(!Scene::of(*a).isClaimed()); // nobody would draw it
    }
}

int main()
{
    comesAndGoes();
    indoors();
    counted();
    staysOld();
    later();
    found();
    many();
    end();
    return CHECK_DONE();
}
