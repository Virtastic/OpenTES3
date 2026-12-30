// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The ground on the new path (OT3-2602), as far as it can be decided without OSG and without a card: its block, its maps, its state,
// and which passes make one piece. With the argument `layout` it prints where the C++ side puts every member and map, for
// server/test/webgpu-genground.test.ts to compare with the shaders; with `pack <file> <stamp>` it holds a real file against the
// ground's layouts.
#include "../gen/gen_pack.hpp"
#include "../scene_logic.cpp"
#include "check.hpp"

#include <fstream>
#include <map>
#include <set>
#include <sstream>

using namespace omw::gen;
using namespace OmwWgpu;

namespace
{
    // As terrain/material.cpp sets them; `equal` with reversed depth is GL_EQUAL too, the first pass GL_GEQUAL.
    GlDrawState pass(bool blend, bool later, bool reversed = false)
    {
        GlDrawState s;
        s.depthTest = s.depthWrite = s.cull = true;
        s.blend = blend;
        s.depthFunc = later ? Gl::EQUAL : reversed ? Gl::GEQUAL : Gl::LEQUAL;
        if (blend)
        {
            s.srcRGB = s.srcAlpha = Gl::SRC_ALPHA;
            s.dstRGB = s.dstAlpha = later ? Gl::ONE : Gl::ZERO;
        }
        return s;
    }

    void block()
    {
        std::set<std::string_view> names;
        std::uint32_t end = 0;
        for (const GroundMember& m : kGroundMembers)
        {
            CHECK(names.insert(m.name).second && m.offset == end && m.offset % 16 == 0);
            end = m.offset + m.count * 4;
        }
        CHECK(end == sizeof(GpuGroundMore) && blockSize(Surface::Ground) == 304 && blockSize(Surface::Solid) == 160);
        for (const GroundBase& b : kGroundBase) // each has a place in the first half
            CHECK(std::any_of(std::begin(kMaterialMembers), std::end(kMaterialMembers), [&](const MaterialMember& m) { return m.name == b.name; }));
        CHECK(groundBase("selfGrain") && !groundBase("selfGrain")->needed && !groundBase("alphaRef") && groundBase("colorMode")->needed);
        CHECK(groundBase("whiteWater") && !groundBase("whiteWater")->needed && MaterialDesc{}.block.whiteWater == 0); // OT3-1264: a constant 0 here

        MaterialDesc d;
        float values[16];
        for (int i = 0; i < 16; ++i)
            values[i] = float(i + 1);
        CHECK(setGroundMember(d.ground, "osg_TextureMatrix1", values, 16) && setGroundMember(d.ground, "layerGrain", values, 4));
        CHECK(!setGroundMember(d.ground, "layerGrain", values, 3) && !setGroundMember(d.ground, "blendMap", values, 1));
        float seen[76] = {};
        std::memcpy(seen, &d, sizeof seen); // what goes to the card: one piece from the start of the material
        CHECK(seen[40] == 0 && seen[56] == 1 && seen[71] == 16 && seen[72] == 1 && seen[75] == 4);
        CHECK(kMaterialStride % 256 == 0 && kMaterialStride >= blockSize(Surface::Ground)); // any card's minUniformBufferOffsetAlignment

        // two materials that differ only in what the ground adds are two
        MaterialTable table;
        MaterialDesc e = d;
        e.ground.layerGrain[2] = 9;
        CHECK(!(table.acquire(d) == table.acquire(e)) && table.acquire(d) == table.acquire(d));
        e = d;
        e.maps[8].texture = 7;
        CHECK(!(table.acquire(d) == table.acquire(e)));
    }

    void state()
    {
        const auto first = packGroundState(pass(true, false)), add = packGroundState(pass(true, true)), one = packGroundState(pass(false, false));
        CHECK(first && add && one);
        if (!first || !add || !one)
            return;
        CHECK(surfaceOf(*first) == Surface::Ground && surfaceOf(*one) == Surface::Ground);
        CHECK(!testsEqualDepth(*first) && testsEqualDepth(*add) && (*add & kStateBlendAdd) && !(*add & kStateBlendFirst));
        // a solid surface is what it was: no bit of the ground, and no blending
        const auto solid = packState(pass(false, false));
        CHECK(solid && surfaceOf(*solid) == Surface::Solid && *one == (*solid | kStateGround) && !packState(pass(true, false)));
        // the largest offset touches none of the ground's bits
        GlDrawState off = pass(false, false);
        off.polygonOffset = true;
        off.offsetFactor = -3.4e38f;
        off.offsetUnits = 2046;
        CHECK(packState(off) && !(*packState(off) & (kStateBlendFirst | kStateBlendAdd | kStateGround)));
        // the pipeline is the one that today's path derives from the same GL state
        for (bool reversed : { false, true })
            for (bool blend : { false, true })
                for (bool later : { false, true })
                {
                    const GlDrawState gl = pass(blend, later, reversed);
                    const auto s = packGroundState(gl);
                    PipelineKey a, b;
                    PassConvention conv;
                    conv.reversedZ = reversed;
                    a.state = derivePipelineState(gl, Topology::TriangleList, true, conv);
                    CHECK(s.has_value());
                    b.state = derivePipelineState(unpackState(s.value_or(0)), Topology::TriangleList, true, conv);
                    CHECK(a == b);
                }
        // any other blending is not the ground's
        for (int i = 0; i < 6; ++i)
        {
            GlDrawState s = pass(true, true);
            if (i == 0)
                s.dstRGB = s.dstAlpha = Gl::ONE_MINUS_SRC_ALPHA;
            if (i == 1)
                s.dstAlpha = Gl::ZERO;
            if (i == 2)
                s.srcRGB = Gl::ONE;
            if (i == 3)
                s.eqRGB = Gl::MAX;
            if (i == 4)
                s.depthWrite = false;
            if (i == 5)
                s.depthTest = false;
            CHECK(!packGroundState(s));
        }
    }

    void passes()
    {
        const std::uint64_t first = *packGroundState(pass(true, false)), add = *packGroundState(pass(true, true)),
                            one = *packGroundState(pass(false, false)), oneEqual = *packGroundState(pass(false, true));
        const auto good = [](std::vector<std::uint64_t> s) { return goodPasses(s, testsEqualDepth); };
        CHECK(good({ first }) && good({ one }) && good({ first, add }) && good({ first, add, add }));
        CHECK(!good({}) && !good({ add }) && !good({ add, first }) && !good({ first, first }) && !good({ first, one }) && !good({ oneEqual }));
        GlDrawState nearer = pass(true, true);
        nearer.depthFunc = Gl::LEQUAL; // it would add to whatever stands behind
        CHECK(!good({ first, *packGroundState(nearer) }));
        CHECK(!good({ *packState(pass(false, false)) })); // a statics' material
    }

    void layouts()
    {
        std::map<int, int> count;
        for (std::uint32_t g = 0; g < 3; ++g)
        {
            std::uint32_t last = 0;
            for (const LayoutEntry& e : layoutEntries(g, Surface::Ground))
            {
                CHECK(e.group == g && e.binding == last++);
                ++count[int(e.slot)];
            }
        }
        CHECK(count[int(Slot::Texture)] + count[int(Slot::DepthTexture)] == 12 && count[int(Slot::Sampler)] + count[int(Slot::CompareSampler)] == 12);
        CHECK(layoutEntries(Bind_Material).size() == 13 && layoutEntries(Bind_Material, Surface::Ground).size() == 19);

        Reflection r;
        r.stage = "fragment";
        r.blocks = { { 1, 0, 304 } };
        r.textures = { { "blendMap3", 1, 17, 0, TextureDim::D2, TextureSample::Float } };
        CHECK(misfit(r, Surface::Ground).empty() && !misfit(r).empty());
        CHECK(mapsRead(r, Surface::Ground) == 1u << 8 && mapsRead(r) == 0);
    }

    void layout()
    {
        for (const MaterialMember& m : kMaterialMembers)
            std::printf("member %u %.*s\n", m.offset, int(m.name.size()), m.name.data());
        for (const GroundMember& m : kGroundMembers)
            std::printf("member %u %.*s\n", unsigned(sizeof(GpuMaterial)) + m.offset, int(m.name.size()), m.name.data());
        std::printf("size %u\n", blockSize(Surface::Ground));
        for (const GroundBase& b : kGroundBase)
            std::printf("base %s\n%s%s\n", std::string(b.name).c_str(), b.needed ? "needed " : "may-lack ", std::string(b.name).c_str());
        for (const GroundMember& m : kGroundMembers)
            std::printf("%s%s\n", m.needed ? "needed " : "may-lack ", std::string(m.name).c_str());
        for (std::uint32_t i = 0; i < kGroundMaps; ++i)
            std::printf("map %d %u %u %s\n", int(Bind_Material), mapTexture(i), mapSampler(i), std::string(mapName(Surface::Ground, i)).c_str());
    }

    int pack(const char* file, const char* stamp)
    {
        std::ifstream in(file, std::ios::binary);
        std::stringstream text;
        text << in.rdbuf();
        ShaderPack p;
        std::string error;
        if (!p.read(text.str(), stamp, error))
        {
            std::printf("%s\n", error.c_str());
            return 1;
        }
        int bad = 0;
        std::set<std::pair<std::uint64_t, bool>> seen;
        for (const auto& [v, f] : p.programs())
            for (const auto& [hash, fragment] : { std::pair{ v, false }, std::pair{ f, true } })
            {
                if (!seen.insert({ hash, fragment }).second)
                    continue;
                Reflection r;
                const ShaderPack::Module* m = p.module(hash, fragment);
                const std::string why = !m || !parseReflection(m->reflect, r, error) ? "not read: " + error : misfit(r, Surface::Ground);
                if (!why.empty() && ++bad < 10)
                    std::printf("%016llx: %s\n", static_cast<unsigned long long>(hash), why.c_str());
            }
        std::printf("%zu programs, %zu modules, %d do not fit\n", p.programs().size(), seen.size(), bad);
        return bad ? 1 : 0;
    }
}

int main(int argc, char** argv)
{
    if (argc > 1 && std::string(argv[1]) == "layout")
        return layout(), 0;
    if (argc > 3 && std::string(argv[1]) == "pack")
        return pack(argv[2], argv[3]);
    block();
    state();
    passes();
    layouts();
    return CHECK_DONE();
}
