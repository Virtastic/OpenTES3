// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Host test of gen/gen_gpu.cpp against a played webgpu.h: what is asked of the card, when, and that every handle is given
// back as often as it was taken. It says nothing about whether a card accepts it. Not named *_test.cpp because it needs
// webgpu.h: server/test/webgpu-genmaterial.test.ts compiles it when OMW_WEBGPU_INCLUDE names the folder.
//   g++ -std=c++17 -fsanitize=address,undefined -I <folder with webgpu/webgpu.h> test/gen_gpu_mock.cpp
#include "../scene_logic.cpp"

#include "../gen/gen_gpu.cpp"
#include "check.hpp"

#include <map>

namespace
{
    // ---- the card --------------------------------------------------------------------------------------------------------
    std::map<const void*, int> gRefs; // of every handle made here
    std::map<std::string, int> gMade;
    std::uintptr_t gNext = 0x1000;
    int gScopes = 0, gScopesMade = 0;
    template <class T>
    T make(const char* kind)
    {
        const T h = reinterpret_cast<T>(gNext += 16);
        gRefs[h] = 1;
        ++gMade[kind];
        return h;
    }
    void ref(const void* h)
    {
        CHECK(gRefs.at(h) > 0); // 0: it was given back, and there is no such handle any more
        ++gRefs[h];
    }
    void unref(const void* h)
    {
        CHECK(gRefs.count(h) && gRefs[h] > 0);
        --gRefs[h];
    }
    int alive()
    {
        int n = 0;
        for (const auto& [h, c] : gRefs)
            n += c;
        return n;
    }

    struct Async
    {
        WGPUCreateRenderPipelineAsyncCallbackInfo cb;
        std::vector<std::uint32_t> locations; // of the attributes, by buffer * 100 + location
        WGPUPrimitiveTopology topology;
        WGPUIndexFormat strip;
        WGPUCullMode cull;
        std::uint32_t samples;
        bool a2c;
        std::vector<WGPUColorWriteMask> masks;
        std::vector<WGPUBlendFactor> into; // of each target that blends: what the picture under it is multiplied with
        WGPUPipelineLayout layout;
    };
    std::vector<Async> gAsync;
    void land(bool good = true)
    {
        const Async a = gAsync.front();
        gAsync.erase(gAsync.begin());
        WGPUStringView none = {};
        none.data = "no";
        none.length = 2;
        a.cb.callback(good ? WGPUCreatePipelineAsyncStatus_Success : WGPUCreatePipelineAsyncStatus_ValidationError,
            good ? make<WGPURenderPipeline>("pipeline") : nullptr, none, a.cb.userdata1, a.cb.userdata2);
    }
    std::vector<WGPUBindGroupEntry> gEntries; // of the newest bind group
    std::vector<std::string> gTexts; // of every shader module
    std::vector<std::size_t> gLayouts; // entries of every bind group layout
    std::vector<const void*> gGroups; // of the newest pipeline layout
    std::map<const void*, std::vector<unsigned char>> gWritten; // buffer -> what lies in it
}

extern "C"
{
    void wgpuDevicePushErrorScope(WGPUDevice, WGPUErrorFilter) { ++gScopes, ++gScopesMade; }
    WGPUFuture wgpuDevicePopErrorScope(WGPUDevice, WGPUPopErrorScopeCallbackInfo cb)
    {
        --gScopes;
        cb.callback(WGPUPopErrorScopeStatus_Success, WGPUErrorType_NoError, WGPUStringView{}, cb.userdata1, cb.userdata2);
        return {};
    }
    WGPUShaderModule wgpuDeviceCreateShaderModule(WGPUDevice, const WGPUShaderModuleDescriptor* d)
    {
        const auto* w = reinterpret_cast<const WGPUShaderSourceWGSL*>(d->nextInChain);
        CHECK(w->chain.sType == WGPUSType_ShaderSourceWGSL && std::string(w->code.data, w->code.length).rfind("wgsl", 0) == 0);
        gTexts.emplace_back(w->code.data, w->code.length);
        return make<WGPUShaderModule>("module");
    }
    WGPUBindGroupLayout wgpuDeviceCreateBindGroupLayout(WGPUDevice, const WGPUBindGroupLayoutDescriptor* d)
    {
        for (std::size_t i = 0; i < d->entryCount; ++i)
        {
            const WGPUBindGroupLayoutEntry& e = d->entries[i];
            CHECK(e.binding == i && e.visibility != 0);
            CHECK((e.buffer.type != 0) + (e.sampler.type != 0) + (e.texture.sampleType != 0) == 1); // exactly one kind
        }
        gLayouts.push_back(d->entryCount);
        return make<WGPUBindGroupLayout>("layout");
    }
    WGPUPipelineLayout wgpuDeviceCreatePipelineLayout(WGPUDevice, const WGPUPipelineLayoutDescriptor* d)
    {
        gGroups.assign(d->bindGroupLayouts, d->bindGroupLayouts + d->bindGroupLayoutCount);
        return make<WGPUPipelineLayout>("pipeline layout");
    }
    WGPUTexture wgpuDeviceCreateTexture(WGPUDevice, const WGPUTextureDescriptor*) { return make<WGPUTexture>("texture"); }
    WGPUTextureView wgpuTextureCreateView(WGPUTexture, const WGPUTextureViewDescriptor*) { return make<WGPUTextureView>("view"); }
    WGPUBuffer wgpuDeviceCreateBuffer(WGPUDevice, const WGPUBufferDescriptor* d)
    {
        const WGPUBuffer b = make<WGPUBuffer>("buffer");
        gWritten[b].resize(d->size);
        return b;
    }
    void wgpuQueueWriteTexture(WGPUQueue, const WGPUTexelCopyTextureInfo*, const void*, size_t, const WGPUTexelCopyBufferLayout*, const WGPUExtent3D*) {}
    void wgpuQueueWriteBuffer(WGPUQueue, WGPUBuffer b, uint64_t at, const void* data, size_t size)
    {
        CHECK(at % 4 == 0 && size % 4 == 0 && at + size <= gWritten.at(b).size());
        std::memcpy(gWritten[b].data() + at, data, size);
    }
    WGPUBindGroup wgpuDeviceCreateBindGroup(WGPUDevice, const WGPUBindGroupDescriptor* d)
    {
        gEntries.assign(d->entries, d->entries + d->entryCount);
        for (std::size_t i = 0; i < gEntries.size(); ++i)
        {
            const WGPUBindGroupEntry& e = gEntries[i];
            CHECK(e.binding == i && (e.buffer != nullptr) + (e.sampler != nullptr) + (e.textureView != nullptr) == 1);
            CHECK(!e.buffer || e.size != 0);
        }
        return make<WGPUBindGroup>("bind group");
    }
    WGPUFuture wgpuDeviceCreateRenderPipelineAsync(WGPUDevice, const WGPURenderPipelineDescriptor* d, WGPUCreateRenderPipelineAsyncCallbackInfo cb)
    {
        Async a = {};
        a.cb = cb;
        for (std::size_t b = 0; b < d->vertex.bufferCount; ++b)
            for (std::size_t i = 0; i < d->vertex.buffers[b].attributeCount; ++i)
            {
                CHECK(d->vertex.buffers[b].arrayStride % 4 == 0);
                a.locations.push_back(std::uint32_t(b) * 100 + d->vertex.buffers[b].attributes[i].shaderLocation);
            }
        a.topology = d->primitive.topology;
        a.strip = d->primitive.stripIndexFormat;
        a.cull = d->primitive.cullMode;
        a.samples = d->multisample.count;
        a.a2c = d->multisample.alphaToCoverageEnabled;
        for (std::size_t i = 0; i < d->fragment->targetCount; ++i)
        {
            a.masks.push_back(d->fragment->targets[i].writeMask);
            if (const WGPUBlendState* b = d->fragment->targets[i].blend)
            {
                CHECK(b->color.operation == WGPUBlendOperation_Add && b->color.srcFactor == WGPUBlendFactor_SrcAlpha);
                CHECK(b->alpha.operation == b->color.operation && b->alpha.srcFactor == b->color.srcFactor && b->alpha.dstFactor == b->color.dstFactor);
                a.into.push_back(b->color.dstFactor);
            }
        }
        a.layout = d->layout;
        gAsync.push_back(a);
        return {};
    }
#define REFS(T)                                                                                                                             \
    void wgpu##T##AddRef(WGPU##T h) { ref(h); }                                                                                             \
    void wgpu##T##Release(WGPU##T h) { unref(h); }
    REFS(BindGroup)
    REFS(BindGroupLayout)
    REFS(Buffer)
    REFS(PipelineLayout)
    REFS(RenderPipeline)
    REFS(Sampler)
    REFS(ShaderModule)
    REFS(Texture)
    REFS(TextureView)
}
namespace
{
    bool gDevice = true;
}
namespace omw::wg
{
    WGPUDevice device() { return gDevice ? reinterpret_cast<WGPUDevice>(8) : nullptr; }
    WGPUQueue queue() { return reinterpret_cast<WGPUQueue>(16); }
}
namespace OmwWgpu
{
    WGPUVertexFormat wgpuFormat(VertexFormat f) { return static_cast<WGPUVertexFormat>(static_cast<int>(f) + 1); }
    WGPUTextureFormat wgpuFormat(TexFormat f) { return static_cast<WGPUTextureFormat>(static_cast<int>(f)); }
    WGPUIndexFormat wgpuFormat(IndexFormat f)
    {
        return f == IndexFormat::Uint16 ? WGPUIndexFormat_Uint16 : f == IndexFormat::Uint32 ? WGPUIndexFormat_Uint32 : WGPUIndexFormat_Undefined;
    }
    WGPUCompareFunction wgpuCompare(CompareFunc) { return WGPUCompareFunction_Less; }
    WGPUPrimitiveTopology wgpuTopology(Topology t) { return t == Topology::TriangleStrip ? WGPUPrimitiveTopology_TriangleStrip : WGPUPrimitiveTopology_TriangleList; }
}

namespace
{
    using namespace omw::gen;
    using namespace OmwWgpu;
    using Has = GenAccess::Has;

    struct Door final : GenAccess
    {
        std::map<const void*, WGPUTextureView> textures;
        std::map<const void*, Has> odd;
        std::vector<VertexAttributeDesc> vertex, none;
        std::vector<std::pair<VertexSlot, std::uint32_t>> slots, noSlots;
        MeshPlace place;
        Has meshThere = Has::No;
        PassShape pass;
        WGPUSampler smp = make<WGPUSampler>("sampler");
        WGPUBuffer constant = make<WGPUBuffer>("buffer");

        Door()
        {
            vertex = { { 0, VertexFormat::Float32x3, PerVertexBuffer, 0, 32 }, { 2, VertexFormat::Float32x3, PerVertexBuffer, 12, 32 } };
            slots = { { VertexSlot::Position, 0 }, { VertexSlot::Normal, 0 } };
            place.vertices = make<WGPUBuffer>("buffer");
            place.indices = place.vertices;
            place.vertexStride = 32;
            place.firstIndex = 6;
            place.indexCount = 36;
            place.baseVertex = 100;
            place.perVertex = &vertex;
            place.perDraw = &none;
            place.perVertexSlots = &slots;
            place.perDrawSlots = &noSlots;
            pass.colors[0] = TexFormat::RGBA8Unorm;
            pass.colorCount = 1;
            pass.opaqueAlpha = 1;
            pass.samples = 4;
            pass.depth = TexFormat::Depth32Float;
        }
        Has texture(const void* id, WGPUTextureView& view) override
        {
            if (odd.count(id))
                return odd[id];
            const auto it = textures.find(id);
            if (it == textures.end())
                return Has::No;
            view = it->second;
            return Has::Yes;
        }
        WGPUSampler sampler(const SamplerDesc&) override { return smp; }
        void passMap(const TextureSource*, TextureDim, TextureSample, std::string_view, WGPUTextureView&, WGPUSampler&) override {}
        Has mesh(const void*, std::uint64_t, const void*, std::uint32_t, MeshPlace& out) override
        {
            if (meshThere == Has::Yes)
                out = place;
            return meshThere;
        }
        WGPUBuffer constantAttribute() const override { return constant; }
        const PassShape& mainPass() const override { return pass; }
        WGPURenderPassEncoder takePass() override { return nullptr; }
        void givePass() override {}
        void listen(Listener*) override {}
    };

    std::string pack()
    {
        const std::string v = "wgsl v gen_material.matF0_;", f = "wgsl f gen_material.shininess * gen_material.colorModes", bad = "wgsl b";
        const std::string rv = "omw-wgsl-reflect 1\nstage vertex\nentry main\nblock 0 0 512\nblock 1 0 " + std::to_string(sizeof(GpuMaterial))
            + "\ninput 0 position osg_Vertex\ninput 3 color osg_Color\ninput 7 attrib7 gen_g\n";
        const std::string rf = "omw-wgsl-reflect 1\nstage fragment\nentry main\ntexture 1 1 0 2d float diffuseMap\nsampler 1 2 0 filtering diffuseMap\n";
        const std::string rb = "omw-wgsl-reflect 1\nstage fragment\nentry main\nblock 1 0 256\n"; // a larger block than ours
        const auto module = [](const char* hash, const char* stage, const std::string& a, const std::string& b) {
            return std::string("m ") + hash + " " + stage + " " + std::to_string(a.size()) + " " + std::to_string(b.size()) + "\n" + a + b + "\n";
        };
        return "omw-gen-wgsl 1 stamp 2 3\np 00000000000000a1 00000000000000f1\np 00000000000000a1 00000000000000f2\n"
            + module("00000000000000a1", "vert", v, rv) + module("00000000000000f1", "frag", f, rf) + module("00000000000000f2", "frag", bad, rb);
    }

    void* at(std::uintptr_t id) { return reinterpret_cast<void*>(id); }
    MaterialDesc desc(std::uint64_t texture, std::uint64_t fragment = 0xf1)
    {
        MaterialDesc d;
        d.block.shininess = 5;
        d.vertexModule = 0xa1;
        d.fragmentModule = fragment;
        d.maps[Map_Diffuse].texture = texture;
        GlDrawState s;
        s.depthTest = s.depthWrite = s.cull = true;
        d.state = packState(s).value();
        return d;
    }

    // OT3-2602: a piece of ground, two passes. Its copies come in a file of their own.
    std::string groundPack()
    {
        const auto module = [](const char* hash, const char* stage, const std::string& a, const std::string& b) {
            return std::string("m ") + hash + " " + stage + " " + std::to_string(a.size()) + " " + std::to_string(b.size()) + "\n" + a + b + "\n";
        };
        const std::string v = "wgsl gen_material.osg_TextureMatrix0_;", f = "wgsl gen_material.layerGrain;";
        return "omw-gen-wgsl 1 stamp 1 2\np 00000000000000b1 00000000000000e1\n"
            + module("00000000000000b1", "vert", v, "omw-wgsl-reflect 1\nstage vertex\nentry main\nblock 1 0 304\ninput 0 position osg_Vertex\ninput 7 attrib7 gen_g\n")
            + module("00000000000000e1", "frag", f,
                "omw-wgsl-reflect 1\nstage fragment\nentry main\nblock 1 0 304\ntexture 1 1 0 2d float diffuseMap\nsampler 1 2 0 filtering diffuseMap\n"
                "texture 1 17 1 2d float blendMap3\nsampler 1 18 1 filtering blendMap3\n");
    }
    MaterialDesc groundDesc(bool later, std::uint64_t last)
    {
        MaterialDesc d;
        d.vertexModule = 0xb1;
        d.fragmentModule = 0xe1;
        d.block.shininess = 5;
        d.ground.textureMatrix0[0] = 16;
        d.ground.layerGrain[3] = later ? 2.f : 1.f;
        d.maps[0].texture = 0x100;
        d.maps[8].texture = last;
        GlDrawState s;
        s.depthTest = s.depthWrite = s.blend = true;
        s.depthFunc = later ? Gl::EQUAL : Gl::LEQUAL;
        s.srcRGB = s.srcAlpha = Gl::SRC_ALPHA;
        s.dstRGB = s.dstAlpha = later ? Gl::ONE : Gl::ZERO;
        d.state = packGroundState(s).value();
        return d;
    }
    void ground()
    {
        Door door;
        const int before = alive();
        {
            MaterialTable table;
            GroupAnswers answers;
            Gpu gpu(door, table);
            std::vector<Answer> out;
            Part one, two, statics;
            one.material = table.acquire(groundDesc(false, 0x200));
            two.material = table.acquire(groundDesc(true, 0x300));
            statics.material = table.acquire(desc(0x100));
            Group g, s;
            g.parts = { one, two };
            s.parts = { statics };
            GroupHandle h, still;
            h.slot = 0;
            still.slot = 1;
            h.serial = still.serial = 1;
            answers.enter(h, g);
            answers.enter(still, s);
            door.meshThere = Has::Yes;
            for (std::uintptr_t id : { 0x100, 0x200 })
                door.textures[at(id)] = make<WGPUTextureView>("view");
            const auto frame = [&] {
                if (gpu.beginFrame())
                    answers.again();
                answers.refresh(table, gpu, out);
            };
            // the statics' file is there, the ground's is not: only the ground waits, and nothing of it is made
            const int layouts = gMade["layout"];
            gpu.setPack(pack(), "stamp");
            door.pass.serial = 1;
            frame();
            CHECK(gAsync.size() == 1 && gAsync[0].into.empty());
            const WGPUPipelineLayout solid = gAsync[0].layout;
            CHECK(gMade["layout"] == layouts + 3);
            land();
            frame();
            CHECK(answers.state(still) == Readiness::Ready && answers.state(h) == Readiness::Waiting && gMade["layout"] == layouts + 3);

            gpu.setPack(groundPack(), "stamp", Surface::Ground);
            for (int i = 0; i < 4; ++i)
                frame();
            // The piece was asked about before its file came, so its passes are asked one after the other now (GroupAnswers::judge).
            std::vector<WGPUBlendFactor> into;
            for (int pass = 0; pass < 2; ++pass)
            {
                CHECK(gAsync.size() == 1 && gMade["layout"] == layouts + 4);
                if (gAsync.empty())
                    break;
                CHECK(gAsync[0].layout != solid && gAsync[0].into.size() == 1 && gAsync[0].masks.size() == 1);
                into.insert(into.end(), gAsync[0].into.begin(), gAsync[0].into.end());
                land();
                for (int i = 0; i < 4; ++i)
                    frame();
            }
            CHECK((into == std::vector<WGPUBlendFactor>{ WGPUBlendFactor_Zero, WGPUBlendFactor_One }) && gAsync.empty());
            CHECK(answers.state(h) == Readiness::Waiting); // one texture of the second pass is missing: no pass is drawn
            door.textures[at(0x300)] = make<WGPUTextureView>("view");
            for (int i = 0; i < 4; ++i)
                frame();
            CHECK(answers.state(h) == Readiness::Ready);

            DrawBinding a, b, c;
            CHECK(gpu.draw(statics, c) && !c.inOrder);
            CHECK(gpu.draw(one, a) && gpu.draw(two, b) && a.inOrder && b.inOrder && a.pipeline != b.pipeline && a.vertices == b.vertices);
            // the block with its second half, and nine maps
            gpu.textureGone(at(0x300));
            door.textures[at(0x300)] = make<WGPUTextureView>("view");
            for (int i = 0; i < 3; ++i)
                frame();
            CHECK(gpu.draw(two, b) && gEntries.size() == 19 && gEntries[0].size == 304 && gEntries[0].offset == two.material.slot * 512u);
            CHECK(gEntries[17].textureView == door.textures[at(0x300)]);
            float grain = 0;
            std::memcpy(&grain, gWritten[gEntries[0].buffer].data() + gEntries[0].offset + 160 + 128 + 12, 4);
            CHECK(grain == 2.f);
            CHECK(gpu.reads(0xb1, false, "osg_TextureMatrix0") && gpu.reads(0xe1, true, "layerGrain") && !gpu.reads(0xe1, true, "selfGrain"));
            CHECK(gpu.maps(0xe1, Surface::Ground) == (1u | 1u << 8));

            // a file that never comes takes nothing from the statics
            Gpu other(door, table);
            other.setPack(pack(), "stamp");
            other.setPack("", "stamp", Surface::Ground);
            other.beginFrame();
            CHECK(other.pipeline(*table.get(two.material), Mesh()) == Readiness::Never);
            CHECK(other.pipeline(*table.get(statics.material), Mesh()) == Readiness::Waiting && gAsync.size() == 1);
            while (!gAsync.empty())
                land();
        }
        CHECK(alive() == before + 4); // the four views made here: everything else was given back
    }

    // OT3-2591: a copy with lamps, as gen-wgsl.mjs writes it, cut down to what is looked for in it; `odd`: its loop is another one.
    std::string lampPack(bool odd)
    {
        const std::string v = "wgsl v gen_material.matF0_;";
        const std::string f = "wgsl\nvar<storage, read> gen_groupLights: array<GenGroupLights>;\nvar<private> gen_group: u32;\nfn gen_light(i: i32) -> u32 {\n"
                              "let pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\nreturn (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\n}\n"
                              "fn clusterFade_u0028_vf3_u003b_f1_u003b(viewPos_1: ptr<function, vec3<f32>>, radius: ptr<function, f32>) -> f32 {\nreturn 1f;\n}\n"
                              "fn sum() {\nvar i: i32;\ni = "
            + std::string(odd ? "1i" : "0i")
            + ";\nloop {\nlet _e1 = i;\nlet _e2 = i32(gen_groupLights[gen_group].count);\nif (_e1 < _e2) {\nlet _e3 = gen_lights[gen_light(_e1)].column;\n"
              "continue;\n} else {\nbreak;\n}\n}\n}\n@fragment \nfn main(@location(0) passViewPos: vec3<f32>, @location(15) @interpolate(flat) gen_g: u32) -> "
              "FragmentOutput {\ngen_group = gen_g;\nsum();\n}\n";
        const auto module = [](const char* hash, const char* stage, const std::string& a, const std::string& b) {
            return std::string("m ") + hash + " " + stage + " " + std::to_string(a.size()) + " " + std::to_string(b.size()) + "\n" + a + b + "\n";
        };
        return "omw-gen-wgsl 1 stamp 1 2\np 00000000000000a1 00000000000000f1\n"
            + module("00000000000000a1", "vert", v,
                "omw-wgsl-reflect 1\nstage vertex\nentry main\nblock 0 0 512\nblock 1 0 " + std::to_string(sizeof(GpuMaterial)) + "\ninput 0 position osg_Vertex\ninput 7 attrib7 gen_g\n")
            + module("00000000000000f1", "frag", f,
                "omw-wgsl-reflect 1\nstage fragment\nentry main\ntexture 1 1 0 2d float diffuseMap\nsampler 1 2 0 filtering diffuseMap\n");
    }
    // One surface under the lamps' switches: its answer, and the text its fragment module was made of.
    Readiness withLamps(LampOptions options, bool odd, std::string& text, const FrameBuffers& f, bool& bound)
    {
        Door door;
        door.meshThere = Has::Yes;
        door.pass.serial = 1;
        door.textures[at(0x100)] = make<WGPUTextureView>("view");
        MaterialTable table;
        Gpu gpu(door, table, std::move(options));
        gpu.setPack(lampPack(odd), "stamp");
        gpu.beginFrame();
        Part p;
        p.material = table.acquire(desc(0x100));
        gTexts.clear();
        gLayouts.clear();
        Readiness r = gpu.pipeline(*table.get(p.material), p.mesh);
        while (!gAsync.empty())
            land();
        r = gpu.pipeline(*table.get(p.material), p.mesh);
        text.clear();
        for (const std::string& t : gTexts)
            if (t.find("gen_groupLights") != std::string::npos)
                text = t;
        bound = gpu.frameGroup(f) != nullptr;
        return r;
    }
    void lamps()
    {
        FrameBuffers f;
        for (WGPUBuffer* p : { &f.frame, &f.frame2, &f.groups, &f.lights, &f.groupLights })
            *p = make<WGPUBuffer>("buffer");
        const int before = alive();
        std::string text;
        bool bound = false;
        // without a switch: the text as it stands in the file, step 1's layouts and buffers
        CHECK(withLamps({}, false, text, f, bound) == Readiness::Ready && bound && lampPack(false).find(text) != std::string::npos && !text.empty());
        CHECK((gLayouts == std::vector<std::size_t>{ 5, 13, 6 }) && gEntries.size() == 5);
        CHECK(withLamps({}, true, text, f, bound) == Readiness::Ready); // and it is nobody's business what loop that is
        LampOptions cells;
        cells.cells = true;
        CHECK(withLamps(cells, false, text, f, bound) == Readiness::Ready && !bound); // the cells' buffer is missing
        CHECK(text.find("gen_nextLamp()") != std::string::npos && (gLayouts == std::vector<std::size_t>{ 6, 13, 6 }));
        FrameBuffers more = f;
        more.cells = make<WGPUBuffer>("buffer");
        CHECK(!(more == f));
        withLamps(cells, false, text, more, bound);
        CHECK(bound && gEntries.size() == 6 && gEntries[5].buffer == more.cells);
        withLamps({}, false, text, more, bound);
        CHECK(!bound); // a buffer nobody has a place for
        // a loop that is not known: nothing of it may be drawn while the records may be masks
        CHECK(withLamps(cells, true, text, f, bound) == Readiness::Never && text.empty());
        CHECK(gGroups.size() == 3);
        // OT3-2576: the shadows bring bind group 3, alone and together with the cells
        LampOptions shadows;
        const WGPUBindGroupLayout third = make<WGPUBindGroupLayout>("layout");
        shadows.shadows = [&] { return third; };
        CHECK(withLamps(shadows, false, text, f, bound) == Readiness::Ready && bound && gGroups.size() == 4 && gGroups[3] == third);
        CHECK(text.find("return gen_lampShadow((*viewPos_1));") != std::string::npos && text.find("gen_nextLamp") == std::string::npos);
        shadows.cells = true;
        CHECK(withLamps(shadows, false, text, more, bound) == Readiness::Ready && bound && gGroups.size() == 4);
        CHECK(text.find("return gen_lampShadow((*viewPos_1));") != std::string::npos && text.find("gen_nextLamp()") != std::string::npos);
        CHECK(gRefs[third] == 1);
        CHECK(gRefs[more.cells] == 1 && gRefs[f.lights] == 1);
        CHECK(alive() == before + 2 + 8 * 4); // the eight doors' sampler, constant, vertices and texture
    }

    // OT3-2589: a cut-out is drawn as a solid surface is, but its shader copy comes in a file of its own.
    void cutouts()
    {
        Door door;
        door.meshThere = Has::Yes;
        door.pass.serial = 1;
        MaterialTable table;
        Gpu gpu(door, table);
        const MaterialDesc solid = desc(0x100);
        MaterialDesc cut = solid;
        cut.state = cutOutState(cut.state, 0x0204).value();
        gpu.setPack(pack(), "stamp");
        gpu.beginFrame();
        const int layouts = gMade["layout"];
        CHECK(gpu.pipeline(solid, Mesh()) == Readiness::Waiting && gAsync.size() == 1);
        const WGPUPipelineLayout layout = gAsync[0].layout;
        const int more = gMade["layout"];
        land();
        CHECK(gpu.pipeline(solid, Mesh()) == Readiness::Ready);
        CHECK(gpu.pipeline(cut, Mesh()) == Readiness::Waiting && gAsync.empty()); // the program is in the statics' file, and does not count
        std::string own = pack();
        for (const auto& [from, to] : { std::pair{ "00a1", "00a2" }, std::pair{ "00f1", "00f3" }, std::pair{ "00f2", "00f4" } })
            for (std::size_t p; (p = own.find(from)) != own.npos;)
                own.replace(p, 4, to);
        gpu.setPack(own, "stamp", Surface::CutOut);
        CHECK(gpu.pipeline(cut, Mesh()) == Readiness::Never && gAsync.empty()); // nor does it now: not in the cut-outs' file
        cut.vertexModule = 0xa2;
        cut.fragmentModule = 0xf3;
        CHECK(gpu.pipeline(cut, Mesh()) == Readiness::Waiting && gAsync.size() == 1);
        CHECK(gAsync[0].layout == layout && gAsync[0].into.empty() && gMade["layout"] == more && more > layouts);
        land();
        CHECK(gpu.pipeline(cut, Mesh()) == Readiness::Ready && gpu.reads(0xf3, true, "shininess") && gpu.maps(0xf3, Surface::CutOut) == 1);
        Gpu other(door, table);
        other.setPack(pack(), "stamp");
        other.setPack("", "stamp", Surface::CutOut); // it never came
        other.beginFrame();
        CHECK(other.pipeline(cut, Mesh()) == Readiness::Never && other.pipeline(solid, Mesh()) == Readiness::Waiting);
        while (!gAsync.empty())
            land();
    }

    void run()
    {
        Door door;
        const int before = alive();
        {
            MaterialTable table;
            GroupAnswers answers;
            Gpu gpu(door, table);
            std::vector<Answer> out;
            Part one, two;
            one.material = table.acquire(desc(0x100));
            two.material = table.acquire(desc(0x200));
            Group g;
            g.parts = { one, two };
            GroupHandle h;
            h.slot = 0;
            h.serial = 1;
            answers.enter(h, g);
            const auto frame = [&] {
                if (gpu.beginFrame())
                    answers.again();
                answers.refresh(table, gpu, out);
            };
            DrawBinding b;

            // nothing is there: it waits, and nothing is asked of the card but the room for the blocks
            frame();
            CHECK(out.empty() && gAsync.empty() && gMade["buffer"] == 3 && !gpu.draw(one, b));
            gpu.setPack(pack(), "stamp");
            frame();
            door.pass.serial = 1;
            frame();
            CHECK(out.empty() && gAsync.empty()); // the mesh is not on the card yet
            door.meshThere = Has::Yes;
            frame();
            // equal but for the texture: one pipeline
            CHECK(gAsync.size() == 1 && gpu.counts().inFlight == 1);
            {
                const Async& a = gAsync[0];
                CHECK((a.locations == std::vector<std::uint32_t>{ 0, ConstantBuffer * 100 + 3, kGroupBuffer * 100 + 7 })); // per vertex; the colour the mesh lacks; the group's number
                CHECK(a.topology == WGPUPrimitiveTopology_TriangleList && a.strip == WGPUIndexFormat_Undefined && a.cull == WGPUCullMode_Back);
                CHECK(a.samples == 4 && !a.a2c && a.masks.size() == 1 && a.masks[0] == 7 && a.into.empty()); // an opaque picture's alpha is not written
            }
            frame();
            CHECK(gAsync.size() == 1); // asked for once
            land();
            frame();
            CHECK(out.empty()); // the textures
            const auto view = [&](std::uintptr_t id) { return door.textures[at(id)] = make<WGPUTextureView>("view"); };
            view(0x100);
            frame();
            CHECK(out.empty());
            const WGPUTextureView second = view(0x200);
            frame();
            CHECK(out.size() == 1 && out[0].state == Readiness::Ready);
            CHECK(gpu.draw(one, b) && gpu.draw(two, b));
            CHECK(b.pipeline && b.material && b.vertices == door.place.vertices && b.constant == door.constant && !b.readsPerDraw);
            CHECK(b.firstIndex == 6 && b.indexCount == 36 && b.baseVertex == 100 && b.indexFormat == WGPUIndexFormat_Uint16);
            CHECK(gEntries.size() == 13 && gEntries[0].offset == kMaterialStride && gEntries[0].size == sizeof(GpuMaterial) && gEntries[1].textureView == second);
            {
                GpuMaterial m;
                std::memcpy(&m, gWritten[gEntries[0].buffer].data() + kMaterialStride, sizeof m);
                CHECK(m.shininess == 5);
            }
            // the same again costs nothing
            const auto made = gMade;
            DrawBinding again;
            CHECK(gpu.draw(two, again) && again.material == b.material && gMade == made);

            CHECK(gpu.reads(0xa1, false, "matF0") && !gpu.reads(0xa1, false, "matF") && !gpu.reads(0xa1, true, "matF0"));
            CHECK(gpu.reads(0xf1, true, "shininess") && !gpu.reads(0xf1, true, "colorMode") && !gpu.reads(0xf9, true, "shininess"));
            CHECK(gpu.maps(0xf1) == 1u << Map_Diffuse && gpu.maps(0xf9) == 0);

            // a texture is replaced: only its material gets a new bind group
            DrawBinding first;
            gpu.draw(one, first);
            gpu.textureGone(at(0x200));
            const WGPUTextureView third = view(0x200);
            frame();
            CHECK(out.size() == 1 && out[0].state == Readiness::Waiting);
            frame();
            CHECK(out.size() == 1 && out[0].state == Readiness::Ready);
            CHECK(gpu.draw(two, again) && again.material != b.material && gEntries[1].textureView == third);
            CHECK(gpu.draw(one, again) && again.material == first.material);

            // a texture that is no plain one: never
            door.odd[at(0x300)] = Has::Never;
            Part three;
            three.material = table.acquire(desc(0x300));
            Group odd;
            odd.parts = { three };
            GroupHandle o;
            o.slot = 1;
            o.serial = 1;
            answers.enter(o, odd);
            // a shader that is not in the file, one whose block is not ours, one that reads a map the surface lacks
            std::uint32_t slot = 2;
            for (const MaterialDesc& d : { desc(0x100, 0xf9), desc(0x100, 0xf2), desc(0) })
            {
                Part p;
                p.material = table.acquire(d);
                Group n;
                n.parts = { p };
                o.slot = slot++;
                answers.enter(o, n);
            }
            frame();
            CHECK(out.size() == 4);
            for (const Answer& a : out)
                CHECK(a.state == Readiness::Never);

            // the pass is another one: other pipelines; the first is refused
            door.pass.samples = 1;
            door.pass.serial = 2;
            frame();
            CHECK(!out.empty() && out[0].state == Readiness::Waiting);
            frame();
            CHECK(gAsync.size() == 1 && gAsync[0].samples == 1);
            land(false);
            frame();
            CHECK(answers.state(h) == Readiness::Never && gpu.counts().refused == 1);
            // and back: Never is for good, but when it comes in again the pipeline of before is still there
            door.pass.samples = 4;
            door.pass.serial = 3;
            frame();
            frame();
            CHECK(answers.state(h) == Readiness::Never);
            answers.left(h);
            ++h.serial;
            answers.enter(h, g);
            frame();
            CHECK(answers.state(h) == Readiness::Ready && gAsync.empty());

            // no more than eight at once
            std::vector<Part> many;
            for (int i = 0; i < 12; ++i)
            {
                MaterialDesc d = desc(0x100);
                GlDrawState s;
                s.depthTest = s.depthWrite = true;
                s.polygonOffset = true;
                s.offsetFactor = float(i + 1);
                d.state = packState(s).value();
                many.emplace_back();
                many.back().material = table.acquire(d);
            }
            Group m;
            m.parts = many;
            o.slot = 20;
            answers.enter(o, m);
            frame();
            CHECK(gAsync.size() == std::size_t(Gpu::kInFlight) && gpu.counts().queued == 4);
            // the rest follow by themselves, all in the frame after there is room, though the group asks for one part a frame
            while (!gAsync.empty())
                land();
            frame();
            CHECK(gAsync.size() == 4 && gpu.counts().queued == 0);

            // groups 0 and 2
            FrameBuffers f;
            for (WGPUBuffer* p : { &f.frame, &f.frame2, &f.groups, &f.lights })
                *p = make<WGPUBuffer>("buffer");
            CHECK(!gpu.frameGroup(f)); // one is missing
            f.groupLights = make<WGPUBuffer>("buffer");
            const WGPUBindGroup f1 = gpu.frameGroup(f);
            CHECK(f1 && gpu.frameGroup(f) == f1 && gEntries[0].size == 512 && gRefs[f.frame] == 2);
            FrameBuffers f2 = f;
            f2.lights = make<WGPUBuffer>("buffer");
            CHECK(gpu.frameGroup(f2) != f1 && gRefs[f.frame] == 2 && gRefs[f.lights] == 1);
            PassMaps p;
            CHECK(!gpu.passGroup(p));
            for (int i = 0; i < 3; ++i)
            {
                p.view[i] = second;
                p.smp[i] = door.smp;
            }
            const WGPUBindGroup p1 = gpu.passGroup(p);
            CHECK(p1 && gpu.passGroup(p) == p1);
            p.view[1] = third;
            CHECK(gpu.passGroup(p) != p1);

            // from one frame's draw to the next frame's beginning the maps may be given back
            {
                const void *ids[3] = { at(0x900), at(0x901), at(0x902) }, *others[3] = { at(0x910), at(0x911), at(0x902) };
                PassMaps drawn;
                for (int i = 0; i < 3; ++i)
                {
                    drawn.view[i] = make<WGPUTextureView>("view");
                    drawn.smp[i] = door.smp;
                }
                const int samplers = gRefs[door.smp];
                KeptMaps kept;
                CHECK(kept.begins() && kept.seen(drawn, ids) && kept.seen(drawn, ids) && kept.begins());
                kept.destroyed(); // the card has no memory for them: their owner gives them back before the frame begins
                for (WGPUTextureView v : drawn.view)
                    wgpuTextureViewRelease(v);
                CHECK(gpu.passGroup(kept.maps())); // ref() above fails for a handle nobody holds
                CHECK(!kept.begins() && !kept.begins()); // the old path makes this picture,
                PassMaps fresh = drawn;
                for (int i = 0; i < 3; ++i)
                    fresh.view[i] = make<WGPUTextureView>("view");
                CHECK(!kept.seen(fresh, others) && kept.begins()); // no recording runs in it, and the next one is ours again
                CHECK(gpu.passGroup(kept.maps()));
                for (WGPUTextureView v : drawn.view)
                    CHECK(gRefs[v] == 0);
                // another size of them: in an open frame, before the draw (what is recorded lives until the submit) and with no draw after it
                kept.gone(others[0], true);
                CHECK(kept.seen(fresh, others) && kept.begins());
                kept.gone(others[1], true);
                CHECK(!kept.begins() && !kept.seen(fresh, others) && kept.begins());
                kept.gone(others[2], true); // the sky is written anew
                kept.gone(at(0x999), false); // nobody's
                CHECK(kept.begins());
                kept.gone(others[2], false);
                CHECK(!kept.begins() && !kept.seen(fresh, others));
                CHECK(gpu.passGroup(p)); // as before this block
                CHECK(gRefs[fresh.view[0]] == 2 && gRefs[door.smp] == samplers + 3);
                kept.seen(PassMaps{}, ids);
                CHECK(gRefs[fresh.view[0]] == 1 && gRefs[door.smp] == samplers);
                kept.seen(fresh, others); // and the end of `kept` gives them back
            }

            // the device goes while pipelines are being made: what lands late is given back, and all of it is made again
            const int held = alive();
            gpu.deviceLost();
            CHECK(alive() == held);
            const int pipelines = gMade["pipeline"];
            while (!gAsync.empty())
                land();
            CHECK(gMade["pipeline"] == pipelines + 4 && alive() == held && gpu.counts().inFlight == 0);
            gRefs.clear(); // the old device's are nobody's
            for (const void* k : { static_cast<const void*>(door.smp), static_cast<const void*>(door.constant), static_cast<const void*>(door.place.vertices) })
                gRefs[k] = 1;
            for (auto& [id, v] : door.textures)
                v = make<WGPUTextureView>("view");
            frame();
            frame();
            CHECK(gAsync.size() == std::size_t(Gpu::kInFlight));
            land();
            // ... and with no device at all it waits
            gDevice = false;
            frame();
            CHECK(!gpu.draw(one, b));
            gDevice = true;
            while (!gAsync.empty())
                land();
        }
        CHECK(gScopes == 0 && gScopesMade > 0);
        CHECK(alive() == before + 2); // the door's three and two textures: everything else was given back
        for (const auto& [h, c] : gRefs)
            CHECK(c == 0 || c == 1);

        // no file: never, and nothing is asked
        {
            MaterialTable table;
            Gpu gpu(door, table);
            gpu.setPack("", "stamp");
            gpu.beginFrame();
            Part p;
            p.material = table.acquire(desc(0x100));
            CHECK(gpu.pipeline(*table.get(p.material), p.mesh) == Readiness::Never);
            Gpu other(door, table);
            other.setPack(pack(), "another stamp");
            CHECK(other.pipeline(*table.get(p.material), p.mesh) == Readiness::Never);
        }
    }
}

int main()
{
    run();
    ground();
    cutouts();
    lamps();
    std::printf("%d checks, %d failed\n", omwcheck::passes(), omwcheck::failures());
    return omwcheck::failures() ? 1 : 0;
}
