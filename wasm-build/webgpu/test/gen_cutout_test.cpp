// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Cut-outs on the new path (OT3-2589, OT3-2592), as far as it can be decided without OSG and without a card: the switch, the state,
// and that they share the solid surfaces' block, maps and layouts. With `pack <file> <stamp>` it holds a real file against those.
#include "../gen/gen_pack.hpp"
#include "../gen/world_claim.hpp"
#include "../scene_logic.cpp"
#include "check.hpp"

#include <fstream>
#include <set>
#include <sstream>

using namespace omw::gen;
using namespace OmwWgpu;

namespace
{
    GlDrawState solid()
    {
        GlDrawState s;
        s.depthTest = s.depthWrite = s.cull = true;
        return s;
    }

    void theSwitch()
    {
        CHECK(!cutoutsTaken() && !qualifies(Trait_AlphaTest) && qualifies(0));
        takeCutouts(true);
        for (std::uint32_t bit = 0; bit < 32; ++bit) // the alpha test and nothing else
            CHECK(qualifies(1u << bit) == (((kAllowedStep1 | Trait_AlphaTest) >> bit & 1) != 0));
        CHECK(qualifies(Trait_AlphaTest | Trait_TwoSided) && !qualifies(Trait_AlphaTest | Trait_Blend) && !qualifies(Trait_AlphaTest | Trait_Controller));
        takeCutouts(false);
        CHECK(!qualifies(Trait_AlphaTest));
    }

    void state()
    {
        // No solid state, however odd, has a bit of the cut-outs or of the ground.
        constexpr std::uint64_t others = kStateTest | kStateCutOut | kStateGround | kStateBlendFirst | kStateBlendAdd;
        for (const float factor : { 0.f, 1.f, -1.f, 3.4e38f, -3.4e38f })
            for (const float units : { 0.f, 2046.f, -2046.f })
                for (unsigned bits = 0; bits < 64; ++bits)
                {
                    GlDrawState s = solid();
                    s.cull = bits & 1;
                    s.cullFace = bits & 2 ? Gl::FRONT : Gl::BACK;
                    s.frontFace = bits & 4 ? Gl::CW : Gl::CCW;
                    s.alphaToCoverage = bits & 8;
                    s.colorMask[3] = bits & 16;
                    s.depthFunc = bits & 32 ? Gl::EQUAL : Gl::LEQUAL;
                    s.polygonOffset = true;
                    s.offsetFactor = factor;
                    s.offsetUnits = units;
                    const auto p = packState(s);
                    CHECK(p && !(*p & others) && surfaceOf(*p) == Surface::Solid && testOf(*p) == kTestAlways);
                    if (!p)
                        continue;
                    const auto c = cutOutState(*p, 0x0204);
                    CHECK(c && surfaceOf(*c) == Surface::CutOut && testOf(*c) == 0x0204);
                    // its pipeline is the one that today's path derives from the same GL state
                    PipelineKey a, b;
                    a.state = derivePipelineState(s, Topology::TriangleList, true, PassConvention());
                    b.state = derivePipelineState(unpackState(c.value_or(0)), Topology::TriangleList, true, PassConvention());
                    CHECK(a == b);
                }
        const std::uint64_t p = *packState(solid());
        std::set<std::uint64_t> seen{ p };
        for (std::uint32_t test = kTestNever; test < kTestAlways; ++test)
        {
            const auto c = cutOutState(p, test);
            CHECK(c && testOf(*c) == test && seen.insert(*c).second);
        }
        CHECK(!cutOutState(p, kTestAlways) && !cutOutState(p, 0) && !cutOutState(p, 0x0208)); // always passes: that is a solid one
    }

    void material()
    {
        CHECK(blockSize(Surface::CutOut) == blockSize(Surface::Solid) && mapCount(Surface::CutOut) == mapCount(Surface::Solid));
        for (std::uint32_t m = 0; m < mapCount(Surface::CutOut); ++m)
            CHECK(mapName(Surface::CutOut, m) == mapName(Surface::Solid, m));
        for (std::uint32_t g = 0; g < 3; ++g)
        {
            const auto a = layoutEntries(g, Surface::CutOut), b = layoutEntries(g, Surface::Solid);
            CHECK(a.size() == b.size());
            for (std::size_t i = 0; i < a.size() && i < b.size(); ++i)
                CHECK(a[i].binding == b[i].binding && a[i].slot == b[i].slot && a[i].stages == b[i].stages && a[i].minSize == b[i].minSize);
        }
        // The same surface with and without a test, with another comparison, with another value: four materials.
        MaterialTable table;
        MaterialDesc d;
        d.state = *packState(solid());
        const MaterialHandle plain = table.acquire(d);
        d.state = *cutOutState(d.state, 0x0204);
        const MaterialHandle greater = table.acquire(d);
        MaterialDesc e = d;
        e.state = *cutOutState(*packState(solid()), 0x0206);
        const MaterialHandle atLeast = table.acquire(e);
        d.block.alphaRef = 0.5f;
        const MaterialHandle half = table.acquire(d);
        CHECK(std::set<std::uint32_t>({ plain.slot, greater.slot, atLeast.slot, half.slot }).size() == 4 && half == table.acquire(d));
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
        for (const auto& [v, f] : p.programs())
            for (const auto& [hash, fragment] : { std::pair{ v, false }, std::pair{ f, true } })
            {
                Reflection r;
                const ShaderPack::Module* m = p.module(hash, fragment);
                const std::string why = !m || !parseReflection(m->reflect, r, error) ? "not read: " + error : misfit(r, Surface::CutOut);
                if (!why.empty() && ++bad < 10)
                    std::printf("%016llx: %s\n", static_cast<unsigned long long>(hash), why.c_str());
            }
        std::printf("%zu programs, %d do not fit\n", p.programs().size(), bad);
        return bad ? 1 : 0;
    }
}

int main(int argc, char** argv)
{
    if (argc > 3 && std::string(argv[1]) == "pack")
        return pack(argv[2], argv[3]);
    theSwitch();
    state();
    material();
    return CHECK_DONE();
}
