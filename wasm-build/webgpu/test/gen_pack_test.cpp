// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// What the new path's device side decides without a card (gen/gen_pack.hpp): the file of shader copies, the bind group
// layouts, a surface's state in one number, the vertex buffers. With `pack <file> <stamp>` it reads a real file and holds
// every module in it against the layouts (server/test/webgpu-genmaterial.test.ts).
#include "../gen/gen_pack.hpp"
#include "../scene_logic.cpp"
#include "check.hpp"

#include <fstream>
#include <map>
#include <sstream>

using namespace omw::gen;
using namespace OmwWgpu;

namespace
{
    const std::string V = "00000000000000a1", F = "00000000000000f1", F2 = "00000000000000f2";
    std::string module(const std::string& id, const std::string& wgsl, const std::string& reflect)
    {
        return "m " + id + " " + std::to_string(wgsl.size()) + " " + std::to_string(reflect.size()) + "\n" + wgsl + reflect + "\n";
    }
    std::string good()
    {
        return "omw-gen-wgsl 1 abc 2 3\np " + V + " " + F2 + "\np " + V + " " + F + "\n" + module(V + " vert", "one\nm x\n", "r1")
            + module(F + " frag", "", "") + module(F2 + " frag", "two", "r\n3");
    }

    void pack()
    {
        ShaderPack p;
        std::string error;
        CHECK(p.read(good(), "abc", error));
        CHECK(p.hasProgram(0xa1, 0xf1) && p.hasProgram(0xa1, 0xf2) && !p.hasProgram(0xf1, 0xa1) && p.programs().size() == 2);
        CHECK(p.module(0xa1, false) && p.module(0xa1, false)->wgsl == "one\nm x\n" && p.module(0xa1, false)->reflect == "r1");
        CHECK(p.module(0xf2, true) && p.module(0xf2, true)->reflect == "r\n3" && !p.module(0xa1, true) && !p.module(0xf2, false));
        CHECK(!p.read(good(), "abd", error) && error == "made from another shader bake" && !p.hasProgram(0xa1, 0xf1));
        // Cut anywhere, or longer than it says: refused whole.
        const std::string g = good();
        for (std::size_t n = 0; n < g.size(); ++n)
            CHECK(!p.read(g.substr(0, n), "abc", error) && !p.module(0xa1, false));
        CHECK(!p.read(g + "x", "abc", error));
        CHECK(!p.read("<!doctype html>\n<title>404</title>", "abc", error));
        CHECK(!p.read("omw-gen-wgsl 1 abc 1 1\np " + V + " " + F + "\n" + module(V + " vert", "a", "b"), "abc", error)
            && error == "a program without its module");
        CHECK(!p.read("omw-gen-wgsl 1 abc 0 1\nm " + V + " vert 18446744073709551615 9\nab\n", "abc", error));
        CHECK(hashOfName("fedcba9876543210") == 0xfedcba9876543210ull && !hashOfName("fedcba987654321") && !hashOfName("fedcba987654321g"));
        // The views point into the object's own text, wherever that lies.
        CHECK(p.read("omw-gen-wgsl 1 s 0 1\n" + module(V + " vert", "a", "b"), "s", error) && p.module(0xa1, false)->wgsl == "a");
    }

    void layouts()
    {
        std::map<int, int> count;
        for (std::uint32_t g = 0; g < 3; ++g)
        {
            std::uint32_t last = 0;
            for (const LayoutEntry& e : layoutEntries(g))
            {
                CHECK(e.group == g && e.binding == last++); // no gaps, in order
                ++count[int(e.slot)];
                CHECK((e.slot <= Slot::Storage) == (e.minSize != 0));
            }
        }
        // WebGPU's defaults, a stage: 12 uniform buffers, 8 storage buffers, 16 textures, 16 samplers.
        CHECK(count[int(Slot::Uniform)] == 3 && count[int(Slot::Storage)] == 3);
        CHECK(count[int(Slot::Texture)] + count[int(Slot::DepthTexture)] == 9 && count[int(Slot::Sampler)] + count[int(Slot::CompareSampler)] == 9);
        CHECK(layoutEntries(3).empty());

        Reflection r;
        r.stage = "fragment";
        r.blocks = { { 0, 0, 512 }, { 0, 1, 96 }, { 1, 0, sizeof(GpuMaterial) } };
        r.textures = { { "normalMap", 1, 3, 0, TextureDim::D2, TextureSample::Float },
            { "shadowTexture0", 2, 0, 0, TextureDim::D2, TextureSample::Depth } };
        r.samplers = { { "normalMap", 1, 4, 0, false, false }, { "shadowTexture0", 2, 1, 0, true, false } };
        CHECK(misfit(r).empty());
        CHECK(mapsRead(r) == 1u << Map_Normal);
        Reflection bad = r;
        bad.blocks[2].size = 256;
        CHECK(!misfit(bad).empty());
        bad = r;
        bad.textures[0].dim = TextureDim::Cube;
        CHECK(misfit(bad) == "normalMap");
        bad = r;
        bad.textures[1].sample = TextureSample::Float; // a depth map read as a colour
        CHECK(misfit(bad) == "shadowTexture0");
        bad = r;
        bad.samplers[0].nonFiltering = true;
        CHECK(misfit(bad) == "normalMap");
        bad = r;
        bad.textures[0].binding = 40;
        CHECK(misfit(bad) == "normalMap");
        bad = r;
        bad.stage = "vertex"; // the maps are the fragment stage's
        CHECK(!misfit(bad).empty());
    }

    bool samePipeline(const PipelineState& a, const PipelineState& b)
    {
        return a.blend == b.blend && a.writeMask == b.writeMask && a.depthWrite == b.depthWrite && a.depthCompare == b.depthCompare
            && a.depthBias == b.depthBias && a.depthBiasSlopeScale == b.depthBiasSlopeScale && a.cull == b.cull && a.frontFace == b.frontFace
            && a.alphaToCoverage == b.alphaToCoverage && a.drawsNothing == b.drawsNothing;
    }

    // Whatever GL state goes in: the pipeline made from the number is the one the old path makes from the state itself.
    void state()
    {
        std::map<std::uint64_t, GlDrawState> seen;
        std::size_t tried = 0;
        for (bool cull : { false, true })
            for (std::uint32_t face : { Gl::BACK, Gl::FRONT })
                for (std::uint32_t front : { Gl::CCW, Gl::CW })
                    for (std::uint32_t func = 0x200; func < 0x208; ++func)
                        for (bool coverage : { false, true })
                            for (int mask : { 15, 7, 0, 9 })
                                for (auto [factor, units] : { std::pair{ 0.f, 0.f }, { -1.f, -1.f }, { 0.3f, 2046.4f }, { -0.65f, -2046.f }, { 2.f, 0.4f } })
                                    for (bool offset : { false, true })
                                    {
                                        GlDrawState gl;
                                        gl.depthTest = true;
                                        gl.cull = cull;
                                        gl.cullFace = face;
                                        gl.frontFace = front;
                                        gl.depthFunc = func;
                                        gl.alphaToCoverage = coverage;
                                        for (int i = 0; i < 4; ++i)
                                            gl.colorMask[i] = mask >> i & 1;
                                        gl.polygonOffset = offset;
                                        gl.offsetFactor = factor;
                                        gl.offsetUnits = units;
                                        const auto s = packState(gl);
                                        ++tried;
                                        if (!s || !*s)
                                        {
                                            CHECK(s && *s);
                                            continue;
                                        }
                                        bool all = true;
                                        for (Topology t : { Topology::TriangleList, Topology::TriangleStrip })
                                            for (bool reversed : { false, true })
                                                for (bool flip : { false, true })
                                                {
                                                    PassConvention c;
                                                    c.reversedZ = reversed;
                                                    c.flipY = flip;
                                                    const PipelineState want = derivePipelineState(gl, t, true, c);
                                                    all = all && samePipeline(want, derivePipelineState(unpackState(*s), t, true, c));
                                                    const auto [it, fresh] = seen.try_emplace(*s, gl);
                                                    all = all && samePipeline(want, derivePipelineState(it->second, t, true, c));
                                                }
                                        CHECK(all);
                                        CHECK(packState(unpackState(*s)) == s);
                                    }
        CHECK(tried == 5120);
        GlDrawState solid;
        solid.depthTest = true;
        CHECK(packState(solid).has_value());
        const auto refused = [&](auto&& change) {
            GlDrawState gl = solid;
            change(gl);
            return !packState(gl);
        };
        CHECK(refused([](GlDrawState& g) { g.blend = true; }));
        CHECK(refused([](GlDrawState& g) { g.depthTest = false; }));
        CHECK(refused([](GlDrawState& g) { g.depthWrite = false; }));
        CHECK(refused([](GlDrawState& g) { g.depthNear = 0.5f; }));
        CHECK(refused([](GlDrawState& g) { g.depthFar = 0.f; }));
        CHECK(refused([](GlDrawState& g) { g.cull = true, g.cullFace = Gl::FRONT_AND_BACK; }));
        CHECK(refused([](GlDrawState& g) { g.depthFunc = 1; }));
        CHECK(refused([](GlDrawState& g) { g.polygonOffset = true, g.offsetUnits = 5000.f; }));
        CHECK(refused([](GlDrawState& g) { g.polygonOffset = true, g.offsetFactor = std::nanf(""); }));
    }

    void samplers()
    {
        for (std::uint32_t minFilter : { 0x2600u, 0x2601u, 0x2700u, 0x2701u, 0x2702u, 0x2703u })
            for (std::uint32_t magFilter : { 0x2600u, 0x2601u })
                for (std::uint32_t wrapS : { 0x2901u, 0x812Fu, 0x8370u })
                    for (std::uint32_t wrapT : { 0x2901u, 0x812Fu, 0x812Du })
                        for (float aniso : { 1.f, 4.f, 16.f })
                        {
                            const SamplerDesc d = samplerFor(minFilter, magFilter, wrapS, wrapT, wrapS, aniso);
                            const SamplerDesc back = samplerOfKey(d.key());
                            CHECK(back.key() == d.key() && back.u == d.u && back.v == d.v && back.w == d.w && back.mag == d.mag
                                && back.min == d.min && back.mip == d.mip && back.mipmapped == d.mipmapped
                                && back.maxAnisotropy == d.maxAnisotropy);
                        }
    }

    void attributes()
    {
        const std::vector<ReflectedVertexInput> in = { { 7, VertexSlot::Attrib, 7, "gen_g" }, { 3, VertexSlot::Color, 0, "osg_Color" },
            { 0, VertexSlot::Position, 0, "osg_Vertex" }, { 9, VertexSlot::TexCoord, 1, "osg_MultiTexCoord1" },
            { 2, VertexSlot::Normal, 0, "osg_Normal" } };
        const VertexSlots vs = { { VertexSlot::Position, 0 }, { VertexSlot::TexCoord, 0 }, { VertexSlot::TexCoord, 1 } };
        std::vector<VertexAttributeDesc> v(3);
        for (int i = 0; i < 3; ++i)
            v[i] = { 0, i ? VertexFormat::Float32x2 : VertexFormat::Float32x3, PerVertexBuffer, i ? 4u + 8 * i : 0u, 28 };
        const VertexSlots ms = { { VertexSlot::Color, 0 } };
        const std::vector<VertexAttributeDesc> m = { { 0, VertexFormat::Unorm8x4, PerDrawBuffer, 0, 4 } };
        const auto out = attributesFor(in, vs, v, ms, m);
        CHECK(out.size() == 5);
        CHECK(out[0].location == 0 && out[0].buffer == PerVertexBuffer && out[0].format == VertexFormat::Float32x3 && out[0].stride == 28);
        CHECK(out[1].location == 2 && out[1].buffer == ConstantBuffer && out[1].format == VertexFormat::Float32x4); // no normals: (0, 0, 0, 1)
        CHECK(out[2].location == 3 && out[2].buffer == PerDrawBuffer && out[2].format == VertexFormat::Unorm8x4);
        CHECK(out[3].location == 7 && out[3].buffer == kGroupBuffer && out[3].format == VertexFormat::Uint32 && out[3].stride == 4);
        CHECK(out[4].location == 9 && out[4].offset == 20);
        CHECK(kGroupBuffer < VertexBufferCount);
    }

    int real(const char* file, const char* stamp)
    {
        std::ifstream f(file, std::ios::binary);
        std::ostringstream s;
        s << f.rdbuf();
        ShaderPack p;
        std::string error;
        if (!p.read(s.str(), stamp, error))
        {
            std::printf("%s\n", error.c_str());
            return 1;
        }
        std::map<std::pair<std::uint64_t, bool>, Reflection> modules;
        int bad = 0;
        std::map<std::uint32_t, int> maps;
        for (const auto& [v, frag] : p.programs())
        {
            for (bool fragment : { false, true })
            {
                const std::uint64_t h = fragment ? frag : v;
                const auto [it, fresh] = modules.try_emplace({ h, fragment });
                if (!fresh)
                    continue;
                const ShaderPack::Module* m = p.module(h, fragment);
                const std::string why = !parseReflection(m->reflect, it->second, error) ? error : misfit(it->second);
                if (why.empty() && it->second.stage == (fragment ? "fragment" : "vertex"))
                    continue;
                ++bad;
                std::printf("%016llx: %s\n", static_cast<unsigned long long>(h), why.c_str());
            }
            ++maps[mapsRead(modules[{ frag, true }])];
        }
        std::printf("%zu programs, %zu modules, %zu sets of maps, %d do not fit\n", p.programs().size(), modules.size(), maps.size(), bad);
        return bad ? 1 : 0;
    }
}

int main(int argc, char** argv)
{
    if (argc > 1 && std::string(argv[1]) == "layouts") // for gen/gen-pipecheck.mjs
    {
        constexpr const char* kinds[] = { "uniform", "storage", "texture", "depth", "sampler", "compare" };
        for (std::uint32_t g = 0; g < 3; ++g)
            for (const omw::gen::LayoutEntry& e : omw::gen::layoutEntries(g))
                std::printf("%u %u %u %s %u\n", e.group, e.binding, e.stages, kinds[int(e.slot)], e.minSize);
        return 0;
    }
    if (argc == 4 && std::string(argv[1]) == "pack")
        return real(argv[2], argv[3]);
    pack();
    layouts();
    state();
    samplers();
    attributes();
    std::printf("%d checks, %d failed\n", omwcheck::passes(), omwcheck::failures());
    return omwcheck::failures() ? 1 : 0;
}
