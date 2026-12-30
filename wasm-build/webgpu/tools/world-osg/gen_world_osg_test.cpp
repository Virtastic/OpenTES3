// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// osg/gen_world_osg.cpp with OSG's own nodes (OT3-2592): built and run by build.sh, not by the server's
// tests, because it needs OSG's source. The promise is tested as it will be kept: a visitor without the claimed bit
// stands for the main cull of the old path, the groups of World for the new one, and in every frame each shape of the
// scene must come from exactly one of them, at its place.
#include "../../osg/gen_world_osg.hpp"
#include "../../test/check.hpp"

#include <components/sceneutil/positionattitudetransform.hpp>

#include <osg/AlphaFunc>
#include <osg/BlendFunc>
#include <osg/Depth>
#include <osg/LOD>
#include <osg/MatrixTransform>
#include <osg/NodeVisitor>
#include <osg/observer_ptr>
#include <osg/PolygonOffset>
#include <osg/Switch>
#include <osg/TexMat>
#include <osg/Texture2D>
#include <osg/Uniform>

#include <map>
#include <random>
#include <set>

// As the engine's (its own needs the light manager): found by its name.
namespace SceneUtil
{
    class LightListCallback : public osg::NodeCallback
    {
    public:
        LightListCallback() = default;
        LightListCallback(const LightListCallback& c, const osg::CopyOp& op)
            : osg::Object(c, op)
            , osg::Callback(c, op)
            , osg::NodeCallback(c, op)
        {
        }
        META_Object(SceneUtil, LightListCallback)
    };
}

using namespace omw::gen;
using Pat = SceneUtil::PositionAttitudeTransform;

namespace
{
    constexpr unsigned kObject = 1 << 10, kStatic = 1 << 11, kClaimed = 1 << 21;

    osg::ref_ptr<osg::Geometry> shape(int seed, bool solid = true)
    {
        osg::ref_ptr<osg::Geometry> g = new osg::Geometry;
        osg::ref_ptr<osg::Vec3Array> v = new osg::Vec3Array;
        const float s = 1.f + seed % 7;
        for (int i = 0; i < 4; ++i)
            v->push_back(osg::Vec3f(i & 1 ? s : -s, i & 2 ? 2 * s : 0, float(seed % 5) + i));
        g->setVertexArray(v);
        g->addPrimitiveSet(new osg::DrawArrays(GL_TRIANGLE_STRIP, 0, 4));
        osg::StateSet& set = *g->getOrCreateStateSet();
        osg::ref_ptr<osg::Texture2D> t = new osg::Texture2D;
        t->setName("diffuseMap");
        set.setTextureAttributeAndModes(0, t);
        set.addUniform(new osg::Uniform("colorMode", 0));
        if (!solid)
            set.setMode(GL_BLEND, osg::StateAttribute::ON);
        return g;
    }

    struct Table : Materials
    {
        std::map<std::uint32_t, int> out; // handles in use
        std::uint32_t next = 0;
        std::size_t chainLength = 0;
        bool refuse = false, notYet = false;
        MaterialHandle acquire(
            const std::vector<const osg::StateSet*>& chain, const osg::Geometry& g, bool& later) override
        {
            MaterialHandle h;
            chainLength = chain.size();
            CHECK(!chain.empty() && chain.back() == g.getStateSet());
            later |= notYet;
            if (refuse || notYet)
                return h;
            h.slot = next++;
            ++out[h.slot];
            return h;
        }
        void release(const std::vector<MaterialHandle>& list)
        {
            for (const MaterialHandle& h : list)
                CHECK(out.erase(h.slot) == 1); // each once
        }
    };

    using Drawn = std::multimap<const osg::Drawable*, osg::Matrixd>;
    // The main cull: no claimed bit, no update bit.
    struct Cull : osg::NodeVisitor
    {
        Drawn drawn;
        std::vector<const osg::Drawable*> order;
        explicit Cull(unsigned without)
            : osg::NodeVisitor(NODE_VISITOR, TRAVERSE_ACTIVE_CHILDREN)
        {
            setTraversalMask(~(1u | without));
        }
        void apply(osg::Drawable& d) override
        {
            drawn.emplace(&d, osg::computeLocalToWorld(getNodePath()));
            order.push_back(&d);
        }
    };

    struct Scene
    {
        osg::ref_ptr<osg::Group> root = new osg::Group, cell = new osg::Group, paging = new osg::Group;
        World world;
        Table table;
        WorldOsg side{ world, table, kClaimed, kObject };
        std::vector<osg::ref_ptr<osg::Node>> view; // chunks
        std::map<std::uint32_t, std::pair<std::uint32_t, Group>> told;
        std::map<std::uint32_t, int> age;
        int frame = 0, bad = 0;
        std::size_t byNew = 0, byOld = 0, gaveBack = 0;

        Scene()
        {
            root->addChild(cell);
            root->addChild(paging);
        }

        osg::ref_ptr<Pat> object(int seed, unsigned kind = kObject, bool solid = true)
        {
            osg::ref_ptr<Pat> base = new Pat;
            osg::ref_ptr<osg::Group> model = new osg::Group;
            model->addCullCallback(new SceneUtil::LightListCallback);
            model->addChild(shape(seed));
            model->addChild(shape(seed + 1, solid));
            osg::ref_ptr<osg::Group> hidden = new osg::Group; // a collision shape
            hidden->setNodeMask(1);
            hidden->addChild(shape(seed + 2));
            model->addChild(hidden);
            base->addChild(model);
            base->setNodeMask(kind);
            base->setPosition(osg::Vec3f(100.f * seed, 1, 2));
            return base;
        }
        // As ObjectPaging::createChunk leaves one, under the transform of QuadTreeWorld::loadRenderingNode.
        osg::ref_ptr<osg::Group> chunk(int seed, osg::Vec3f origin, bool active, bool tell = true)
        {
            osg::ref_ptr<osg::Group> c = new osg::Group, merged = new osg::Group;
            for (int i = 0; i < 3; ++i)
            {
                osg::ref_ptr<Pat> one = new Pat;
                one->setPosition(osg::Vec3f(10.f * i, seed, 0));
                one->setAttitude(osg::Quat(0.3 * i, osg::Vec3f(0, 0, 1)));
                one->setScale(osg::Vec3f(1.5f, 1.5f, 1.5f));
                one->addChild(shape(seed + i, i != 1));
                c->addChild(one);
            }
            for (int i = 0; i < 5; ++i)
                merged->addChild(shape(seed + 10 + i, i % 2 == 0));
            osg::ref_ptr<osg::Group> left = new osg::Group;
            left->addChild(shape(seed + 20));
            merged->addChild(left);
            c->addChild(merged);
            c->getBound();
            c->setNodeMask(kStatic);
            if (tell)
                chunkMade(*c, merged, origin, active);
            osg::ref_ptr<Pat> place = new Pat;
            place->setPosition(origin);
            place->addChild(c);
            paging->addChild(place);
            view.push_back(c);
            return c;
        }

        void fail(const char* what)
        {
            if (++bad <= 10)
                std::printf("frame %d: %s\n", frame, what);
        }

        void step(bool walkPaging = true)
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
            WorldFrame f = world.beginFrame([&](std::uint64_t key) { return side.look(key); });
            side.write(f.masks);
            if (f.changes.everythingLeft)
                told.clear();
            for (const GroupHandle& h : f.changes.left)
                told.erase(h.slot);
            for (const auto& e : f.changes.entered)
            {
                told[e.handle.slot] = { e.handle.serial, e.group };
                age[e.handle.slot] = 0;
            }
            for (const Move& m : f.changes.moved)
            {
                std::copy(m.origin, m.origin + 3, told.at(m.group.slot).second.origin);
                std::copy(m.rotationScale, m.rotationScale + 9, told.at(m.group.slot).second.rotationScale);
            }
            table.release(f.unused);
            side.release(f.released);
            gaveBack += f.gaveBack.size();

            // the cull: the paging view first, as QuadTreeWorld::accept tells it
            if (walkPaging)
            {
                std::vector<osg::Node*> chunks;
                for (const auto& c : view)
                    chunks.push_back(c.get());
                world.setChunks(side.groupsOf(chunks), [&](std::uint64_t key) { return side.readChunk(key); });
            }
            paging->setNodeMask(walkPaging ? ~0u : 0u);
            Cull old(kClaimed), all(0);
            // what the scene is: every node of it, whatever its mask says about who draws it
            root->accept(old);
            root->accept(all);
            Drawn drawn = old.drawn;
            byOld += drawn.size();
            for (const auto& [slot, t] : told)
            {
                if (!world.takes(slot))
                    continue;
                const Group& g = t.second;
                osg::Matrixd m;
                for (int i = 0; i < 3; ++i)
                {
                    m(3, i) = g.origin[i];
                    for (int j = 0; j < 3; ++j)
                        m(i, j) = g.rotationScale[3 * i + j];
                }
                for (const Part& p : g.parts)
                {
                    drawn.emplace(reinterpret_cast<const osg::Drawable*>(p.mesh.geometryId), m);
                    ++byNew;
                }
                CHECK(side.parentMask(slot) == kObject || side.parentMask(slot) == kStatic);
            }
            if (drawn.size() != all.drawn.size())
                fail("not every shape is drawn once");
            for (const auto& [d, m] : drawn)
            {
                const auto want = all.drawn.find(d);
                if (want == all.drawn.end())
                {
                    fail("drawn, but not in the scene");
                    continue;
                }
                for (int i = 0; i < 16; ++i)
                    if (std::abs(want->second.ptr()[i] - m.ptr()[i]) > 1e-6 * (1 + std::abs(m.ptr()[i])))
                        return fail("not at its place");
            }
        }
        void steps(int n)
        {
            for (int i = 0; i < n; ++i)
                step();
        }
        std::uint32_t slotOf(const osg::Node& n) const { return world.slotFor(reinterpret_cast<std::uintptr_t>(&n)); }
        bool claimed(const osg::Node& n) const { return slotOf(n) != kNone && world.takes(slotOf(n)); }
    };

    std::uint32_t traitsWith(void (*spoil)(osg::Geometry&, osg::Group&))
    {
        osg::ref_ptr<osg::Group> top = new osg::Group;
        osg::ref_ptr<osg::Geometry> g = shape(1);
        top->addChild(g);
        spoil(*g, *top);
        return readSubtree(*top, { .lightList = true, .deep = true }).traits;
    }

    void traits()
    {
        CHECK(traitsWith([](osg::Geometry&, osg::Group&) {}) == 0);
        CHECK(qualifies(traitsWith([](osg::Geometry& g, osg::Group&) {
            g.getStateSet()->setMode(GL_CULL_FACE, osg::StateAttribute::OFF);
        })));
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) { g.getStateSet()->setMode(GL_BLEND, 1); }) == Trait_Blend);
        CHECK(traitsWith([](osg::Geometry&, osg::Group& t) { t.getOrCreateStateSet()->setMode(GL_BLEND, 1); })
            == Trait_Blend);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) {
            g.getStateSet()->setAttribute(new osg::AlphaFunc(osg::AlphaFunc::GREATER, 0.5f));
        }) == Trait_AlphaTest);
        // OT3-2592: a tree, half of it leaves. Without the switch the trunk goes over and the leaves stay; with it, all of it goes.
        for (const bool cut : { false, true })
        {
            takeCutouts(cut);
            Scene s;
            osg::ref_ptr<Pat> tree = s.object(1);
            osg::ref_ptr<osg::Geometry> leaves = shape(9);
            leaves->getStateSet()->setAttribute(new osg::AlphaFunc(osg::AlphaFunc::GREATER, 0.5f));
            tree->getChild(0)->asGroup()->addChild(leaves);
            s.cell->addChild(tree);
            s.side.offer(*tree);
            s.steps(8);
            CHECK(s.bad == 0 && s.byNew > 0 && s.told.size() == 1);
            const osg::Node& root = *tree->getChild(0);
            CHECK((root.getNodeMask() == kClaimed) == cut && (leaves->getNodeMask() == ~0u));
        }
        takeCutouts(false);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) {
            g.getStateSet()->setTextureAttribute(0, new osg::TexMat);
        }) & Trait_UnknownState);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) {
            osg::ref_ptr<osg::Texture2D> t = new osg::Texture2D;
            t->setName("envMap");
            g.getStateSet()->setTextureAttribute(1, t);
        }) & Trait_ExtraMap);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) {
            osg::ref_ptr<osg::Texture2D> t = new osg::Texture2D;
            t->setName("normalMap");
            g.getStateSet()->setTextureAttribute(1, t);
        }) == Trait_NormalMap);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) {
            g.getStateSet()->addUniform(new osg::Uniform("useTreeAnim", true));
        }) == Trait_UnknownState);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) {
            g.getStateSet()->setAttribute(new osg::Depth(osg::Depth::ALWAYS));
        }) & Trait_UnknownState);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) {
            g.getStateSet()->setRenderBinDetails(1, "SORT_BACK_TO_FRONT");
        }) == Trait_UnknownState);
        CHECK(traitsWith([](osg::Geometry&, osg::Group& t) { t.addUpdateCallback(new osg::NodeCallback); })
            == Trait_Controller);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) { g.addCullCallback(new SceneUtil::LightListCallback); })
            == Trait_Controller); // only the object root may have it
        CHECK(traitsWith([](osg::Geometry&, osg::Group& t) { t.addChild(new osg::Switch); }) == Trait_Switch);
        CHECK(traitsWith([](osg::Geometry&, osg::Group& t) { t.addChild(new osg::Node); }) == Trait_UnknownNode);
        CHECK(traitsWith([](osg::Geometry&, osg::Group& t) {
            t.addChild(new osg::MatrixTransform(osg::Matrix::translate(1, 0, 0)));
        }) == Trait_InnerPlace);
        CHECK(traitsWith([](osg::Geometry&, osg::Group& t) { t.addChild(new osg::MatrixTransform); }) == 0);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) { g.setNodeMask(0); }) == Trait_UnknownNode);
        // hidden, but something may show it again
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) {
            g.setNodeMask(1);
            g.addUpdateCallback(new osg::NodeCallback);
        }) == Trait_Controller);
        CHECK(traitsWith([](osg::Geometry& g, osg::Group&) { g.setDataVariance(osg::Object::DYNAMIC); })
            == Trait_Deformed);
    }

    // What the bench compares with: `?wgen=1` shown on the old path.
    void chunkIsNotTouched()
    {
        Scene a, b;
        osg::ref_ptr<osg::Group> plain = a.chunk(3, { 8192, 0, 0 }, true, false), told = b.chunk(3, { 8192, 0, 0 }, true);
        CHECK(plain->getNumChildren() == told->getNumChildren());
        CHECK(plain->getBound().center() == told->getBound().center()
            && plain->getBound().radius() == told->getBound().radius());
        Cull before(0);
        told->accept(before);
        b.steps(6);
        CHECK(b.byNew > 0);
        std::vector<const osg::Drawable*> kept; // what stays old keeps its order
        Cull old(kClaimed), after(0);
        told->accept(old);
        told->accept(after);
        CHECK(after.order == before.order);
        std::size_t at = 0;
        for (const osg::Drawable* d : before.order)
            at += at < old.order.size() && old.order[at] == d;
        CHECK(at == old.order.size() && at > 0 && at < before.order.size());
        CHECK(b.bad == 0);
    }

    void chunks()
    {
        Scene s;
        osg::ref_ptr<osg::Group> near = s.chunk(1, { 8192, -8192, 0 }, true), far = s.chunk(40, { 40960, 0, 0 }, false);
        s.steps(8);
        // the merged part and the two solid objects of three that were not merged, each a group
        int groups = 0;
        for (const auto& [slot, t] : s.told)
        {
            const Group& g = t.second;
            const bool lit = g.flags & Group_Lit;
            CHECK(lit == bool(g.flags & Group_Near));
            CHECK(s.world.takes(slot));
            CHECK(s.side.parentMask(slot) == kStatic);
            const std::size_t parts = g.parts.size();
            CHECK(parts == 1 || parts == 4); // three of five, and the subtree that was left
            ++groups;
        }
        CHECK(groups == 6);
        // the light sphere of an object is that of the chunk, in world space
        std::vector<GroupLightsWrite> w;
        const osg::BoundingSphere& b = near->getBound();
        LightReach l; // touches the chunk's sphere at its far side only
        l.x = 8192 + b.center().x() + b.radius() + 5;
        l.y = -8192 + b.center().y();
        l.z = b.center().z();
        l.reach = 5.5f;
        l.id = 1;
        l.slot = 0;
        s.world.lights({ l }, w);
        CHECK(w.size() == 3);
        for (const auto& x : w)
            CHECK(x.list.count == 1);
        // out of the view for good: nothing is held, the masks are as they were
        s.view.clear();
        s.paging->removeChildren(0, 2);
        s.steps(int(World::kKeepFrames) + 3);
        CHECK(s.side.held() == 0 && s.table.out.empty() && s.told.empty());
        CHECK(near->getChild(3)->asGroup()->getChild(0)->getNodeMask() == ~0u);
        CHECK(near->getChild(0)->getNodeMask() == ~0u && far->getChild(0)->getNodeMask() == ~0u);
        CHECK(s.bad == 0 && s.gaveBack == 0);

        // a copy of a chunk knows nothing: its nodes are others
        osg::ref_ptr<osg::Group> copy = new osg::Group(*near, osg::CopyOp::DEEP_COPY_ALL);
        CHECK(s.side.groupsOf({ copy.get() }).empty() && s.side.groupsOf({ near.get(), nullptr }).size() == 3);
    }

    // A big street comes in a few frames, no shape twice or never on the way, and nothing is read again after a visit indoors.
    void aBigStreet()
    {
        Scene s;
        const int chunks = 60; // 6 solid shapes in 3 groups each
        for (int i = 0; i < chunks; ++i)
            s.chunk(100 * i, { 1000.f * i, 0, 0 }, true);
        const std::size_t shapes = 6 * chunks;
        std::uint32_t before = 0, most = 0;
        for (int i = 0; i < 20; ++i)
        {
            s.step();
            most = std::max(most, s.table.next - before);
            before = s.table.next;
        }
        CHECK(shapes > 4 * WorldOsg::kNewShapes);
        CHECK(most <= WorldOsg::kNewShapes + 3 && s.table.next == shapes); // 3: the largest group may go over the edge
        CHECK(s.side.held() == 3 * chunks);
        for (int i = 0; i < 200; ++i)
            s.step(false);
        s.step();
        CHECK(s.table.next == shapes && s.side.held() == 3 * chunks);
        for (const auto& [slot, t] : s.told)
            CHECK(s.world.takes(slot));
        CHECK(s.bad == 0 && s.gaveBack == 0);
    }

    // Since OpenMW !5470 a chunk near the player holds every level of detail of a model and OSG picks one a frame. The
    // new path has no levels: such a model stays old, whole, and the rest of its chunk is claimed as before.
    void levelsOfDetail()
    {
        Scene s;
        const auto levels = [](int seed) {
            osg::ref_ptr<osg::LOD> lod = new osg::LOD;
            for (int i = 0; i < 2; ++i)
            {
                osg::ref_ptr<osg::Group> level = new osg::Group;
                level->addChild(shape(seed + i));
                lod->addChild(level, i * 1000.f, (i + 1) * 1000.f);
            }
            return lod;
        };
        osg::ref_ptr<osg::Group> chunk = s.chunk(1, { 8192, -8192, 0 }, true, false);
        osg::Group* merged = chunk->getChild(chunk->getNumChildren() - 1)->asGroup();
        osg::ref_ptr<osg::LOD> inside = levels(30), below = levels(40), alone = levels(50);
        merged->insertChild(1, inside);
        osg::ref_ptr<osg::Group> deeper = new osg::Group;
        deeper->addChild(below);
        merged->addChild(deeper);
        osg::ref_ptr<Pat> own = new Pat;
        own->addChild(alone);
        chunk->insertChild(0, own);
        chunkMade(*chunk, merged, { 8192, -8192, 0 }, true);
        osg::ref_ptr<Pat> live = s.object(3);
        live->getChild(0)->asGroup()->addChild(levels(60));
        s.cell->addChild(live);
        s.side.offer(*live);
        s.steps(8); // each step: every shape is drawn once, at its place
        CHECK(s.bad == 0 && s.byNew > 0);
        std::multiset<std::size_t> parts;
        for (const auto& [slot, t] : s.told)
            parts.insert(s.world.takes(slot) ? t.second.parts.size() : 100);
        CHECK(parts == (std::multiset<std::size_t>{ 1, 1, 2, 4 })); // as without the levels; 2: the live object's shapes
        for (const osg::Node* n : std::initializer_list<const osg::Node*>{ inside.get(), deeper.get(), own.get() })
            CHECK(n->getNodeMask() == ~0u);
        CHECK(merged->getChild(0)->getNodeMask() == kClaimed);
    }

    void live()
    {
        Scene s;
        osg::ref_ptr<Pat> house = s.object(1), chair = s.object(2), glass = s.object(3, kObject, false), lamp = s.object(4);
        lamp->getChild(0)->asGroup()->addChild(new osg::Node); // a LightSource is a node of its own kind
        for (auto& o : { house, chair, glass, lamp })
        {
            s.cell->addChild(o);
            s.side.offer(*o);
        }
        // the class sets these after the object came in
        house->setNodeMask(kStatic);
        house->setAttitude(osg::Quat(1, osg::Vec3f(0, 0, 1)));
        s.side.move(*house);
        s.steps(6);
        CHECK(s.claimed(*house) && s.claimed(*chair) && s.claimed(*glass) && s.claimed(*lamp));
        // whole, or only the shapes that are solid: the light source goes on being walked
        const auto mask = [](Pat& o, int child) {
            osg::Group& root = *o.getChild(0)->asGroup();
            return child < 0 ? root.getNodeMask() : root.getChild(child)->getNodeMask();
        };
        CHECK(mask(*chair, -1) == kClaimed && mask(*chair, 0) == ~0u);
        CHECK(mask(*glass, -1) == ~0u && mask(*glass, 0) == kClaimed && mask(*glass, 1) == ~0u && mask(*glass, 2) == 1);
        CHECK(mask(*lamp, -1) == ~0u && mask(*lamp, 0) == kClaimed && mask(*lamp, 1) == kClaimed && mask(*lamp, 3) == ~0u);
        CHECK(s.side.parentMask(s.slotOf(*house)) == kStatic && s.side.parentMask(s.slotOf(*chair)) == kObject);
        CHECK(s.world.groupOf(reinterpret_cast<std::uintptr_t>(chair.get()))->flags & Group_CastsLamp);
        CHECK(!(s.world.groupOf(reinterpret_cast<std::uintptr_t>(house.get()))->flags & Group_CastsLamp));

        for (int i = 0; i < 20; ++i)
        {
            chair->setPosition(osg::Vec3f(i, 2 * i, 0));
            chair->setScale(osg::Vec3f(1, 1, 1 + 0.1f * i));
            s.side.move(*chair);
            s.step();
            CHECK(s.claimed(*chair));
        }
        // an effect hangs beside the object root: back at once, claimed again when it is quiet
        osg::ref_ptr<osg::Group> effect = new osg::Group;
        s.side.change(*chair);
        chair->addChild(effect);
        s.step();
        CHECK(!s.claimed(*chair));
        s.steps(int(WorldOsg::kQuietFrames) + 5);
        CHECK(!s.claimed(*chair)); // still there
        s.side.change(*chair);
        chair->removeChild(effect);
        s.steps(int(WorldOsg::kQuietFrames) - 1);
        CHECK(!s.claimed(*chair));
        s.steps(6);
        CHECK(s.claimed(*chair));

        // another root: what carried the bit gets its mask back
        osg::ref_ptr<osg::Node> before = chair->getChild(0);
        s.side.change(*chair);
        chair->removeChild(before);
        chair->addChild(s.object(9)->getChild(0));
        s.steps(int(WorldOsg::kQuietFrames) + 6);
        CHECK(before->getNodeMask() == ~0u && s.claimed(*chair));

        // over a border: the same base node under another cell's node
        osg::ref_ptr<osg::Group> next = new osg::Group;
        s.root->addChild(next);
        next->addChild(chair);
        s.cell->removeChild(chair);
        s.steps(5);
        CHECK(s.claimed(*chair));
        CHECK(s.gaveBack == 0);

        // shaders made again
        const std::size_t asked = s.table.next;
        s.side.reread();
        s.step();
        CHECK(!s.claimed(*chair) && s.table.next > asked);
        s.steps(6);
        CHECK(s.claimed(*chair) && s.claimed(*house));

        CHECK(mask(*glass, 0) == kClaimed && s.claimed(*glass)); // of a part too

        // gone in the same frame as a newcomer that may get its address
        s.side.drop(*chair);
        next->removeChild(chair);
        chair = nullptr;
        osg::ref_ptr<Pat> other = s.object(7);
        s.cell->addChild(other);
        s.side.offer(*other);
        s.steps(5);
        CHECK(s.claimed(*other));

        // in, out and in again within one frame
        s.side.drop(*other);
        s.side.offer(*other);
        s.side.drop(*house);
        s.steps(6);
        CHECK(s.claimed(*other) && house->getChild(0)->getNodeMask() == ~0u);
        s.cell->removeChild(house);

        s.side.clear();
        s.cell->removeChildren(0, s.cell->getNumChildren());
        s.steps(2);
        CHECK(s.side.held() == 0 && s.side.liveObjects() == 0 && s.table.out.empty());
        CHECK(other->getChild(0)->getNodeMask() == ~0u);
        CHECK(s.bad == 0);
    }

    // A change that nobody told: the check finds it.
    void missedHooks()
    {
        Scene s;
        osg::ref_ptr<Pat> a = s.object(1), b = s.object(2), c = s.object(3), d = s.object(4);
        for (auto& o : { a, b, c, d })
        {
            s.cell->addChild(o);
            s.side.offer(*o);
        }
        osg::ref_ptr<osg::Group> chunk = s.chunk(5, { 0, 0, 0 }, true);
        s.steps(6);
        const osg::Geometry& g = *b->getChild(0)->asGroup()->getChild(0)->asGeometry();
        a->setPosition(osg::Vec3f(5, 5, 5));
        const_cast<osg::Geometry&>(g).getStateSet()->getUniform("colorMode")->set(2);
        c->addChild(new osg::Group);
        d->setNodeMask(0);
        auto* merged = chunk->getChild(3)->asGroup();
        const_cast<osg::Node*>(merged->getChild(0))->setNodeMask(~0u); // one of several lost its bit
        s.step();
        CHECK(s.gaveBack == 5);
        CHECK(!s.claimed(*a) && !s.claimed(*b) && !s.claimed(*c) && !s.claimed(*d));
        CHECK(d->getChild(0)->getNodeMask() == ~0u);
        for (unsigned i = 0; i < merged->getNumChildren(); ++i)
            CHECK(merged->getChild(i)->getNodeMask() == ~0u);
        CHECK(s.bad == 0); // found before anything was drawn wrong: there are fewer than 64 groups
    }

    void aFullCell()
    {
        Scene s;
        for (int i = 0; i < 200; ++i)
        {
            s.cell->addChild(s.object(i));
            s.side.offer(*s.cell->getChild(i));
        }
        s.step();
        CHECK(s.told.size() == WorldOsg::kNewObjects);
        s.steps(8);
        CHECK(s.world.counts().claimed == 200 && s.bad == 0);
    }

    // Loaded before the card is there, and before the state above the scene is known.
    void tooEarly()
    {
        Scene s;
        osg::observer_ptr<Pat> gone;
        {
            osg::ref_ptr<Pat> o = s.object(1);
            s.side.offer(*o);
            s.side.move(*o);
            s.side.drop(*o);
            gone = o;
        }
        CHECK(!gone.valid()); // nobody feeds yet, and still nothing is kept
        std::vector<osg::ref_ptr<Pat>> all;
        for (int i = 0; i < 100; ++i)
        {
            all.push_back(s.object(i));
            s.cell->addChild(all.back());
            s.side.offer(*all.back());
            s.side.move(*all.back());
        }
        s.chunk(5, { 0, 0, 0 }, true);
        s.table.notYet = true;
        s.steps(10);
        CHECK(s.byNew == 0 && s.told.empty());
        s.table.notYet = false;
        s.steps(int(WorldOsg::kQuietFrames) + 10);
        CHECK(s.world.counts().claimed == 103 && s.bad == 0 && s.gaveBack == 0);
    }

    void refused()
    {
        Scene s;
        s.table.refuse = true;
        osg::ref_ptr<Pat> a = s.object(1);
        s.cell->addChild(a);
        s.side.offer(*a);
        s.chunk(5, { 0, 0, 0 }, true);
        s.steps(5);
        CHECK(s.byNew == 0 && s.bad == 0 && s.table.out.empty());
        // the lead's object goes while something is claimed: the old path has everything
        s.table.refuse = false;
        s.side.reread();
        s.steps(6);
        CHECK(s.claimed(*a));
        {
            World w;
            WorldOsg other(w, s.table, kClaimed, kObject);
        }
    }

    void random(unsigned seed)
    {
        std::mt19937 rng(seed);
        const auto roll = [&](int n) { return int(rng() % unsigned(n)); };
        Scene s;
        std::vector<osg::ref_ptr<Pat>> objects;
        std::map<Pat*, osg::ref_ptr<osg::Group>> effects;
        for (int n = 0; n < 1500; ++n)
        {
            const int what = roll(12);
            if (what < 3 && objects.size() < 40)
            {
                objects.push_back(s.object(roll(100), roll(2) ? kObject : kStatic, roll(4) != 0));
                s.cell->addChild(objects.back());
                s.side.offer(*objects.back());
            }
            else if (what == 3 && !objects.empty())
            {
                const int i = roll(int(objects.size()));
                s.side.drop(*objects[i]);
                effects.erase(objects[i].get());
                s.cell->removeChild(objects[i]);
                objects.erase(objects.begin() + i);
            }
            else if (what < 7 && !objects.empty())
            {
                Pat& p = *objects[roll(int(objects.size()))];
                p.setPosition(osg::Vec3f(float(roll(1000)), float(roll(1000)), 0));
                p.setAttitude(osg::Quat(roll(100) * 0.05, osg::Vec3f(0, 0, 1)));
                s.side.move(p);
            }
            else if (what == 7 && !objects.empty())
            {
                Pat& p = *objects[roll(int(objects.size()))];
                s.side.change(p);
                if (effects[&p])
                {
                    p.removeChild(effects[&p]);
                    effects[&p] = nullptr;
                }
                else
                {
                    effects[&p] = new osg::Group;
                    effects[&p]->addChild(shape(roll(9), false));
                    p.addChild(effects[&p]);
                }
            }
            else if (what == 8 && s.view.size() < 8)
                s.chunk(roll(100), osg::Vec3f(8192.f * roll(9), 4096.f * roll(9), 0), roll(2));
            else if (what == 9 && s.view.size() > 2)
            {
                const int i = roll(int(s.view.size()));
                s.view.erase(s.view.begin() + i);
                s.paging->removeChild(unsigned(i));
            }
            else if (what == 10 && roll(40) == 0)
                s.side.reread();
            s.step(roll(30) != 0);
        }
        CHECK(s.bad == 0 && s.gaveBack == 0);
        CHECK(s.byNew > 20000 && s.byOld > 5000);
        if (seed == 1)
            std::printf("%zu shapes by the new path, %zu by the old\n", s.byNew, s.byOld);
        s.side.clear();
        s.cell->removeChildren(0, s.cell->getNumChildren());
        s.paging->removeChildren(0, s.paging->getNumChildren());
        s.view.clear();
        s.steps(2);
        CHECK(s.side.held() == 0 && s.table.out.empty());
    }
}

int main()
{
    traits();
    chunkIsNotTouched();
    chunks();
    aBigStreet();
    levelsOfDetail();
    live();
    missedHooks();
    aFullCell();
    tooEarly();
    refused();
    for (unsigned seed = 1; seed <= 6; ++seed)
        random(seed);
    return CHECK_DONE();
}
