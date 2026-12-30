// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_ground_osg.hpp.
#include "../gen/gen_pack.hpp" // before OSG, as in gen_state_osg.hpp

#include "gen_ground_osg.hpp"
#include "gen_world_osg.hpp"

#include <components/sceneutil/positionattitudetransform.hpp>
#include <components/terrain/terraindrawable.hpp>

#include <osg/PrimitiveSet>
#include <osg/StateSet>

#include <algorithm>

namespace omw::gen
{
    namespace
    {
        std::uint64_t address(const void* p) { return static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(p)); }

        // DrawSource::geometryId is the address of the osg::Geometry.
        const osg::Geometry& shapeOf(const Terrain::TerrainDrawable& t) { return t; }

        std::uint64_t stateOf(const Terrain::TerrainDrawable& piece)
        {
            std::uint64_t h = geometryVersion(piece);
            const auto add = [&](std::uint64_t v) { h = (h ^ v) * 0x9e3779b97f4a7c15ull, h ^= h >> 32; };
            add(address(piece.getStateSet()));
            for (const auto& pass : piece.getPasses())
                add(address(pass.get()));
            for (const auto& set : piece.getPrimitiveSetList())
            {
                add(address(set.get()));
                add(set->getModifiedCount());
            }
            return h;
        }

        // The piece in memory, as WorldOsg counts a shape. Indices and texture coordinates belong to many pieces and count for each.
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

        // Source::bytes of a piece that stays with today's path: more than World keeps for the way back. Nothing of it would be saved,
        // and the large ones among them would hold their composite maps, a megabyte and more each on the card, all the while.
        constexpr std::uint64_t kNotKept = World::kAwayBytes + 1;

        void place(const osg::Vec3f& at, double (&origin)[3], float (&rotationScale)[9])
        {
            for (int i = 0; i < 3; ++i)
                origin[i] = at[i];
            for (int i = 0; i < 9; ++i)
                rotationScale[i] = i % 4 == 0 ? 1.f : 0.f;
        }
    }

    GroundOsg::GroundOsg(World& world, GroundMaterials& materials, unsigned kind)
        : mWorld(world)
        , mMaterials(materials)
        , mKind(kind)
    {
    }

    GroundOsg::~GroundOsg()
    {
        for (auto& [key, held] : mHeld)
            unclaim(held);
    }

    void GroundOsg::unclaim(Held& held)
    {
        held.piece->setClaimed(false);
        if (held.slot < mOurs.size())
            mOurs[held.slot] = 0;
        held.slot = kNone;
    }

    void GroundOsg::feed()
    {
        ++mFrame;
        if (mReread)
        {
            for (const auto& [key, held] : mHeld)
                mWorld.drop(key); // the next view names it again, and then it is read again
            mAgain.clear();
        }
        mReread = false;
        std::erase_if(mAgain, [&](const auto& again) {
            if (again.first > mFrame)
                return false;
            mWorld.drop(again.second);
            return true;
        });
    }

    void GroundOsg::inView(const std::vector<osg::Group*>& places)
    {
        mKeys.clear();
        mNew.clear();
        for (osg::Group* node : places)
        {
            osg::Node* first = node && node->getNumChildren() != 0 ? node->getChild(0) : nullptr;
            const auto* at = dynamic_cast<const SceneUtil::PositionAttitudeTransform*>(node);
            auto* piece = at ? dynamic_cast<Terrain::TerrainDrawable*>(first) : nullptr;
            if (!piece)
                continue;
            const std::uint64_t key = address(static_cast<const osg::Geometry*>(piece));
            const osg::Vec3f origin = at->getPosition();
            if (const auto it = mHeld.find(key); it != mHeld.end())
            {
                // The cache hands out one piece again for the same place. Elsewhere it would be somebody else's idea of it.
                if (it->second.origin != origin)
                    mWorld.change(key, Why::ChunkMoved); // still claimed in this frame, drawn where it stood; old from the next one on
            }
            else
            {
                if (mNew.size() >= kNewPieces)
                    continue; // today's path draws it, and the next frame names it again
                mNew[key] = { piece, origin, kNone };
            }
            mKeys.push_back(key);
        }
    }

    Source GroundOsg::read(std::uint64_t key)
    {
        Source s;
        s.key = key;
        const auto found = mNew.find(key);
        if (found == mNew.end())
            return s;
        const Held& held = mHeld[key] = found->second;
        mNew.erase(found);
        const Terrain::TerrainDrawable& piece = *held.piece;

        Group& g = s.group;
        place(held.origin, g.origin, g.rotationScale);
        g.flags = piece.hasLightList() ? std::uint32_t(Group_Lit) : 0u;
        const osg::BoundingBox& b = piece.getBoundingBox();
        g.bounds = { { b.xMin(), b.yMin(), b.zMin() }, { b.xMax(), b.yMax(), b.zMax() } };
        const osg::BoundingSphere& ball = piece.getBound(); // what LightListCallback chooses the lamps by
        g.sphere = s.lightSphere = { ball.center().x(), ball.center().y(), ball.center().z(), ball.radius() };
        s.witness = { address(&piece), stateOf(piece) };
        s.bytes = kNotKept;

        // As WorldOsg reads a shape: a callback nobody knows, or an array the shaders do not have.
        if (piece.getDrawCallback() || piece.getComputeBoundingBoxCallback() || piece.getCullCallback() || piece.getUpdateCallback())
        {
            s.traits = Trait_Controller;
            return s;
        }
        if (piece.getSecondaryColorArray() || piece.getFogCoordArray() || piece.getNumVertexAttribArrays() != 0
            || piece.getNumPrimitiveSets() != 1 || !piece.getPrimitiveSet(0)->getDrawElements() || !b.valid())
        {
            s.traits = Trait_UnknownState;
            return s;
        }
        s.traits = 0;

        Mesh mesh;
        mesh.geometryId = address(&shapeOf(piece));
        mesh.geometryVersion = geometryVersion(piece);
        mesh.primitiveId = address(piece.getPrimitiveSet(0));
        mesh.primitiveVersion = piece.getPrimitiveSet(0)->getModifiedCount();
        mesh.bounds = g.bounds;
        std::vector<std::uint64_t> states;
        bool later = false;
        for (const auto& pass : piece.getPasses())
        {
            Part p;
            p.mesh = mesh;
            p.material = mMaterials.acquireGround({ piece.getStateSet(), pass.get() }, shapeOf(piece), later);
            g.parts.push_back(p);
            if (p.material.slot == kNone)
                break; // judge() refuses the piece whole, and what was asked for so far comes back
            states.push_back(mMaterials.stateOf(p.material));
        }
        if (states.size() == g.parts.size() && !goodPasses(states, testsEqualDepth))
            s.traits = Trait_Blend;
        else if (states.size() == g.parts.size())
            s.bytes = bytesOf(piece);
        if (later)
            mAgain.emplace_back(mFrame + kQuietFrames, key);
        return s;
    }

    Seen GroundOsg::look(std::uint64_t key) const
    {
        Seen seen;
        const auto it = mHeld.find(key);
        if (it == mHeld.end())
            return seen;
        const Held& h = it->second;
        seen.there = true; // a piece that the view no longer names is let go by World::beginFrame(), in its own time
        seen.claimed = h.piece->isClaimed();
        place(h.origin, seen.origin, seen.rotationScale);
        seen.witness = { address(h.piece.get()), stateOf(*h.piece) };
        return seen;
    }

    bool GroundOsg::write(const MaskWrite& w)
    {
        const auto it = mHeld.find(w.key);
        if (it == mHeld.end())
            return false;
        Held& h = it->second;
        unclaim(h);
        const std::uint32_t slot = w.claimed ? mWorld.slotFor(w.key) : kNone;
        if (slot == kNone)
            return true;
        h.piece->setClaimed(true);
        h.slot = slot;
        if (slot >= mOurs.size())
            mOurs.resize(slot + 1);
        mOurs[slot] = 1;
        return true;
    }

    bool GroundOsg::release(std::uint64_t key)
    {
        const auto it = mHeld.find(key);
        if (it == mHeld.end())
            return false;
        unclaim(it->second);
        mHeld.erase(it);
        return true;
    }
}
