// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part world: from OSG's scene to gen/world.hpp and back (OT3-2592). Only OSG is needed, no
// OpenMW header and no webgpu.h, so the host test (tools/world-osg) runs
// it against the real OSG.
//
// What a group is here:
//   - a live object: key = its base node (position, turn, size); the claimed bit goes on the object root below it, the
//     only child, which carries the light list. Is not all of it solid, the bit goes on each child of the root that
//     qualifies instead: the pane of a lantern stays old, and so does a lamp's light source, which registers itself
//     while the old path's cull walks it (LightManager) and would go out if nobody came by;
//   - of a chunk: key = the node of the merged shapes; the bit goes on each of ITS CHILDREN that qualifies, so nothing in
//     the scene is moved, and what stays old is drawn in the order it always was;
//   - of a chunk: each object that was not merged has a transform of its own and is a group of its own; the bit goes on
//     that transform.
// All groups of a chunk choose their lights with the sphere of the whole chunk, whose light list they have today.
//
// Main thread, but for chunkMade().
#pragma once

#include "../gen/world.hpp"

#include <osg/Geometry>
#include <osg/Group>
#include <osg/Matrixd>
#include <osg/StateSet>

#include <cstdint>
#include <unordered_map>
#include <utility>
#include <vector>

namespace omw::gen
{
    // One shape as it was read: `parts` primitive sets of one geometry under one chain of state.
    struct ShapeRead
    {
        const osg::Geometry* geometry = nullptr;
        std::vector<const osg::StateSet*> chain; // from the claimed node down to the shape
        std::vector<Mesh> meshes;
    };
    struct Reading
    {
        std::vector<ShapeRead> shapes;
        std::uint32_t traits = 0;
        std::uint64_t state = 0; // Witness::state
        void add(Reading&& other);
    };

    // How a subtree is read. The node it starts from: what it does to the place is not looked at, and neither is its mask.
    struct How
    {
        bool lightList = false; // that node may carry today's light list
        bool deep = false; // the numbers and attributes inside the state sets go into Reading::state too
        bool alone = false; // that node without its children
        const osg::StateSet* above = nullptr; // of its parent, when that is part of the claimed subtree too
    };
    Reading readSubtree(const osg::Node& node, const How& how);

    // DrawSource::geometryVersion of a geometry without generic attributes: fillGeometry() of osg_wgpu_bridge.cpp.
    std::uint64_t geometryVersion(const osg::Geometry& geometry);

    // Any thread, once, before anybody else sees the chunk; it only adds a user object to `chunk`. `merged` may be null.
    void chunkMade(osg::Group& chunk, osg::Group* merged, const osg::Vec3f& origin, bool active);

    // Part material: what a shape's state is. Slot kNone: the new path cannot draw it, or, with `later` set, cannot tell yet
    // (no frame was drawn, a texture is empty): it is asked again kQuietFrames later. Each handle given comes back once in
    // WorldFrame::unused.
    class Materials
    {
    public:
        virtual ~Materials() = default;
        virtual MaterialHandle acquire(
            const std::vector<const osg::StateSet*>& chain, const osg::Geometry& geometry, bool& later)
            = 0;
    };

    class WorldOsg
    {
    public:
        // An object that changed is offered again when nothing happened to it for so many frames: a door that is opened
        // and shut would go back and forth otherwise.
        static constexpr std::uint64_t kQuietFrames = 60;
        // New shapes a frame that are read from chunks (their materials are looked up inside the cull): no group is begun after
        // so many, and the rest waits on the old path. A street of 500 is ours after a tenth of a second instead of after one
        // long frame, and the recorder needs longer anyway.
        static constexpr std::size_t kNewShapes = 64;
        // Live objects read in a frame: a cell that is loaded brings hundreds.
        static constexpr std::size_t kNewObjects = 64;

        // `claimedBit`: MWRender::Mask_Claimed. `movable`: the kind of objects that are furniture, MWRender::Mask_Object.
        WorldOsg(World& world, Materials& materials, unsigned claimedBit, unsigned movable);
        ~WorldOsg();
        WorldOsg(const WorldOsg&) = delete;
        WorldOsg& operator=(const WorldOsg&) = delete;

        // ---- update: SceneUtil::WGen::Hooks. Noted only; an object is read when the next frame begins, because its kind
        // and its turn are set after it came in. All but offer() may be called for any node. Nothing is lost while feed() is
        // not called yet, and what goes again meanwhile is let go at once.
        void offer(osg::Node& base);
        void drop(osg::Node& base);
        void move(osg::Node& base);
        void change(osg::Node& base);
        void clear();
        void reread();

        // ---- between update and cull, in this order: feed(), World::beginFrame(look), write(), release() -------------
        void feed();
        Seen look(std::uint64_t key) const;
        void write(const std::vector<MaskWrite>& masks);
        void release(const std::vector<std::uint64_t>& keys);

        // ---- cull ------------------------------------------------------------------------------------------------------
        // The keys for World::setChunks(), and what it asks for. Good until the next call.
        const std::vector<std::uint64_t>& groupsOf(const std::vector<osg::Node*>& chunks);
        Source readChunk(std::uint64_t key);

        // The node mask of the parent of a claimed group, as it was when the group was claimed: Mask_Static or Mask_Object.
        unsigned parentMask(std::uint32_t slot) const { return slot < mParentMask.size() ? mParentMask[slot] : 0; }

        std::size_t liveObjects() const { return mLive.size(); }
        std::size_t held() const { return mHeld.size(); }

    private:
        struct Carrier // of the claimed bit
        {
            osg::ref_ptr<osg::Node> node;
            unsigned former = ~0u;
        };
        struct Held // for every key World knows
        {
            osg::ref_ptr<osg::Node> node; // the key's
            osg::ref_ptr<osg::Node> parent; // the chunk; the base node of a live object
            osg::ref_ptr<osg::Node> top; // the only carrier, or the parent of all of them
            std::vector<Carrier> carriers;
            osg::Vec3f origin; // of the chunk
            bool chunk = false, children = false;
        };
        struct Live
        {
            osg::ref_ptr<osg::Node> base;
            std::uint64_t due = 0; // read it at this frame; 0: it has been read
            std::uint64_t fed = 0; // the last feed() that looked at it
            bool dropped = false, changed = false, moved = false, noted = false;
        };

        Live* note(osg::Node& base);
        Source readLive(osg::Node& base, bool& later);
        void hold(std::uint64_t key, Held&& held);
        static void restore(const Held& held, unsigned bit);
        void fill(Source& source, const Reading& reading, bool& later);

        World& mWorld;
        Materials& mMaterials;
        const unsigned mBit, mMovable;
        std::uint64_t mFrame = 0;
        bool mCleared = false, mReread = false;
        std::unordered_map<std::uint64_t, Live> mLive;
        std::vector<std::uint64_t> mNoted;
        std::unordered_map<std::uint64_t, Held> mHeld;
        std::vector<std::uint64_t> mKeys;
        struct New
        {
            osg::ref_ptr<osg::Node> chunk;
            std::size_t index = 0;
        };
        std::unordered_map<std::uint64_t, New> mNew;
        std::vector<std::pair<std::uint64_t, std::uint64_t>> mAgain; // frame, key: groups of chunks to read once more
        std::vector<unsigned> mParentMask; // by slot
    };
}
