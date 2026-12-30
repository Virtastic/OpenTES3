// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, the ground (OT3-2602): from the engine's pieces of land (Terrain::TerrainDrawable) to groups of
// World. Off unless the page was opened with ?wgen=1&wgenground=1.
//
//   - A piece is a chunk of World like a paging chunk: it is there while the quad tree names it in the scene camera's view, and a piece
//     of another detail is another drawable, so it comes in new while the old one is let go. Until it is ready, today's path draws it.
//     Indoors it is kept for the way back (World::kAwaySeconds); one that stays with today's path is not.
//   - Its parts are its passes, in their order. All of them or none: World knows nothing smaller than a group.
//   - Claimed is a flag on the drawable, not a node mask: the piece keeps Mask_Terrain, so shadow maps, water, the local map, rain and
//     picking find exactly what they find today. Only the main scene's walk for the scene camera passes it over.
//   - World holds what it knows by key; so does this class, which keeps the drawable alive meanwhile.
//
// Main thread. OSG, but no webgpu.h. Host test: tools/world-osg/gen_ground_osg_test.cpp.
#pragma once

#include "../gen/world.hpp"

#include <osg/Group>
#include <osg/Vec3f>
#include <osg/ref_ptr>

#include <cstdint>
#include <unordered_map>
#include <utility>
#include <vector>

namespace osg
{
    class Geometry;
    class StateSet;
}
namespace Terrain
{
    class TerrainDrawable;
}

namespace omw::gen
{
    // Part material, for the ground.
    class GroundMaterials
    {
    public:
        virtual ~GroundMaterials() = default;
        // `chain`: the piece's state and one pass's. As Materials::acquire(); each handle comes back once in WorldFrame::unused.
        virtual MaterialHandle acquireGround(
            const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, bool& later)
            = 0;
        virtual std::uint64_t stateOf(MaterialHandle) const = 0; // MaterialDesc::state
    };

    class GroundOsg
    {
    public:
        // Pieces read in one frame: a teleport brings about 150, each with one to three passes whose shaders are looked up.
        static constexpr std::size_t kNewPieces = 32;
        static constexpr std::uint64_t kQuietFrames = 60; // until a piece that could not be read yet is asked again

        // `kind`: MWRender::Mask_Terrain.
        // Not here: a constructor may have to take its members down again, and TerrainDrawable is only a name in this file.
        GroundOsg(World& world, GroundMaterials& materials, unsigned kind);
        ~GroundOsg();
        GroundOsg(const GroundOsg&) = delete;
        GroundOsg& operator=(const GroundOsg&) = delete;

        // ---- between update and cull, before World::beginFrame() ------------------------------------------------------------
        void feed();
        void reread() { mReread = true; } // every shader was made again

        // ---- cull ---------------------------------------------------------------------------------------------------------------
        // SceneUtil::WGen::Hooks::groundInView(): appended to the keys for World::setChunks().
        void inView(const std::vector<osg::Group*>& places);
        void addKeys(std::vector<std::uint64_t>& keys) const { keys.insert(keys.end(), mKeys.begin(), mKeys.end()); }

        // ---- World's questions about a key of ours ---------------------------------------------------------------------------------
        bool has(std::uint64_t key) const { return mNew.count(key) != 0 || mHeld.count(key) != 0; }
        Source read(std::uint64_t key);
        Seen look(std::uint64_t key) const;
        bool write(const MaskWrite& mask); // false: not ours
        bool release(std::uint64_t key); // false: not ours

        // Mask_Terrain for a slot whose claimed group is a piece of ground; 0: it is none. For the camera's mask.
        unsigned kindOf(std::uint32_t slot) const { return slot < mOurs.size() && mOurs[slot] ? mKind : 0; }
        std::size_t held() const { return mHeld.size(); }

    private:
        struct Held
        {
            osg::ref_ptr<Terrain::TerrainDrawable> piece;
            osg::Vec3f origin;
            std::uint32_t slot = kNone; // while it is claimed
        };
        void unclaim(Held& held);

        World& mWorld;
        GroundMaterials& mMaterials;
        const unsigned mKind;
        std::uint64_t mFrame = 0;
        bool mReread = false;
        std::vector<std::uint64_t> mKeys; // of this cull
        std::unordered_map<std::uint64_t, Held> mNew; // named in this cull for the first time
        std::unordered_map<std::uint64_t, Held> mHeld;
        std::vector<std::pair<std::uint64_t, std::uint64_t>> mAgain; // frame, key
        std::vector<std::uint8_t> mOurs; // by slot
    };
}
