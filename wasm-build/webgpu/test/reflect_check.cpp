// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-247 (WG5): parse every `.reflect` sidecar the WGSL bake wrote with WG6's own parser
// (scene_logic.cpp parseReflection) and check each module against WebGPU's default limits. Run
// by server/test/webgpu-wgsl.test.ts over a fresh bake: reflect_check <file.reflect>...
// (Not a *_test.cpp: webgpu-logic.test.ts runs those without arguments.)

#include "../scene_logic.cpp"

#include <cstdio>
#include <fstream>
#include <set>
#include <sstream>

using namespace OmwWgpu;

int main(int argc, char** argv)
{
    int bad = 0;
    for (int i = 1; i < argc; ++i)
    {
        std::ifstream f(argv[i]);
        std::stringstream ss;
        ss << f.rdbuf();
        Reflection r;
        std::string err;
        auto fail = [&](const std::string& why) {
            std::printf("%s: %s\n", argv[i], why.c_str());
            ++bad;
        };
        if (!parseReflection(ss.str(), r, err))
        {
            fail(err);
            continue;
        }
        // WebGPU default limits (maxSampledTexturesPerShaderStage 16, maxSamplersPerShaderStage 16,
        // maxUniformBuffersPerShaderStage 12, maxUniformBufferBindingSize 65536,
        // maxVertexAttributes 16, maxBindGroups 4).
        if (r.textures.size() > 16)
            fail("more than 16 textures");
        if (r.samplers.size() > 16)
            fail("more than 16 samplers");
        if (r.blocks.size() > 12)
            fail("more than 12 uniform blocks");
        std::set<std::pair<std::uint32_t, std::uint32_t>> bindings;
        auto bind = [&](std::uint32_t g, std::uint32_t b) {
            if (g >= 4)
                fail("group " + std::to_string(g) + " >= maxBindGroups");
            if (!bindings.insert({ g, b }).second)
                fail("binding " + std::to_string(g) + ":" + std::to_string(b) + " used twice");
        };
        for (const ReflectedBlock& b : r.blocks)
        {
            bind(b.group, b.binding);
            if (b.size > 65536 || b.size % 16)
                fail("block size " + std::to_string(b.size));
        }
        for (const ReflectedTexture& t : r.textures)
            bind(t.group, t.binding);
        for (const ReflectedSampler& s : r.samplers)
        {
            bind(s.group, s.binding);
            // a sampler pairs with the texture of the same name and unit
            bool paired = false;
            for (const ReflectedTexture& t : r.textures)
                if (t.name == s.name && t.unit == s.unit)
                {
                    paired = true;
                    if (s.comparison != (t.sample == TextureSample::Depth))
                        fail("comparison sampler without a depth texture: " + s.name);
                    if (s.nonFiltering != (t.sample == TextureSample::UnfilterableFloat))
                        fail("non-filtering sampler mismatch: " + s.name);
                }
            if (!paired)
                fail("sampler without its texture: " + s.name);
        }
        std::set<std::uint32_t> locations;
        for (const ReflectedVertexInput& in : r.inputs)
        {
            if (in.location >= 16)
                fail("input location >= 16: " + in.name);
            if (!locations.insert(in.location).second)
                fail("input location used twice: " + in.name);
        }
    }
    std::printf("%d sidecars, %d problems\n", argc - 1, bad);
    return bad ? 1 : 0;
}
