// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The material table and the answer "can this group be drawn yet" (gen/gen_material.hpp). With the argument `layout`
// it prints where the C++ side puts every member and map, for server/test/webgpu-genmaterial.test.ts to compare with
// the shaders.
#include "../gen/gen_material.hpp"
#include "check.hpp"

#include <map>
#include <set>
#include <string>
#include <type_traits>

using namespace omw::gen;

static_assert(std::is_trivially_copyable_v<MaterialDesc> && std::is_trivially_copyable_v<GpuMaterial>);

namespace
{
    struct Fake : Assets
    {
        std::map<std::uint64_t, Readiness> textures, pipelines; // by id, by fragment module; not there: Ready
        std::set<std::uint64_t> askedPipelines, askedTextures;
        int asks = 0;
        Readiness pipeline(const MaterialDesc& d, const Mesh&) override
        {
            ++asks;
            askedPipelines.insert(d.fragmentModule);
            const auto it = pipelines.find(d.fragmentModule);
            return it == pipelines.end() ? Readiness::Ready : it->second;
        }
        Readiness texture(std::uint64_t id) override
        {
            ++asks;
            askedTextures.insert(id);
            const auto it = textures.find(id);
            return it == textures.end() ? Readiness::Ready : it->second;
        }
    };
    MaterialDesc desc(std::uint64_t texture, std::uint64_t fragment = 1)
    {
        MaterialDesc d;
        d.maps[Map_Diffuse].texture = texture;
        d.fragmentModule = fragment;
        return d;
    }
    GroupHandle group(std::uint32_t slot, std::uint32_t serial = 1)
    {
        GroupHandle h;
        h.slot = slot;
        h.serial = serial;
        return h;
    }
    Group of(std::initializer_list<MaterialHandle> materials)
    {
        Group g;
        for (const MaterialHandle m : materials)
        {
            g.parts.emplace_back();
            g.parts.back().material = m;
        }
        return g;
    }

    void members()
    {
        GpuMaterial m{};
        const float four[4] = { 1, 2, 3, 4 }, one = 5;
        const std::int32_t mode = 2;
        CHECK(setMember(m, "osg_FrontMaterial_diffuse", four, 4, false) && m.diffuse[3] == 4);
        CHECK(setMember(m, "emissiveMult", &one, 1, false) && m.emissiveMult == 5);
        CHECK(setMember(m, "colorMode", &mode, 1, true) && m.colorMode == 2);
        CHECK(m.whiteWater == 0 && setMember(m, "whiteWater", &one, 1, false) && m.whiteWater == 5); // OT3-1264: 0 until somebody sets it
        MaterialDesc dry, wet;
        CHECK(setMember(wet.block, "whiteWater", &one, 1, false) && !same(dry, wet)); // the sheet and the rock behind it share no slot
        CHECK(m.windowGlow[0] == 0 && setMember(m, "windowGlow", four, 3, false) && m.windowGlow[2] == 3 && m.whiteWater == 5); // OT3-1245
        CHECK(!setMember(m, "colorMode", &one, 1, false)); // another type
        CHECK(!setMember(m, "matParams", four, 3, false)); // another size
        CHECK(!setMember(m, "aerialHaze", four, 4, false)); // the frame's, not the material's
        std::uint32_t end = 0;
        for (const MaterialMember& x : kMaterialMembers) // every byte belongs to one member
        {
            CHECK(x.offset == end);
            end = x.offset + 4 * x.count;
        }
        CHECK(end == offsetof(GpuMaterial, reserved2) && end + 4 == sizeof(GpuMaterial)); // WGSL rounds the block up to 16
    }

    void table()
    {
        MaterialTable t;
        std::vector<std::uint32_t> w;
        const MaterialHandle a = t.acquire(desc(10)), b = t.acquire(desc(11)), a2 = t.acquire(desc(10));
        CHECK(a == a2 && !(a == b) && t.live() == 2);
        t.takeWrites(w);
        CHECK(w.size() == 2);
        t.takeWrites(w);
        CHECK(w.empty());

        // one user left: it stays
        t.release(a);
        t.endFrame();
        CHECK(t.get(a) != nullptr);
        // the last one goes: readable until the frame is over, and taken up again within it
        t.release(a);
        CHECK(t.get(a) != nullptr);
        const MaterialHandle back = t.acquire(desc(10));
        CHECK(back == a);
        t.endFrame();
        CHECK(t.get(a) != nullptr);
        t.takeWrites(w);
        CHECK(w.empty()); // never left, not written again
        t.release(a);
        t.release(a); // once too often: ignored
        t.endFrame();
        CHECK(t.get(a) == nullptr && t.live() == 1);
        t.release(a); // stale: ignored
        // the slot's next owner is somebody else
        const std::uint32_t before = t.mapsVersion(a.slot);
        const MaterialHandle c = t.acquire(desc(12));
        CHECK(c.slot == a.slot && !(c == a) && t.get(a) == nullptr && t.get(c)->maps[0].texture == 12);
        CHECK(t.mapsVersion(c.slot) != before); // a bind group made for the old one is void
        t.takeWrites(w);
        CHECK(w.size() == 1 && w[0] == c.slot);

        // released twice in one frame with a taking in between: freed once
        t.release(c);
        t.acquire(desc(12));
        t.release(c);
        t.endFrame();
        const MaterialHandle x = t.acquire(desc(20)), y = t.acquire(desc(21));
        CHECK(x.slot != y.slot);

        // any difference is another material
        MaterialDesc g = desc(20);
        g.block.windowGlow[0] = 1;
        CHECK(!(t.acquire(g) == x));
        g = desc(20);
        g.maps[Map_Diffuse].sampler = 7;
        CHECK(!(t.acquire(g) == x));
        g = desc(20);
        g.state = 1;
        CHECK(!(t.acquire(g) == x));

        t.takeWrites(w);
        const std::uint32_t v = t.mapsVersion(x.slot);
        t.deviceLost();
        t.takeWrites(w);
        CHECK(w.size() == t.live() && t.mapsVersion(x.slot) != v);

        // pages do not grow, they are added
        MaterialTable big;
        MaterialHandle last;
        for (std::uint64_t i = 1; i <= 600; ++i)
            last = big.acquire(desc(i));
        CHECK(big.pages() == 3 && materialPage(last.slot) == 2 && materialOffset(last.slot) == (599 - 512) * kMaterialStride);
    }

    void answers()
    {
        MaterialTable t;
        GroupAnswers g;
        Fake f;
        std::vector<Answer> out;
        const MaterialHandle one = t.acquire(desc(10, 1)), two = t.acquire(desc(11, 2)), odd = t.acquire(desc(12, 3));
        f.textures[10] = Readiness::Waiting;
        f.pipelines[2] = Readiness::Waiting;
        f.pipelines[3] = Readiness::Never;
        g.enter(group(5), of({ one, two }));
        g.enter(group(2), of({ two }));
        g.enter(group(1), of({ two, odd }));
        g.enter(group(9), of({}));
        g.refresh(t, f, out);
        // Never is said at once, though a part before it still waits; so is a group with nothing to draw
        CHECK(out.size() == 2 && out[0].group == group(1) && out[0].state == Readiness::Never && out[1].group == group(9));
        // everything was asked for in the first frame, so all the work runs side by side
        CHECK(f.askedPipelines.count(1) && f.askedPipelines.count(2) && f.askedTextures.count(10) && f.askedTextures.count(11));
        g.refresh(t, f, out);
        CHECK(out.empty());
        f.textures[10] = Readiness::Ready;
        g.refresh(t, f, out);
        CHECK(out.empty());
        f.pipelines[2] = Readiness::Ready;
        g.refresh(t, f, out);
        CHECK(out.size() == 2 && out[0].group == group(2) && out[1].group == group(5) && out[1].state == Readiness::Ready);
        f.asks = 0;
        g.refresh(t, f, out);
        CHECK(out.empty() && f.asks == 0); // ready groups cost nothing

        // a texture is replaced and there again at once: its groups still go back for a frame, the others stay
        t.textureGone(10);
        t.textureGone(777); // nobody's
        g.refresh(t, f, out);
        CHECK(out.size() == 1 && out[0].group == group(5) && out[0].state == Readiness::Waiting);
        g.refresh(t, f, out);
        CHECK(out.size() == 1 && out[0].state == Readiness::Ready);

        // it goes while the group waits for a later part: the part already found ready is asked again
        g.enter(group(6), of({ one, two }));
        f.pipelines[2] = Readiness::Waiting;
        g.refresh(t, f, out);
        CHECK(out.empty());
        t.textureGone(10);
        f.textures[10] = Readiness::Waiting;
        f.pipelines[2] = Readiness::Ready;
        g.refresh(t, f, out); // slot 5 goes back, slot 6 must not become ready
        CHECK(out.size() == 1 && out[0].group == group(5) && g.state(group(6)) == Readiness::Waiting);
        f.textures[10] = Readiness::Ready;
        g.refresh(t, f, out);
        CHECK(out.size() == 2);

        // the slot's next group: nothing of the old one
        g.left(group(5));
        g.enter(group(5, 2), of({ two }));
        g.left(group(5)); // late: ignored
        CHECK(g.state(group(5)) == Readiness::Never && g.state(group(5, 2)) == Readiness::Waiting);
        g.refresh(t, f, out);
        CHECK(out.size() == 1 && out[0].group == group(5, 2) && out[0].state == Readiness::Ready);

        // a mesh is uploaded again: the groups with it go back for a frame; ids of nobody here change nothing
        g.everythingLeft();
        {
            Group a = of({ two, two }), b = of({ two });
            a.parts[1].mesh.geometryId = 70;
            a.parts[1].mesh.primitiveId = 71;
            b.parts[0].mesh.geometryId = 80;
            b.parts[0].mesh.primitiveId = 81;
            g.enter(group(20), a);
            g.enter(group(21), b);
        }
        g.refresh(t, f, out);
        CHECK(out.size() == 2 && out[0].state == Readiness::Ready && out[1].state == Readiness::Ready);
        g.meshGone(999);
        g.meshGone(0);
        g.refresh(t, f, out);
        CHECK(out.empty());
        for (const std::uint64_t id : { 70u, 71u })
        {
            g.meshGone(id);
            g.refresh(t, f, out);
            CHECK(out.size() == 1 && out[0].group == group(20) && out[0].state == Readiness::Waiting);
            g.refresh(t, f, out);
            CHECK(out.size() == 1 && out[0].state == Readiness::Ready);
        }
        // an arena moved, or the pass is another one: all of them, once
        g.again();
        g.refresh(t, f, out);
        CHECK(out.size() == 2 && out[0].state == Readiness::Waiting && out[1].state == Readiness::Waiting);
        // and those that still wait are asked from their first part on
        g.again();
        f.asks = 0;
        g.refresh(t, f, out);
        CHECK(out.size() == 2 && out[0].state == Readiness::Ready && f.asks == 6); // three parts: pipeline and texture each
        g.refresh(t, f, out);
        CHECK(out.empty());
        // the filters were set again: every material's bind group is void
        const std::uint32_t before = t.mapsVersion(two.slot);
        t.samplersChanged();
        CHECK(t.mapsVersion(two.slot) != before);
        g.refresh(t, f, out);
        CHECK(out.size() == 2 && out[1].state == Readiness::Waiting);
        // that alone brings the old filter back: what a material samples with is a value in it, and only reading the surface again
        // changes it (gen_glue.cpp samplersChanged). It is another material then.
        MaterialDesc read = desc(11, 2);
        CHECK(t.at(two.slot)->maps[0].sampler == read.maps[0].sampler);
        read.maps[0].sampler ^= 1;
        const MaterialHandle filtered = t.acquire(read);
        CHECK(filtered.slot != two.slot && t.at(filtered.slot)->maps[0].sampler == read.maps[0].sampler);

        // a material given back too early never draws
        t.release(one);
        t.endFrame();
        g.enter(group(7), of({ one }));
        g.refresh(t, f, out);
        CHECK(g.state(group(7)) == Readiness::Never);
        g.everythingLeft();
        g.refresh(t, f, out);
        CHECK(out.empty());

        CHECK(worse(Readiness::Ready, Readiness::Waiting) == Readiness::Waiting);
        CHECK(worse(Readiness::Never, Readiness::Waiting) == Readiness::Never);
        CHECK(worse(Readiness::Ready, Readiness::Ready) == Readiness::Ready);
    }

    void layout()
    {
        for (const MaterialMember& m : kMaterialMembers)
            std::printf("material %u %u %s %.*s\n", m.offset, m.count, m.integer ? "int" : "float", int(m.name.size()), m.name.data());
        std::printf("size material %zu\nsize frame2 %zu\nsize groups %zu\nsize lights %zu\nsize groupLights %zu\n", sizeof(GpuMaterial),
            sizeof(GpuFrameBlock2), sizeof(GpuGroupMatrices), sizeof(GpuLight), sizeof(GpuGroupLights));
#define AT(k, s, m) std::printf("%s %zu %s\n", k, offsetof(s, m), #m)
        AT("frame2", GpuFrameBlock2, aerialHaze);
        AT("frame2", GpuFrameBlock2, pbrState);
        AT("frame2", GpuFrameBlock2, pbrEnvSky);
        AT("frame2", GpuFrameBlock2, viewmodelShade);
        AT("frame2", GpuFrameBlock2, pbrEnvHorizon);
        AT("frame2", GpuFrameBlock2, pbrEnvGround);
        AT("frame2", GpuFrameBlock2, viewmodelDepth);
        AT("frame2", GpuFrameBlock2, webDayCap);
        AT("frame2", GpuFrameBlock2, sunDirectness);
        AT("groups", GpuGroupMatrices, modelView);
        AT("groups", GpuGroupMatrices, normal);
        AT("lights", GpuLight, position);
        AT("lights", GpuLight, id);
        AT("lights", GpuLight, flags);
        AT("lights", GpuLight, shadowSlot);
        AT("lights", GpuLight, steady);
        AT("groupLights", GpuGroupLights, count);
        AT("groupLights", GpuGroupLights, packed);
        std::printf("bind frame %d %d\nbind frame2 %d %d\nbind groups %d %d\nbind lights %d %d\nbind groupLights %d %d\nbind material %d %u\n",
            Bind_Frame, Frame_Block, Bind_Frame, Frame_Block2, Bind_Frame, Frame_Groups, Bind_Frame, Frame_Lights, Bind_Frame,
            Frame_GroupLights, Bind_Material, kMaterialBlock);
        for (std::uint32_t i = 0; i < kMaterialMaps; ++i)
            std::printf("map %d %u %u %s\n", Bind_Material, mapTexture(i), mapSampler(i), std::string(kMaterialMapNames[i]).c_str());
        std::uint32_t n = 0;
        for (const std::string_view p : kPassMapNames)
        {
            std::printf("map %d %u %u %s\n", Bind_Pass, 2 * n, 2 * n + 1, std::string(p).c_str());
            ++n;
        }
        std::printf("input %u\n", kGroupInput);
    }
}

int main(int argc, char** argv)
{
    if (argc > 1 && std::string(argv[1]) == "layout")
    {
        layout();
        return 0;
    }
    members();
    table();
    answers();
    std::printf("%d checks, %d failed\n", omwcheck::passes(), omwcheck::failures());
    return omwcheck::failures() ? 1 : 0;
}
