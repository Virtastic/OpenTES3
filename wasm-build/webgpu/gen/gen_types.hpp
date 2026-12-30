// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild: the types its parts share (docs/webgpu-engine/PLAN.md, "The contract").
//
//   FROZEN for step 1 since 2026-12-22 (version 1). Only the lead edits this file, and a change of a struct below
//   raises kVersion. Later steps add structs of their own.
//
// Rules of this file:
//   - plain data only: no OSG, no webgpu.h, no pointer that anybody follows. An `...Id` made from an address names
//     an object of today's scene cache and is never dereferenced (as in wgpu_scene.hpp). So the data can be copied
//     to another thread, and everything on the GPU can be made again from it after a device loss;
//   - a struct named Gpu... has the layout the shaders read: static_assert its size and offsets here, and WGSL's in
//     the test that reads both;
//   - what the main thread writes each frame is marked "each frame". Everything else changes only when the world does.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace omw::gen
{
    constexpr bool kFrozen = true;
    constexpr std::uint32_t kVersion = 1;

    constexpr std::uint32_t kMaxGroupLights = 32; // [Shaders] max lights of the web build
    constexpr std::uint32_t kMaxLights = 512; // in one view; when it is full the log says so
    constexpr std::uint32_t kNone = 0xffffffffu;

    // ---- numbers ------------------------------------------------------------------------------------------------
    // A slot is used again; `serial` tells the new owner from the old one.
    struct Handle
    {
        std::uint32_t slot = kNone;
        std::uint32_t serial = 0;
        bool operator==(const Handle& o) const { return slot == o.slot && serial == o.serial; }
    };
    struct GroupHandle : Handle
    {
    };
    struct MaterialHandle : Handle
    {
    };

    // ---- the world's side (part world writes, parts cull and material read) ----------------------------------------
    // Boxes, as OSG tests drawables: the old path's cull is matched box for box, and the boxes in view also feed the
    // range that today's shadow maps are fitted to (SHADOW.md, "Step 1 needs one thing").
    struct Box
    {
        float min[3] = { 1, 1, 1 };
        float max[3] = { -1, -1, -1 }; // max < min: empty
    };

    // For the small feature test, which OSG makes on the spheres of nodes and never on boxes.
    struct Sphere
    {
        float x = 0, y = 0, z = 0, r = -1; // r < 0: empty
    };

    // One shape's vertices and indices, where today's scene keeps them (the arenas of wgpu_scene.cpp): the shadow and
    // water passes of the old path draw the same bytes.
    struct Mesh
    {
        std::uint64_t geometryId = 0; // DrawSource::geometryId
        std::uint64_t geometryVersion = 0;
        std::uint64_t primitiveId = 0; // PrimitiveSource::id
        std::uint32_t primitiveVersion = 0;
        // Used while the player's eye is nearer than this to `bounds`, in world units. Not read for the original shape
        // (Part::mesh): that is what is drawn when no finer one applies or is ready. Given for 1080p and 60 degrees;
        // whoever draws scales it by the view, so that in effect the size on the screen decides.
        float nearerThan = 0;
        Box bounds; // in the group's space
    };

    // One shape of a group with one material: one draw.
    struct Part
    {
        Mesh mesh;
        MaterialHandle material;
        // RESERVED for finer shapes made on the player's machine (world shapes, gear shapes). Empty in step 1, and
        // whoever draws may ignore it there. Ordered by `nearerThan`, the smallest (finest) first. A finer shape may
        // share the original's vertices (same geometryId) and differ only in its indices (primitiveId), or bring its
        // own (another geometryId): a compacting cull needs the second. The level is
        // chosen once a frame per part, from the player's eye and not from the view that draws; which views use it is
        // settled when the first one is built. The arguments of a draw are the only place on the GPU where it shows.
        std::vector<Mesh> finer;
    };

    enum GroupFlag : std::uint32_t
    {
        Group_Lit = 1u << 0, // has a light list (distant chunks have none today)
        Group_Near = 1u << 1, // of the active cells
        Group_Moves = 1u << 2, // its place may change while it is in
        // Step 2 (part shadow). Set by world from the start, read by nobody in step 1.
        Group_CastsSun = 1u << 3,
        Group_CastsLamp = 1u << 4, // people and furniture, not walls, floors, ceilings or the lamp itself
        Group_Paged = 1u << 5, // of the paging view (World sets it): in the picture only while that view is walked
    };

    // What enters and leaves as one: a paging chunk, or one object's base node. One origin, one light list, and
    // drawn whole by the new path or whole by the old one.
    struct Group
    {
        double origin[3] = {}; // world units
        float rotationScale[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 }; // columns
        std::uint32_t flags = 0;
        Box bounds; // in the group's space, round every level of every part
        Sphere sphere; // of the node the group was made from: osg::Node::getBound(), in the group's space
        std::uint32_t ignoredLight = kNone; // a light of its own that does not light it (the torch in the own hand)
        std::vector<Part> parts;
    };

    struct Move
    {
        GroupHandle group;
        double origin[3] = {};
        float rotationScale[9] = {};
    };

    // RESERVED, with Part::finer: shapes that were made after the group had entered. The list replaces the part's
    // (empty: taken back). The old levels stay drawn until the new ones are ready.
    struct Refine
    {
        GroupHandle group;
        std::uint32_t part = 0; // index in Group::parts
        std::vector<Mesh> finer;
        Box groupBounds; // Group::bounds from now on
    };

    // Handed over once a frame, between the update and the cull; most frames it is empty.
    struct WorldChanges
    {
        struct Enter
        {
            GroupHandle handle;
            Group group;
        };
        std::vector<Enter> entered;
        std::vector<GroupHandle> left;
        std::vector<Move> moved;
        std::vector<Refine> refined;
        bool everythingLeft = false; // a new game, a loaded save, a lost device: `left` is not listed
        bool empty() const
        {
            return entered.empty() && left.empty() && moved.empty() && refined.empty() && !everythingLeft;
        }
    };

    // The answer to world, once a frame. World flips the group's mask only on Ready, and only between two frames:
    // the new path draws a group in a frame exactly if it was claimed when that frame's cull began.
    enum class Readiness : std::uint8_t
    {
        Waiting, // textures, vertices or pipelines are on their way: the old path draws it
        Ready,
        Never, // something of it cannot be drawn here: it stays old, ask no more
    };
    struct Answer
    {
        GroupHandle group;
        Readiness state = Readiness::Waiting;
    };

    // What the view test found, claimed groups only. Made inside OSG's cull (PLAN.md, "Shadow maps in step 1").
    struct GroupsInView
    {
        std::vector<std::uint32_t> slots; // GroupHandle::slot, ascending
        // Smallest and largest depth of the boxes in view, by OSG's rule. farDepth < nearDepth: nothing in view.
        double nearDepth = 1, farDepth = 0;
    };

    // A light as the choice of a group's lights sees it, in world space (the lead gives these to world each frame:
    // the lights that today's distance fade has not put out). Choosing needs no view: lightcut.hpp compares only
    // distances, reaches and ids.
    struct LightReach
    {
        float x = 0, y = 0, z = 0;
        float reach = 0; // radius x light radius multiplier
        std::int32_t id = 0; // LightSource::getId()
        std::uint32_t slot = kNone; // its place in the frame's GpuLight array, kept while the light is in reach
    };

    // ---- what the shaders read ---------------------------------------------------------------------------------------
    // Each frame, one per group in view, worked out on the CPU in double as OSG does. No solid object module reads the
    // combined matrix (material.md): the position is projectionMatrix (frame block) * modelView * vertex.
    struct GpuGroupMatrices
    {
        float modelView[16];
        // mat3x3: three columns of vec4. The fourth numbers are padding, RESERVED for values of one group: [3] "how lit",
        // 0 to 1 (OT3-1245); [7] and [11] for step 3 (fades, glow). Always written, 0 in step 1.
        float normal[12];
    };
    static_assert(sizeof(GpuGroupMatrices) == 112 && offsetof(GpuGroupMatrices, normal) == 64);

    // The second frame block, each frame: what today's material block holds that follows weather, hour and place.
    struct GpuFrameBlock2
    {
        float aerialHaze[4];
        float pbrState[4];
        float pbrEnvSky[3];
        float viewmodelShade; // OT3-1211, ?ownshadow=1: how much nearer to the light the first-person arms look their shade up; 0 for the world
        float pbrEnvHorizon[3];
        float pad1;
        float pbrEnvGround[3];
        float pad2;
        float viewmodelDepth[2]; // (0, 0) for the world
        float webDayCap;
        float sunDirectness;
    };
    static_assert(sizeof(GpuFrameBlock2) == 96 && offsetof(GpuFrameBlock2, pbrEnvSky) == 32 && offsetof(GpuFrameBlock2, viewmodelShade) == 44
        && offsetof(GpuFrameBlock2, pbrEnvHorizon) == 48 && offsetof(GpuFrameBlock2, pbrEnvGround) == 64
        && offsetof(GpuFrameBlock2, viewmodelDepth) == 80 && offsetof(GpuFrameBlock2, webDayCap) == 88
        && offsetof(GpuFrameBlock2, sunDirectness) == 92);

    enum LightFlag : std::uint32_t
    {
        Light_Still = 1u << 0, // stands where the cell has it
        Light_Negative = 1u << 1,
        Light_NoModel = 1u << 2,
        Light_Flickers = 1u << 3,
        Light_Bounced = 1u << 4, // its bounce is in the probes: its ambient is not added again
    };

    // Each frame, one per light in reach, in view space. The first 64 bytes are a column of today's LightBuffer
    // (lib/light/bindings-legacy.glsl), so the light code of step 1 is today's.
    struct GpuLight
    {
        float position[3];
        float constant;
        float ambient[3];
        float linear;
        float diffuse[3];
        float quadratic;
        float specular[3];
        float radius;
        std::uint32_t id; // LightSource::getId()
        std::uint32_t flags; // LightFlag
        std::int32_t shadowSlot; // -1: none (part shadow)
        float steady; // brightness without the flicker
    };
    static_assert(sizeof(GpuLight) == 80);
    static_assert(offsetof(GpuLight, ambient) == 16 && offsetof(GpuLight, diffuse) == 32
        && offsetof(GpuLight, specular) == 48 && offsetof(GpuLight, id) == 64);

    // One per group, written by world: which of the frame's lights reach it, by today's rule (LightCut::select of
    // components/sceneutil/lightcut.hpp, held ids included) and in today's order (by light id): the order of a sum
    // changes its last bits. The numbers are LightReach::slot. Written only when the choice changed.
    struct GpuGroupLights
    {
        std::uint32_t count;
        std::uint32_t packed[kMaxGroupLights / 2]; // two u16 each, the lower one first
    };
    static_assert(sizeof(GpuGroupLights) == 68);

    // The arguments of one drawIndexedIndirect (WebGPU's own layout). `instanceCount` 0: out of view. Who writes it
    // (the CPU, a compute pass) is the business of part cull alone.
    struct GpuDrawArgs
    {
        std::uint32_t indexCount;
        std::uint32_t instanceCount;
        std::uint32_t firstIndex;
        std::int32_t baseVertex;
        std::uint32_t firstInstance; // always 0 in step 1, see "The group's number" below
    };
    static_assert(sizeof(GpuDrawArgs) == 20);

    // The group's number reaches the vertex shader as an instance-rate attribute (uint32) from a buffer that holds
    // 0, 1, 2, ...: bound once per group at offset 4 * slot. It needs no optional feature.
    //
    // The material's own block is not here: it is part material's alone (a uniform beside the textures in bind group 1,
    // constant while the material lives). Nobody else reads it, so it may grow without breaking this file.
    enum BindGroup : std::uint32_t
    {
        Bind_Frame = 0, // frame block, second frame block; storage: group matrices, lights, group lights
        Bind_Material = 1, // the material's block, textures and samplers
        Bind_Pass = 2, // shadow maps, sky
        Bind_Later = 3, // parts light and shadow, step 2 on
    };

    // ---- the frame (the lead writes, everybody reads) -------------------------------------------------------------------
    // Reserved for parts light and terrain (step 2): bound to neutral values until they are used.
    struct GpuViewExtras
    {
        float clusterGrid[4]; // x, y, z counts; tile scale
        float clusterSlices[4]; // slice scale, bias; 0; 0
        float probeOrigin[4]; // xyz; 1 / step
        float probeSize[4]; // xyz; strength (0: off)
    };
    static_assert(sizeof(GpuViewExtras) == 64);

    enum class ViewKind : std::uint8_t
    {
        Main,
        Shadow, // step 2
        WaterMirror, // step 2
        WaterRefraction, // step 2
    };

    struct View
    {
        ViewKind kind = ViewKind::Main;
        double worldToView[16] = {}; // columns, as OSG gives it
        double projection[16] = {}; // remapped for the pass (wg_conventions.hpp), as the old path's is
        double planes[6][4] = {}; // world space, inward; { 0, 0, 0, 1 }: no plane (a sun view has none towards the sun)
        // The main view has no NEAR plane either: today's scene camera culls by the sides and the far plane only
        // (renderingmanager.cpp, DEFAULT_CULLING | FAR_PLANE_CULLING). With one, boxes between the eye and the near
        // plane are lost, and the range today's shadow maps are fitted to changes.
        std::uint32_t wantedFlags = 0, excludedFlags = 0; // a group is in when it has all of the first and none of the second
        // OSG's small feature culling: off at 0. In OSG's pixels, not the screen's (CullingSet::computePixelSizeVector:
        // 3 of them are about 2.3 on the screen at 1080p and 60 degrees). Every cull, WGSL too, uses that formula:
        // gen_cull.hpp is the reference.
        float smallFeaturePixels = 0;
        std::uint32_t width = 0, height = 0;
        // what the pass is made of: bundles are recorded for exactly this (TexFormat of scene_logic.hpp)
        std::array<std::uint8_t, 4> colourFormats{};
        std::uint8_t colourCount = 0, depthFormat = 0, samples = 1;
        bool reversedZ = false;
    };
}
