// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// gen_world_osg.hpp. Every list below says what is known; whatever is not on it stays on the old path.
#include "gen_world_osg.hpp"

#include "../gen/gen_material.hpp"

#include <osg/AlphaFunc>
#include <osg/Billboard>
#include <osg/BlendFunc>
#include <osg/Depth>
#include <osg/Geode>
#include <osg/LOD>
#include <osg/MatrixTransform>
#include <osg/PrimitiveSet>
#include <osg/Sequence>
#include <osg/Switch>
#include <osg/Texture>
#include <osg/Uniform>
#include <osg/UserDataContainer>

#include <algorithm>
#include <cmath>
#include <iterator>
#include <string_view>
#include <typeinfo>

namespace omw::gen
{
    namespace
    {
        constexpr unsigned kHidden = 1; // MWRender::Mask_UpdateVisitor alone: no camera draws it (nifloader.cpp)
        constexpr auto kTextureType = static_cast<osg::StateAttribute::Type>(69); // SceneUtil::TextureType

        std::uint64_t address(const void* p) { return static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(p)); }

        struct Hash
        {
            std::uint64_t value = 0xcbf29ce484222325ull;
            void add(std::uint64_t v)
            {
                value = (value ^ v) * 0x9e3779b97f4a7c15ull;
                value ^= value >> 32;
            }
            void add(const void* p) { add(address(p)); }
        };

        bool is(const osg::Object& o, std::string_view library, std::string_view name)
        {
            return name == o.className() && library == o.libraryName();
        }

        // ---- state ---------------------------------------------------------------------------------------------------
        bool knownUniform(std::string_view name)
        {
            // This pane's own lamp moves with the hour (OT3-1245), this flame with its lamp (OT3-1240), and a chunk is read once. The neighbours are taken.
            if (name == "windowGlow" || name == "flameBreath")
                return false;
            for (const MaterialMember& m : kMaterialMembers)
                if (m.name == name)
                    return true;
            for (std::string_view map : kMaterialMapNames)
                if (map == name)
                    return true;
            return name == "useDiffuseMapForShadowAlpha"; // read by the shadow pass, which stays old
        }

        // The rule of ShaderVisitor::applyStateSet for what a texture unit is.
        std::uint32_t textureTraits(const osg::StateSet& set, unsigned unit)
        {
            std::uint32_t traits = 0;
            const osg::Texture* texture = nullptr;
            std::string_view name;
            for (const auto& [type, attribute] : set.getTextureAttributeList()[unit])
            {
                if (type.first == osg::StateAttribute::TEXTURE)
                    texture = attribute.first->asTexture();
                else if (type.first == kTextureType)
                    name = attribute.first->getName();
                else
                    traits |= Trait_UnknownState; // a texture matrix, an environment of the fixed pipeline
                if (attribute.first->getUpdateCallback() || attribute.first->getEventCallback())
                    traits |= Trait_Controller;
            }
            if (!texture)
                return traits;
            if (name.empty())
                name = texture->getName();
            if (texture->getTextureTarget() != GL_TEXTURE_2D)
                return traits | Trait_UnknownState;
            if (name == "normalMap")
                return traits | Trait_NormalMap;
            if (name == "diffuseMap" || name == "detailMap" || name == "decalMap" || name == "specularMap")
                return traits;
            if (unit == 0 && name != "darkMap" && name != "emissiveMap" && name != "envMap" && name != "bumpMap"
                && name != "glossMap" && name != "normalHeightMap")
                return traits; // the visitor takes an unknown name on the first unit for the colour
            return traits | Trait_ExtraMap;
        }

        std::uint32_t stateTraits(const osg::StateSet& set)
        {
            using SA = osg::StateAttribute;
            std::uint32_t traits = 0;
            if (set.getUpdateCallback() || set.getEventCallback() || set.getDataVariance() == osg::Object::DYNAMIC)
                traits |= Trait_Controller;
            if (!set.getDefineList().empty() || set.getNestRenderBins() == false)
                traits |= Trait_UnknownState;
            if (set.getRenderingHint() == osg::StateSet::TRANSPARENT_BIN)
                traits |= Trait_Blend;
            else if (set.getRenderBinMode() != osg::StateSet::INHERIT_RENDERBIN_DETAILS
                && set.getRenderingHint() != osg::StateSet::OPAQUE_BIN)
                traits |= Trait_UnknownState; // decals, shapes with a stencil: their order counts

            for (const auto& [mode, value] : set.getModeList())
            {
                const bool on = (value & SA::ON) != 0;
                switch (mode)
                {
                    case GL_BLEND:
                        traits |= on ? Trait_Blend : 0;
                        break;
                    case GL_CULL_FACE:
                        traits |= on ? 0 : Trait_TwoSided;
                        break;
                    case GL_ALPHA_TEST: // the attribute decides; off after the shader visitor
                    case GL_POLYGON_OFFSET_FILL:
                    case GL_LIGHTING:
                    case GL_NORMALIZE:
                    case GL_COLOR_MATERIAL:
                        break;
                    case GL_SAMPLE_ALPHA_TO_COVERAGE:
                        traits |= on ? Trait_AlphaTest : 0;
                        break;
                    case GL_DEPTH_TEST:
                        traits |= on ? 0 : Trait_UnknownState;
                        break;
                    default:
                        traits |= on ? Trait_UnknownState : 0;
                }
            }
            for (const auto& [type, attribute] : set.getAttributeList())
            {
                const SA& a = *attribute.first;
                if (a.getUpdateCallback() || a.getEventCallback())
                    traits |= Trait_Controller;
                switch (type.first)
                {
                    case SA::PROGRAM:
                    case SA::MATERIAL:
                    case SA::CULLFACE:
                    case SA::FRONTFACE:
                    case SA::POLYGONOFFSET:
                    case SA::BLENDFUNC: // nothing without the mode
                        break;
                    case SA::ALPHAFUNC:
                        if (static_cast<const osg::AlphaFunc&>(a).getFunction() != osg::AlphaFunc::ALWAYS)
                            traits |= Trait_AlphaTest;
                        break;
                    case SA::DEPTH:
                    {
                        const auto& d = static_cast<const osg::Depth&>(a);
                        const bool usual = d.getWriteMask() && d.getZNear() == 0 && d.getZFar() == 1
                            && (d.getFunction() == osg::Depth::LESS || d.getFunction() == osg::Depth::LEQUAL);
                        traits |= usual ? 0 : Trait_UnknownState;
                        break;
                    }
                    default:
                        traits |= Trait_UnknownState;
                }
            }
            for (unsigned unit = 0; unit < set.getTextureAttributeList().size(); ++unit)
                traits |= textureTraits(set, unit);
            for (const auto& [name, uniform] : set.getUniformList())
            {
                if (!knownUniform(name))
                    traits |= Trait_UnknownState;
                if (uniform.first->getUpdateCallback() || uniform.first->getEventCallback())
                    traits |= Trait_Controller;
            }
            return traits;
        }

        // What is inside a state set: another texture or number put there without a new state set.
        void hashState(const osg::StateSet& set, Hash& h)
        {
            for (const auto& [mode, value] : set.getModeList())
                h.add(std::uint64_t(mode) << 32 | value);
            for (const auto& [type, attribute] : set.getAttributeList())
                h.add(attribute.first.get());
            for (const auto& unit : set.getTextureAttributeList())
                for (const auto& [type, attribute] : unit)
                    h.add(attribute.first.get());
            for (const auto& [name, uniform] : set.getUniformList())
            {
                h.add(uniform.first.get());
                h.add(uniform.first->getModifiedCount());
            }
            h.add(set.getUpdateCallback());
            h.add(std::uint64_t(set.getRenderingHint()) << 32 | static_cast<std::uint32_t>(set.getRenderBinMode()));
        }

        // ---- shapes --------------------------------------------------------------------------------------------------
        std::uint32_t shape(const osg::Geometry& g, const std::vector<const osg::StateSet*>& chain, Reading& out)
        {
            std::uint32_t traits = 0;
            if (g.getDataVariance() == osg::Object::DYNAMIC)
                traits |= Trait_Deformed;
            if (g.getDrawCallback() || g.getComputeBoundingBoxCallback())
                traits |= Trait_UnknownNode;
            if (g.getSecondaryColorArray() || g.getFogCoordArray() || g.getNumVertexAttribArrays() != 0)
                traits |= Trait_UnknownState;
            if (const osg::Array* c = g.getColorArray(); c && c->getBinding() != osg::Array::BIND_OFF)
                traits |= Trait_VertexColour;
            const osg::BoundingBox& b = g.getBoundingBox();
            if (!g.getVertexArray() || g.getVertexArray()->getNumElements() == 0 || !b.valid())
                return traits; // draws nothing

            ShapeRead read;
            read.geometry = &g;
            Mesh mesh;
            mesh.geometryId = address(&g);
            mesh.geometryVersion = geometryVersion(g);
            mesh.bounds = { { b.xMin(), b.yMin(), b.zMin() }, { b.xMax(), b.yMax(), b.zMax() } };
            for (const auto& set : g.getPrimitiveSetList())
            {
                if (!set.valid() || set->getNumIndices() == 0)
                    continue;
                switch (set->getType())
                {
                    case osg::PrimitiveSet::DrawArraysPrimitiveType:
                    case osg::PrimitiveSet::DrawElementsUBytePrimitiveType:
                    case osg::PrimitiveSet::DrawElementsUShortPrimitiveType:
                    case osg::PrimitiveSet::DrawElementsUIntPrimitiveType:
                        break;
                    default:
                        traits |= Trait_UnknownNode;
                }
                if (set->getNumInstances() > 0)
                    traits |= Trait_UnknownNode;
                mesh.primitiveId = address(set.get());
                mesh.primitiveVersion = set->getModifiedCount();
                read.meshes.push_back(mesh);
            }
            if (!read.meshes.empty())
            {
                read.chain = chain;
                out.shapes.push_back(std::move(read));
            }
            return traits;
        }

        // ---- nodes ---------------------------------------------------------------------------------------------------
        struct Walk
        {
            Reading& out;
            Hash hash;
            std::vector<const osg::StateSet*> chain;
            How how;

            void node(const osg::Node& n, bool top)
            {
                hash.add(&n);
                if (!top)
                    hash.add(n.getNodeMask());
                hash.add(n.getStateSet());
                hash.add(n.getUpdateCallback());
                if (n.getUpdateCallback() || n.getEventCallback())
                    out.traits |= Trait_Controller;
                for (const osg::Callback* c = n.getCullCallback(); c; c = c->getNestedCallback())
                {
                    hash.add(c);
                    if (!(top && how.lightList && is(*c, "SceneUtil", "LightListCallback")))
                        out.traits |= Trait_Controller;
                }
                if (!n.getCullingActive() || n.getComputeBoundingSphereCallback())
                    out.traits |= Trait_UnknownNode;
                if (!top && n.getNodeMask() == kHidden)
                    return;
                if (!top && n.getNodeMask() != ~0u)
                    out.traits |= Trait_UnknownNode;

                if (const osg::StateSet* set = n.getStateSet())
                {
                    out.traits |= stateTraits(*set);
                    if (how.deep)
                        hashState(*set, hash);
                    chain.push_back(set);
                }
                below(n, top);
                if (n.getStateSet())
                    chain.pop_back();
            }

            void below(const osg::Node& n, bool top)
            {
                const std::type_info& type = typeid(n);
                if (n.asDrawable())
                {
                    if (type != typeid(osg::Geometry))
                    {
                        const std::string_view name = n.className();
                        out.traits |= name.find("Particle") != name.npos ? Trait_Particles
                            : name.find("Rig") != name.npos || name.find("Morph") != name.npos ? Trait_Deformed
                                                                                                 : Trait_UnknownNode;
                        return;
                    }
                    const osg::Geometry& g = static_cast<const osg::Geometry&>(n);
                    out.traits |= shape(g, chain, out);
                    hash.add(geometryVersion(g));
                    for (const auto& set : g.getPrimitiveSetList())
                        hash.add(set.valid() ? set->getModifiedCount() + address(set.get()) : 0);
                    return;
                }
                const osg::Group* group = n.asGroup();
                if (const osg::Transform* t = n.asTransform())
                {
                    if (type != typeid(osg::MatrixTransform) && !is(n, "NifOsg", "MatrixTransform")
                        && !is(n, "SceneUtil", "PositionAttitudeTransform"))
                        out.traits |= Trait_UnknownNode;
                    if (t->getReferenceFrame() != osg::Transform::RELATIVE_RF)
                        out.traits |= Trait_UnknownNode;
                    osg::Matrix m;
                    t->computeLocalToWorldMatrix(m, nullptr);
                    if (!top && !m.isIdentity())
                        out.traits |= Trait_InnerPlace;
                }
                else if (dynamic_cast<const osg::Switch*>(&n) || dynamic_cast<const osg::LOD*>(&n)
                    || dynamic_cast<const osg::Sequence*>(&n))
                    out.traits |= Trait_Switch;
                else if (dynamic_cast<const osg::Billboard*>(&n))
                    out.traits |= Trait_Billboard;
                else if (type != typeid(osg::Group) && type != typeid(osg::Geode))
                    out.traits |= Trait_UnknownNode; // a light source registers itself while it is culled, for one
                if (!group || (top && how.alone))
                    return;
                hash.add(group->getNumChildren());
                for (unsigned i = 0; i < group->getNumChildren(); ++i)
                    node(*group->getChild(i), false);
            }
        };

        // ---- places --------------------------------------------------------------------------------------------------
        void pushPlace(osg::Matrixd& m, const osg::Node& n)
        {
            if (const osg::Transform* t = n.asTransform())
                t->computeLocalToWorldMatrix(m, nullptr);
        }

        // OSG multiplies rows by matrices: its first three rows are the columns here.
        template <class To>
        void setPlace(const osg::Matrixd& m, const osg::Vec3f& origin, To& to)
        {
            for (int i = 0; i < 3; ++i)
            {
                to.origin[i] = double(origin[i]) + m(3, i);
                for (int j = 0; j < 3; ++j)
                    to.rotationScale[3 * i + j] = static_cast<float>(m(i, j));
            }
        }

        // A sphere of the space round `m` in the space inside, so that toWorld() gives today's sphere back.
        Sphere inside(const osg::BoundingSphere& s, const osg::Matrixd& m)
        {
            if (!s.valid())
                return {};
            double longest = 0;
            for (int i = 0; i < 3; ++i)
                longest = std::max(longest, osg::Vec3d(m(i, 0), m(i, 1), m(i, 2)).length());
            const osg::Vec3d c = osg::Vec3d(s.center()) * osg::Matrixd::inverse(m);
            return { static_cast<float>(c.x()), static_cast<float>(c.y()), static_cast<float>(c.z()),
                static_cast<float>(s.radius() / longest) };
        }

        // ---- chunks --------------------------------------------------------------------------------------------------
        struct ChunkGroup
        {
            osg::Node* node = nullptr; // of the chunk, which holds it
            bool children = false; // the carriers are its children
            std::vector<osg::Node*> carriers;
            Reading reading;
        };
        class ChunkGroups : public osg::Object
        {
        public:
            ChunkGroups() = default;
            ChunkGroups(const ChunkGroups& copy, const osg::CopyOp& op = osg::CopyOp::SHALLOW_COPY)
                : osg::Object(copy, op)
            {
                // empty: a copy of a chunk has other nodes
            }
            META_Object(WGen, ChunkGroups)

            std::vector<ChunkGroup> groups;
            osg::Vec3f origin;
            bool active = false;
        };

        // What a shape holds in memory. One that two groups share counts twice: rather too much than too little.
        std::uint64_t bytesOf(const osg::Geometry& g)
        {
            std::uint64_t n = 0;
            osg::Geometry::ArrayList arrays;
            g.getArrayList(arrays);
            for (const auto& a : arrays)
                n += a->getTotalDataSize();
            for (const auto& p : g.getPrimitiveSetList())
                n += p->getTotalDataSize();
            return n;
        }

        const ChunkGroups* groupsIn(const osg::Node& chunk)
        {
            const osg::UserDataContainer* c = chunk.getUserDataContainer();
            for (unsigned i = c ? c->getNumUserObjects() : 0; i-- > 0;)
                if (const auto* g = dynamic_cast<const ChunkGroups*>(c->getUserObject(i)))
                    return g;
            return nullptr;
        }

        // The children of `top` that qualify, each whole, and what they are together. Nothing if `top` itself does not.
        Reading readChildren(const osg::Node& top, How how, std::vector<osg::Node*>& carriers)
        {
            how.alone = true;
            Reading all = readSubtree(top, how);
            osg::Group* group = const_cast<osg::Group*>(top.asGroup());
            if (!qualifies(all.traits) || !group)
                return all;
            how.alone = how.lightList = false;
            how.above = top.getStateSet();
            for (unsigned i = 0; i < group->getNumChildren(); ++i)
            {
                osg::Node& child = *group->getChild(i);
                // the node a reading starts from is not asked for these two: here both have to be the usual ones
                if (child.getNodeMask() != ~0u || child.getNumParents() != 1)
                    continue;
                if (const osg::Transform* t = child.asTransform())
                {
                    osg::Matrixd m;
                    t->computeLocalToWorldMatrix(m, nullptr);
                    if (!m.isIdentity())
                        continue;
                }
                Reading r = readSubtree(child, how);
                if (!qualifies(r.traits) || r.shapes.empty())
                    continue;
                all.add(std::move(r));
                carriers.push_back(&child);
            }
            return all;
        }

        std::uint64_t liveState(const osg::Node& base, const Reading& r)
        {
            Hash h;
            h.add(r.state);
            h.add(base.getNodeMask());
            h.add(base.getStateSet());
            h.add(base.getUpdateCallback());
            h.add(base.getCullCallback());
            h.add(base.asGroup() ? base.asGroup()->getNumChildren() : 0);
            return h.value;
        }

        // The object root: the only child, with the light list on it.
        osg::Node* rootOf(osg::Node& base)
        {
            osg::Group* g = base.asGroup();
            if (!g || g->getNumChildren() != 1)
                return nullptr;
            for (const osg::Callback* c = g->getChild(0)->getCullCallback(); c; c = c->getNestedCallback())
                if (is(*c, "SceneUtil", "LightListCallback"))
                    return g->getChild(0);
            return nullptr;
        }
    }

    void Reading::add(Reading&& other)
    {
        traits |= other.traits;
        Hash h;
        h.add(state);
        h.add(other.state);
        state = h.value;
        std::move(other.shapes.begin(), other.shapes.end(), std::back_inserter(shapes));
    }

    std::uint64_t geometryVersion(const osg::Geometry& g)
    {
        std::uint64_t version = 0;
        const auto add = [&](const osg::Array* a) {
            if (a && a->getNumElements() != 0 && a->getBinding() != osg::Array::BIND_OFF)
                version = version * 1000003ull + reinterpret_cast<std::uintptr_t>(a) + a->getModifiedCount();
        };
        add(g.getVertexArray());
        add(g.getNormalArray());
        add(g.getColorArray());
        add(g.getSecondaryColorArray());
        add(g.getFogCoordArray());
        for (unsigned i = 0; i < g.getNumTexCoordArrays(); ++i)
            add(g.getTexCoordArray(i));
        return version;
    }

    Reading readSubtree(const osg::Node& node, const How& how)
    {
        Reading r;
        Walk w{ r, {}, {}, how };
        if (how.above)
            w.chain.push_back(how.above);
        w.node(node, true);
        r.state = w.hash.value;
        return r;
    }

    void chunkMade(osg::Group& chunk, osg::Group* merged, const osg::Vec3f& origin, bool active)
    {
        osg::ref_ptr<ChunkGroups> all = new ChunkGroups;
        all->origin = origin;
        all->active = active;
        if (chunk.getStateSet() || chunk.asTransform())
            return; // not as createChunk() makes them: the whole chunk stays old
        for (unsigned i = 0; i < chunk.getNumChildren(); ++i)
        {
            osg::Node& child = *chunk.getChild(i);
            ChunkGroup g;
            g.node = &child;
            g.children = &child == merged;
            if (g.children)
                g.reading = readChildren(child, {}, g.carriers);
            else
            {
                g.reading = readSubtree(child, {});
                g.carriers.push_back(&child);
            }
            if (!qualifies(g.reading.traits))
                continue;
            if (!g.reading.shapes.empty())
                all->groups.push_back(std::move(g));
        }
        if (!all->groups.empty())
            chunk.getOrCreateUserDataContainer()->addUserObject(all);
    }

    // ---- WorldOsg ----------------------------------------------------------------------------------------------------
    WorldOsg::WorldOsg(World& world, Materials& materials, unsigned claimedBit, unsigned movable)
        : mWorld(world)
        , mMaterials(materials)
        , mBit(claimedBit)
        , mMovable(movable)
    {
    }

    WorldOsg::~WorldOsg()
    {
        for (const auto& [key, held] : mHeld)
            restore(held, mBit);
    }

    void WorldOsg::restore(const Held& held, unsigned bit)
    {
        for (const Carrier& c : held.carriers)
            if (c.node->getNodeMask() == bit)
                c.node->setNodeMask(c.former);
    }

    void WorldOsg::hold(std::uint64_t key, Held&& held)
    {
        Held& to = mHeld[key];
        restore(to, mBit);
        for (Carrier& c : held.carriers)
            c.former = c.node->getNodeMask();
        to = std::move(held);
    }

    WorldOsg::Live* WorldOsg::note(osg::Node& base)
    {
        const auto it = mLive.find(address(&base));
        if (it == mLive.end())
            return nullptr;
        if (!it->second.noted)
            mNoted.push_back(it->first);
        it->second.noted = true;
        return &it->second;
    }

    void WorldOsg::offer(osg::Node& base)
    {
        // What was noted for objects that are gone again goes in feed(). Where that never runs (no device), it goes here.
        if (mNoted.size() > 2 * mLive.size() + 1024)
            std::erase_if(mNoted, [&](std::uint64_t key) { return !mLive.count(key); });
        mLive[address(&base)].base = &base;
        Live& l = *note(base);
        l.due = mFrame + 1;
        l.dropped = l.changed = l.moved = false;
    }
    void WorldOsg::drop(osg::Node& base)
    {
        if (!mHeld.count(address(&base)))
            mLive.erase(address(&base)); // World never heard of it
        else if (Live* l = note(base))
            l->dropped = true;
    }
    void WorldOsg::move(osg::Node& base)
    {
        if (Live* l = note(base))
            l->moved = true;
    }
    void WorldOsg::change(osg::Node& base)
    {
        if (Live* l = note(base))
        {
            l->changed = true;
            l->due = mFrame + kQuietFrames;
        }
    }
    void WorldOsg::clear()
    {
        mCleared = true;
        mLive.clear();
        mNoted.clear();
        mAgain.clear();
    }
    void WorldOsg::reread() { mReread = true; }

    void WorldOsg::feed()
    {
        ++mFrame;
        if (mCleared)
            mWorld.clear();
        if (mReread)
        {
            for (auto& [key, l] : mLive)
            {
                note(*l.base);
                l.changed = true;
                l.due = mFrame;
            }
            for (const auto& [key, held] : mHeld)
                if (held.chunk)
                    mWorld.drop(key); // it comes back with the next paging view
        }
        mCleared = mReread = false;
        std::erase_if(mAgain, [&](const auto& again) {
            if (again.first > mFrame)
                return false;
            mWorld.drop(again.second); // the paging view names it again, and then it is read
            return true;
        });

        std::size_t kept = 0, read = 0;
        for (std::size_t i = 0; i < mNoted.size(); ++i)
        {
            const std::uint64_t key = mNoted[i];
            const auto it = mLive.find(key);
            if (it == mLive.end() || it->second.fed == mFrame)
                continue; // gone since, or noted twice: another object at the same address
            Live& l = it->second;
            l.fed = mFrame;
            if (l.dropped)
            {
                mWorld.drop(key);
                mLive.erase(it);
                continue;
            }
            if (l.changed)
                mWorld.change(key);
            if (l.due != 0 && l.due <= mFrame && read < kNewObjects)
            {
                ++read;
                bool later = false;
                mWorld.offer(readLive(*l.base, later));
                l.due = later ? mFrame + kQuietFrames : 0;
            }
            else if (l.moved && mWorld.slotFor(key) != kNone)
            {
                osg::Matrixd m;
                pushPlace(m, *l.base);
                pushPlace(m, *mHeld.at(key).top);
                Move to;
                setPlace(m, {}, to);
                mWorld.move(key, to.origin, to.rotationScale);
            }
            l.changed = l.moved = false;
            l.noted = l.due != 0;
            if (l.noted)
                mNoted[kept++] = key;
        }
        mNoted.resize(kept);
    }

    void WorldOsg::fill(Source& source, const Reading& reading, bool& later)
    {
        source.traits = reading.traits;
        Group& g = source.group;
        if (!qualifies(reading.traits))
            return; // no material is asked for
        for (const ShapeRead& s : reading.shapes)
            for (const Mesh& mesh : s.meshes)
            {
                Part p;
                p.mesh = mesh;
                p.material = mMaterials.acquire(s.chain, *s.geometry, later);
                for (int i = 0; i < 3; ++i)
                {
                    const bool first = g.parts.empty();
                    g.bounds.min[i] = first ? mesh.bounds.min[i] : std::min(g.bounds.min[i], mesh.bounds.min[i]);
                    g.bounds.max[i] = first ? mesh.bounds.max[i] : std::max(g.bounds.max[i], mesh.bounds.max[i]);
                }
                g.parts.push_back(std::move(p));
                if (g.parts.back().material.slot == kNone)
                    return; // judge() refuses it; what was asked for so far comes back
            }
    }

    Source WorldOsg::readLive(osg::Node& base, bool& later)
    {
        Source s;
        s.key = address(&base);
        if (const auto it = mHeld.find(s.key); it != mHeld.end())
            restore(it->second, mBit); // read it as it is by itself; World takes note that the bit is off
        Held held;
        held.node = held.parent = &base;
        osg::Node* root = rootOf(base);
        if (!root)
        {
            s.traits = Trait_UnknownNode;
            hold(s.key, std::move(held));
            return s;
        }
        Reading r = readSubtree(*root, { .lightList = true, .deep = true });
        std::vector<osg::Node*> carriers{ root };
        if (!qualifies(r.traits))
        {
            carriers.clear();
            Reading some = readChildren(*root, { .lightList = true, .deep = true }, carriers);
            held.children = !carriers.empty();
            if (held.children)
                r = std::move(some);
        }
        if (base.getStateSet())
            r.traits |= Trait_UnknownState;
        if (base.getUpdateCallback() || base.getCullCallback() || base.getEventCallback())
            r.traits |= Trait_Controller;
        if ((root->getNodeMask() & mBit) == 0)
            r.traits |= Trait_UnknownNode; // hidden, or of a kind that no camera would find under the bit
        held.top = root;
        for (osg::Node* n : carriers)
            held.carriers.push_back({ n });
        hold(s.key, std::move(held));

        osg::Matrixd m, local;
        pushPlace(m, base);
        pushPlace(m, *root);
        pushPlace(local, *root);
        setPlace(m, {}, s.group);
        s.group.flags = Group_Lit | Group_Near | Group_Moves | Group_CastsSun
            | (base.getNodeMask() & mMovable ? std::uint32_t(Group_CastsLamp) : 0u);
        s.group.sphere = s.lightSphere = inside(root->getBound(), local);
        s.witness = { address(root), liveState(base, r) };
        fill(s, r, later);
        return s;
    }

    const std::vector<std::uint64_t>& WorldOsg::groupsOf(const std::vector<osg::Node*>& chunks)
    {
        mKeys.clear();
        mNew.clear();
        std::size_t shapes = 0;
        for (osg::Node* chunk : chunks)
        {
            const ChunkGroups* all = chunk ? groupsIn(*chunk) : nullptr;
            if (!all)
                continue;
            for (std::size_t i = 0; i < all->groups.size(); ++i)
            {
                const std::uint64_t key = address(all->groups[i].node);
                if (!mHeld.count(key))
                {
                    if (shapes >= kNewShapes)
                        continue;
                    shapes += all->groups[i].reading.shapes.size();
                    mNew[key] = { chunk, i };
                }
                mKeys.push_back(key);
            }
        }
        return mKeys;
    }

    Source WorldOsg::readChunk(std::uint64_t key)
    {
        Source s;
        s.key = key;
        const auto it = mNew.find(key);
        if (it == mNew.end())
            return s;
        osg::Node& chunk = *it->second.chunk;
        const ChunkGroups& all = *groupsIn(chunk);
        const ChunkGroup& g = all.groups[it->second.index];

        Held held;
        held.node = g.node;
        held.parent = &chunk;
        held.origin = all.origin;
        held.chunk = true;
        held.children = g.children;
        held.top = g.node;
        for (osg::Node* n : g.carriers)
            held.carriers.push_back({ n });
        hold(key, std::move(held));

        osg::Matrixd m;
        pushPlace(m, *g.node);
        setPlace(m, all.origin, s.group);
        s.group.flags = (all.active ? Group_Lit | Group_Near : 0u) | Group_CastsSun;
        s.group.sphere = inside(g.node->getBound(), m);
        s.lightSphere = inside(chunk.getBound(), m);
        Hash h;
        h.add(g.reading.state);
        h.add(chunk.getNodeMask());
        s.witness = { address(&chunk), h.value };
        for (const ShapeRead& shape : g.reading.shapes)
            s.bytes += bytesOf(*shape.geometry);
        bool later = false;
        fill(s, g.reading, later);
        if (later)
            mAgain.emplace_back(mFrame + kQuietFrames, key);
        return s;
    }

    Seen WorldOsg::look(std::uint64_t key) const
    {
        Seen seen;
        const auto it = mHeld.find(key);
        if (it == mHeld.end() || it->second.carriers.empty())
            return seen;
        const Held& h = it->second;
        osg::Matrixd m;
        std::size_t claimed = 0;
        for (const Carrier& c : h.carriers)
            claimed += c.node->getNodeMask() == mBit;
        seen.claimed = claimed != 0; // one is enough: World then takes it off everywhere
        const How how{ .lightList = !h.chunk, .deep = !h.chunk };
        Reading r;
        if (h.children)
        {
            How one = how;
            one.alone = true;
            r = readSubtree(*h.top, one);
            one.alone = one.lightList = false;
            one.above = h.top->getStateSet();
            for (const Carrier& c : h.carriers)
                r.add(readSubtree(*c.node, one));
        }
        else
            r = readSubtree(*h.top, how);
        if (h.chunk)
        {
            seen.there = h.top->getNumParents() == 1 && h.top->getParent(0) == h.parent;
            Hash state;
            state.add(r.state);
            state.add(h.parent->getNodeMask());
            seen.witness = { address(h.parent.get()), state.value };
        }
        else
        {
            seen.there = h.node->getNumParents() != 0 && h.node->getParent(0)->getNumParents() != 0;
            seen.witness = { address(rootOf(*h.node)), liveState(*h.node, r) };
            pushPlace(m, *h.node);
        }
        for (const Carrier& c : h.carriers)
            if (h.children && (c.node->getNumParents() != 1 || c.node->getParent(0) != h.top))
                ++seen.witness.state;
        pushPlace(m, *h.top);
        if (claimed != 0 && claimed != h.carriers.size())
            ++seen.witness.state; // some carry the bit and some do not: never right
        setPlace(m, h.origin, seen);
        return seen;
    }

    void WorldOsg::write(const std::vector<MaskWrite>& masks)
    {
        for (const MaskWrite& w : masks)
        {
            const auto it = mHeld.find(w.key);
            if (it == mHeld.end())
                continue;
            for (Carrier& c : it->second.carriers)
                if (w.claimed)
                    c.node->setNodeMask(mBit);
                else if (c.node->getNodeMask() == mBit)
                    c.node->setNodeMask(c.former);
            const std::uint32_t slot = mWorld.slotFor(w.key);
            if (!w.claimed || slot == kNone)
                continue;
            if (slot >= mParentMask.size())
                mParentMask.resize(slot + 1);
            mParentMask[slot] = it->second.parent->getNodeMask();
        }
    }

    void WorldOsg::release(const std::vector<std::uint64_t>& keys)
    {
        for (std::uint64_t key : keys)
        {
            const auto it = mHeld.find(key);
            if (it == mHeld.end())
                continue;
            restore(it->second, mBit);
            mHeld.erase(it);
        }
    }
}
