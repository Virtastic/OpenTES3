// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part material, step 1 (docs/webgpu-engine/material.md): what a surface is, once for all
// objects that share it, and the answer whether a group can be drawn by the new path yet.
//
// Pure: no OSG, no webgpu.h, C++17; the host test is test/gen_material_test.cpp. The rules of gen_types.hpp hold here
// too: an id made from an address names an object and is never followed, and all of it can be made again after a device
// loss from what is kept here.
#pragma once

#include "gen_ground.hpp"
#include "gen_types.hpp"

#include <algorithm>
#include <cstring>
#include <string_view>
#include <unordered_map>

namespace omw::gen
{
    // ---- what the shader reads ----------------------------------------------------------------------------------------
    // Bind group 1, binding 0: a uniform block, constant while the material lives. gen-wgsl.mjs MATERIAL is the same list
    // (the test compares them, and both with where naga puts each member).
    struct GpuMaterial
    {
        float emission[4];
        float ambient[4];
        float diffuse[4];
        float specular[4];
        float matF0[4];
        float matParams[4];
        float shininess;
        float alphaRef;
        float distortionStrength;
        float emissiveMult;
        float specStrength;
        float skinAmount;
        float selfGrain;
        std::int32_t colorMode;
        // The lamp behind a pane (OT3-1245, ?windowlight=1). 0 in every shape taken here: a pane has a uniform of its own that moves with
        // the hour, a chunk is read once, so its lamp would stand still. gen_world_osg.cpp leaves it to the old path.
        float windowGlow[3];
        float whiteWater; // falling water (OT3-1264, ?whitewater=1): 1 a waterfall's sheet, 0.5 a palace pool, 0 all else
        float ghostLook[2]; // the fade of a ghost (lib/material/ghost.glsl); (0, 1): none
        float flameBreath; // a flame that moves with its lamp (OT3-1240, ?flamebreath=1): only on particles, which are not taken; 0 here
        float reserved2;
    };
    static_assert(sizeof(GpuMaterial) == 160 && offsetof(GpuMaterial, ghostLook) == 144 && offsetof(GpuMaterial, matF0) == 64 && offsetof(GpuMaterial, shininess) == 96
        && offsetof(GpuMaterial, colorMode) == 124 && offsetof(GpuMaterial, windowGlow) == 128
        && offsetof(GpuMaterial, whiteWater) == 140 && offsetof(GpuMaterial, flameBreath) == 152);

    // The names today's uniforms have (the `.reflect` sidecar's), and where each goes.
    struct MaterialMember
    {
        std::string_view name;
        std::uint32_t offset, count;
        bool integer;
    };
    constexpr MaterialMember kMaterialMembers[] = {
        { "osg_FrontMaterial_emission", offsetof(GpuMaterial, emission), 4, false },
        { "osg_FrontMaterial_ambient", offsetof(GpuMaterial, ambient), 4, false },
        { "osg_FrontMaterial_diffuse", offsetof(GpuMaterial, diffuse), 4, false },
        { "osg_FrontMaterial_specular", offsetof(GpuMaterial, specular), 4, false },
        { "matF0", offsetof(GpuMaterial, matF0), 4, false },
        { "matParams", offsetof(GpuMaterial, matParams), 4, false },
        { "osg_FrontMaterial_shininess", offsetof(GpuMaterial, shininess), 1, false },
        { "alphaRef", offsetof(GpuMaterial, alphaRef), 1, false },
        { "distortionStrength", offsetof(GpuMaterial, distortionStrength), 1, false },
        { "emissiveMult", offsetof(GpuMaterial, emissiveMult), 1, false },
        { "specStrength", offsetof(GpuMaterial, specStrength), 1, false },
        { "skinAmount", offsetof(GpuMaterial, skinAmount), 1, false },
        { "selfGrain", offsetof(GpuMaterial, selfGrain), 1, false },
        { "colorMode", offsetof(GpuMaterial, colorMode), 1, true },
        { "windowGlow", offsetof(GpuMaterial, windowGlow), 3, false },
        { "whiteWater", offsetof(GpuMaterial, whiteWater), 1, false },
        { "ghostLook", offsetof(GpuMaterial, ghostLook), 2, false },
        { "flameBreath", offsetof(GpuMaterial, flameBreath), 1, false },
    };
    // Writes one of today's uniforms into the block. False, and nothing written: no such member, or another type or size.
    inline bool setMember(GpuMaterial& to, std::string_view name, const void* values, std::uint32_t count, bool integer)
    {
        for (const MaterialMember& m : kMaterialMembers)
            if (m.name == name)
            {
                if (m.count != count || m.integer != integer)
                    return false;
                std::memcpy(reinterpret_cast<unsigned char*>(&to) + m.offset, values, count * 4);
                return true;
            }
        return false;
    }

    // The material's own maps. Dark, glow (map), environment and bump maps have no place: those stay on the old path.
    enum MaterialMap : std::uint32_t
    {
        Map_Diffuse,
        Map_Normal,
        Map_Detail,
        Map_Decal,
        Map_Emissive,
        Map_Specular,
        kMaterialMaps,
    };
    constexpr std::string_view kMaterialMapNames[kMaterialMaps]
        = { "diffuseMap", "normalMap", "detailMap", "decalMap", "emissiveMap", "specularMap" };
    // The pass's maps, bind group 2: texture at 2n, sampler at 2n + 1.
    constexpr std::string_view kPassMapNames[] = { "shadowTexture0", "shadowTexture1", "sky" };

    constexpr std::uint32_t kGroupInput = 7; // vertex input: the group's number
    enum FrameBinding : std::uint32_t // bind group 0
    {
        Frame_Block = 0,
        Frame_Block2 = 1,
        Frame_Groups = 2,
        Frame_Lights = 3,
        Frame_GroupLights = 4,
    };
    constexpr std::uint32_t kMaterialBlock = 0; // bind group 1, then the maps:
    constexpr std::uint32_t mapTexture(std::uint32_t map) { return 1 + 2 * map; }
    constexpr std::uint32_t mapSampler(std::uint32_t map) { return 2 + 2 * map; }

    // The blocks lie in buffers of 256 slots. More materials means another buffer, never a bigger one: a bind group
    // and every bundle recorded with it name the buffer, so one that moved would void them all.
    constexpr std::uint32_t kMaterialStride = 512; // twice WebGPU's largest minUniformBufferOffsetAlignment: the ground's block is 304 bytes
    constexpr std::uint32_t kMaterialsPerPage = 256;
    static_assert(sizeof(GpuMaterial) + sizeof(GpuGroundMore) <= kMaterialStride);
    constexpr std::uint32_t blockSize(Surface s) { return sizeof(GpuMaterial) + (s == Surface::Ground ? sizeof(GpuGroundMore) : 0); }
    static_assert(kGroundMaps >= kMaterialMaps);
    constexpr std::uint32_t kMaxMaps = kGroundMaps;
    constexpr std::uint32_t mapCount(Surface s) { return s == Surface::Ground ? kGroundMaps : std::uint32_t(kMaterialMaps); }
    constexpr std::string_view mapName(Surface s, std::uint32_t map) { return s == Surface::Ground ? kGroundMapNames[map] : kMaterialMapNames[map]; }
    constexpr std::uint32_t materialPage(std::uint32_t slot) { return slot / kMaterialsPerPage; }
    constexpr std::uint32_t materialOffset(std::uint32_t slot) { return slot % kMaterialsPerPage * kMaterialStride; }

    // ---- what a material is ----------------------------------------------------------------------------------------------
    struct MapRef
    {
        std::uint64_t texture = 0; // TextureSource::id; 0: none
        std::uint64_t sampler = 0; // SamplerDesc::key()
    };
    // Everything that makes two draws need another bind group or another pipeline, but for the geometry's layout and the pass.
    struct MaterialDesc
    {
        GpuMaterial block{};
        GpuGroundMore ground{}; // right behind it, as the ground's shaders read them; a solid surface leaves it 0
        MapRef maps[kMaxMaps]{}; // of a solid surface MaterialMap, of the ground kGroundMapNames
        std::uint64_t vertexModule = 0, fragmentModule = 0; // the first 16 hex digits of the baked names
        std::uint64_t state = 0; // culling, winding, depth bias, ...: packed by the owner of the pipelines
    };
    static_assert(sizeof(MaterialDesc) == sizeof(GpuMaterial) + sizeof(GpuGroundMore) + 16 * kMaxMaps + 24); // no padding: compared and hashed as bytes
    static_assert(offsetof(MaterialDesc, block) == 0 && offsetof(MaterialDesc, ground) == sizeof(GpuMaterial)); // written as one

    inline bool same(const MaterialDesc& a, const MaterialDesc& b) { return std::memcmp(&a, &b, sizeof a) == 0; }
    inline std::size_t hashOf(const MaterialDesc& d)
    {
        static_assert(sizeof(MaterialDesc) % 8 == 0);
        std::uint64_t h = 0xcbf29ce484222325ull, w;
        for (std::size_t i = 0; i < sizeof d; i += 8)
        {
            std::memcpy(&w, reinterpret_cast<const unsigned char*>(&d) + i, 8);
            h = (h ^ w) * 0x9e3779b97f4a7c15ull;
            h ^= h >> 32;
        }
        return static_cast<std::size_t>(h);
    }

    // ---- the table --------------------------------------------------------------------------------------------------------
    // World asks for a material when a part enters and gives it back when the part leaves. Equal ones share a slot.
    class MaterialTable
    {
    public:
        MaterialHandle acquire(const MaterialDesc& d)
        {
            auto [it, fresh] = mByDesc.try_emplace(d, 0);
            if (fresh)
            {
                std::uint32_t slot;
                if (mFree.empty())
                {
                    slot = static_cast<std::uint32_t>(mSlots.size());
                    mSlots.emplace_back();
                }
                else
                {
                    slot = mFree.back();
                    mFree.pop_back();
                }
                it->second = slot;
                Slot& s = mSlots[slot];
                s.desc = d;
                ++s.serial;
                ++s.maps;
                s.live = true;
                mWrites.push_back(slot);
            }
            Slot& s = mSlots[it->second];
            ++s.users;
            return handle(it->second);
        }
        // The slot stays as it is until endFrame(): this frame's bundles may still name it.
        void release(MaterialHandle h)
        {
            Slot* s = find(h);
            if (s && s->users && --s->users == 0)
                mIdle.push_back(h.slot);
        }
        // After the submit. A material nobody took again since is gone.
        void endFrame()
        {
            for (const std::uint32_t slot : mIdle)
            {
                Slot& s = mSlots[slot];
                if (!s.live || s.users)
                    continue;
                mByDesc.erase(s.desc);
                s.live = false;
                mFree.push_back(slot);
            }
            mIdle.clear();
        }
        const MaterialDesc* get(MaterialHandle h) const
        {
            const Slot* s = const_cast<MaterialTable*>(this)->find(h);
            return s ? &s->desc : nullptr;
        }
        const MaterialDesc* at(std::uint32_t slot) const { return slot < mSlots.size() && mSlots[slot].live ? &mSlots[slot].desc : nullptr; }
        // Slots whose block have to be written before the next submit. Each once.
        void takeWrites(std::vector<std::uint32_t>& out)
        {
            out.clear();
            out.swap(mWrites);
            std::sort(out.begin(), out.end());
            out.erase(std::unique(out.begin(), out.end()), out.end());
            out.erase(std::remove_if(out.begin(), out.end(), [&](std::uint32_t s) { return !mSlots[s].live; }), out.end());
        }

        // The cache let a texture go or put another in its place (where the scene tells wg_moved.hpp's Moved). The bind groups that
        // name its view are void: mapsVersion() of their materials moves, and GroupAnswers takes the groups back.
        void textureGone(std::uint64_t texture)
        {
            if (!texture)
                return;
            for (Slot& s : mSlots)
                if (s.live)
                    for (const MapRef& m : s.desc.maps)
                        if (m.texture == texture)
                        {
                            ++s.maps;
                            ++mGone;
                            break;
                        }
        }
        // The filters were set again: every bind group names samplers that are no longer the right ones.
        void samplersChanged()
        {
            for (Slot& s : mSlots)
                if (s.live)
                    ++s.maps;
            ++mGone;
        }
        // A bind group made for a slot is good while this number stays. It never takes an old value again.
        std::uint32_t mapsVersion(std::uint32_t slot) const { return mSlots[slot].maps; }
        std::uint64_t gone() const { return mGone; } // moves with every textureGone() that hit a material

        // A lost device: every block again, every bind group again.
        void deviceLost()
        {
            mWrites.clear();
            for (std::uint32_t i = 0; i < mSlots.size(); ++i)
                if (mSlots[i].live)
                {
                    ++mSlots[i].maps;
                    mWrites.push_back(i);
                }
            ++mGone;
        }
        std::uint32_t pages() const { return static_cast<std::uint32_t>((mSlots.size() + kMaterialsPerPage - 1) / kMaterialsPerPage); }
        std::size_t live() const { return mByDesc.size(); }

    private:
        struct Slot
        {
            MaterialDesc desc;
            std::uint32_t serial = 0, users = 0, maps = 0;
            bool live = false;
        };
        struct Hash
        {
            std::size_t operator()(const MaterialDesc& d) const { return hashOf(d); }
        };
        struct Same
        {
            bool operator()(const MaterialDesc& a, const MaterialDesc& b) const { return same(a, b); }
        };
        MaterialHandle handle(std::uint32_t slot) const
        {
            MaterialHandle h;
            h.slot = slot;
            h.serial = mSlots[slot].serial;
            return h;
        }
        Slot* find(MaterialHandle h)
        {
            return h.slot < mSlots.size() && mSlots[h.slot].live && mSlots[h.slot].serial == h.serial ? &mSlots[h.slot] : nullptr;
        }
        std::vector<Slot> mSlots;
        std::vector<std::uint32_t> mFree, mIdle, mWrites;
        std::unordered_map<MaterialDesc, std::uint32_t, Hash, Same> mByDesc;
        std::uint64_t mGone = 0;
    };

    // ---- can it be drawn yet? -----------------------------------------------------------------------------------------------
    // Never beats Waiting beats Ready: for the lead, who adds the answer about vertices.
    constexpr Readiness worse(Readiness a, Readiness b)
    {
        return a == Readiness::Never || b == Readiness::Never ? Readiness::Never
            : a == Readiness::Waiting || b == Readiness::Waiting ? Readiness::Waiting
                                                                  : Readiness::Ready;
    }

    // Asked of today's scene. Asking starts the work (a compile, an upload); it never waits for it.
    class Assets
    {
    public:
        virtual ~Assets() = default;
        // Never: no such module in the bake, or the card refused the pipeline.
        virtual Readiness pipeline(const MaterialDesc&, const Mesh&) = 0;
        // Never: the card cannot take it.
        virtual Readiness texture(std::uint64_t id) = 0;
    };

    // The state of every group that is in, for its pipelines and textures.
    class GroupAnswers
    {
    public:
        void enter(GroupHandle h, const Group& g)
        {
            Item& i = mGroups[h.slot];
            i = Item();
            i.handle = h;
            i.parts.reserve(g.parts.size());
            for (const Part& p : g.parts)
                i.parts.push_back({ p.material, p.mesh, 0 });
        }
        void left(GroupHandle h)
        {
            const auto it = mGroups.find(h.slot);
            if (it != mGroups.end() && it->second.handle == h)
                mGroups.erase(it);
        }
        void everythingLeft() { mGroups.clear(); }

        // A geometry or a primitive set went, was uploaded again or lies elsewhere now (GenAccess::Listener::geometryGone). Any id: most
        // are of no group here. Looked at in the next refresh().
        void meshGone(std::uint64_t id)
        {
            if (id && !mGroups.empty())
                mGoneMeshes.push_back(id);
        }
        // What every bundle names has changed: an arena has a new buffer, or the pass is made of something else. Every ready group
        // goes back to Waiting for a frame, as after a lost texture, and is recorded again.
        void again() { mAgain = true; }

        // Once a frame, between two frames and before the cull: what changed since the last call, by slot. A group whose
        // texture went answers Waiting at least once, even if the texture is there again: its bind group and its
        // bundles name the old one.
        void refresh(const MaterialTable& table, Assets& assets, std::vector<Answer>& out)
        {
            out.clear();
            const bool gone = table.gone() != mGone, again = mAgain;
            mGone = table.gone();
            mAgain = false;
            std::sort(mGoneMeshes.begin(), mGoneMeshes.end());
            for (auto& [slot, i] : mGroups)
            {
                if (i.state == Readiness::Never)
                    continue;
                Readiness now = i.state;
                const bool all = again || (!mGoneMeshes.empty() && namesAny(i, mGoneMeshes));
                if (now == Readiness::Waiting)
                {
                    if (all) // from the start, and all of it at once: the work runs side by side
                    {
                        i.from = 0;
                        i.asked = false;
                    }
                    now = judge(i, table, assets);
                }
                else if (all || (gone && stale(i, table)))
                {
                    now = Readiness::Waiting;
                    i.from = 0;
                    i.asked = false;
                }
                if (now != i.state)
                {
                    i.state = now;
                    Answer a;
                    a.group = i.handle;
                    a.state = now;
                    out.push_back(a);
                }
            }
            mGoneMeshes.clear();
            std::sort(out.begin(), out.end(), [](const Answer& a, const Answer& b) { return a.group.slot < b.group.slot; });
        }
        Readiness state(GroupHandle h) const
        {
            const auto it = mGroups.find(h.slot);
            return it != mGroups.end() && it->second.handle == h ? it->second.state : Readiness::Never;
        }

    private:
        struct Piece
        {
            MaterialHandle material;
            Mesh mesh;
            std::uint32_t maps; // MaterialTable::mapsVersion when its textures were found ready
        };
        struct Item
        {
            GroupHandle handle;
            std::vector<Piece> parts;
            Readiness state = Readiness::Waiting; // what a group is until told otherwise: not reported
            std::size_t from = 0; // parts before this one are ready
            bool asked = false; // every part was asked once, so all the work has been started
        };

        static bool namesAny(const Item& i, const std::vector<std::uint64_t>& ids)
        {
            for (const Piece& p : i.parts)
                if (std::binary_search(ids.begin(), ids.end(), p.mesh.geometryId)
                    || std::binary_search(ids.begin(), ids.end(), p.mesh.primitiveId))
                    return true;
            return false;
        }
        // Has a texture gone that one of the parts already found ready (all of them, when the group is) uses?
        static bool stale(const Item& i, const MaterialTable& table)
        {
            for (std::size_t n = 0; n < i.from; ++n)
            {
                const Piece& p = i.parts[n];
                if (!table.get(p.material) || p.maps != table.mapsVersion(p.material.slot))
                    return true;
            }
            return false;
        }
        static Readiness judge(Item& i, const MaterialTable& table, Assets& assets)
        {
            // Nothing to draw, or a material that was given back while its group is in: the old path has it right.
            if (i.parts.empty())
                return Readiness::Never;
            if (stale(i, table))
                i.from = 0;
            Readiness all = Readiness::Ready;
            for (std::size_t n = i.from; n < i.parts.size(); ++n)
            {
                Piece& p = i.parts[n];
                const MaterialDesc* d = table.get(p.material);
                if (!d)
                    return Readiness::Never;
                Readiness one = assets.pipeline(*d, p.mesh);
                for (const MapRef& m : d->maps)
                    if (m.texture && one != Readiness::Never)
                        one = worse(one, assets.texture(m.texture));
                p.maps = table.mapsVersion(p.material.slot);
                if (one == Readiness::Never)
                    return one;
                all = worse(all, one);
                if (all == Readiness::Ready)
                    i.from = n + 1;
                else if (i.asked)
                    break;
            }
            i.asked = true;
            return all;
        }

        std::unordered_map<std::uint32_t, Item> mGroups;
        std::vector<std::uint64_t> mGoneMeshes;
        std::uint64_t mGone = 0;
        bool mAgain = false;
    };
}
