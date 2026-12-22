// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Finding 1321: the real Scene (wgpu_scene.cpp) on the host, drawing a still scene from kept draws while things it
// does not show are streamed in and out, and while things it does show are taken away or replaced.
//   scene_keep full     every draw in full in every frame
//   scene_keep names    kept draws, refused only for what they name
//   scene_keep epochs   kept draws, all refused when anything moved (?wgkeepnames=0)
// Per frame: "frame N <what happened> kept=K/D picture=H". The picture is a hash over every draw's pipeline, buffers,
// draw arguments, the bytes of its uniform blocks and the texels of its textures as they are at the submit, so the
// three runs must print the same pictures (server/test/scenekeep.test.ts).
#include "wg_rtscope.hpp"
#include "wgpu_scene.hpp"

#include <emscripten/emscripten.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <memory>
#include <string>
#include <vector>

// The calls this test reads; the rest are the bench's.
#define wgpuDeviceCreateBindGroup unusedCreateBindGroup
#define wgpuBindGroupRelease unusedBindGroupRelease
#define wgpuDeviceCreateTexture unusedCreateTexture
#define wgpuTextureCreateView unusedCreateView
#define wgpuQueueWriteTexture unusedWriteTexture
#define wgpuQueueWriteBuffer unusedWriteBuffer
#define wgpuQueueSubmit unusedSubmit
#define wgpuRenderPassEncoderDrawIndexed unusedDrawIndexed
#define wgpuRenderPassEncoderSetBindGroup unusedSetBindGroup
#define wgpuRenderPassEncoderSetIndexBuffer unusedSetIndexBuffer
#define wgpuRenderPassEncoderSetPipeline unusedSetPipeline
#define wgpuRenderPassEncoderSetVertexBuffer unusedSetVertexBuffer
#include "../scene-bench/stubs.cpp"
#undef wgpuDeviceCreateBindGroup
#undef wgpuBindGroupRelease
#undef wgpuDeviceCreateTexture
#undef wgpuTextureCreateView
#undef wgpuQueueWriteTexture
#undef wgpuQueueWriteBuffer
#undef wgpuQueueSubmit
#undef wgpuRenderPassEncoderDrawIndexed
#undef wgpuRenderPassEncoderSetBindGroup
#undef wgpuRenderPassEncoderSetIndexBuffer
#undef wgpuRenderPassEncoderSetPipeline
#undef wgpuRenderPassEncoderSetVertexBuffer

namespace
{
    std::string gMode;
    std::uint64_t fold(std::uint64_t h, const void* p, std::size_t n)
    {
        for (std::size_t i = 0; i < n; ++i)
            h = (h ^ static_cast<const unsigned char*>(p)[i]) * 1099511628211ull;
        return h;
    }
    template <class T>
    std::uint64_t foldValue(std::uint64_t h, const T& v)
    {
        return fold(h, &v, sizeof v);
    }
    struct GroupEntry
    {
        WGPUBuffer buffer = nullptr;
        std::uint64_t offset = 0, size = 0;
        WGPUTextureView view = nullptr;
    };
    std::map<WGPUBuffer, std::vector<unsigned char>> gBuffers;
    std::map<WGPUTexture, std::uint64_t> gTexels;
    std::map<WGPUTextureView, WGPUTexture> gViews;
    std::map<WGPUBindGroup, std::vector<GroupEntry>> gGroups; // the living ones
    struct Bound
    {
        WGPURenderPipeline pipeline = nullptr;
        std::map<std::uint32_t, std::pair<std::vector<GroupEntry>, std::vector<std::uint32_t>>> groups;
        std::map<std::uint32_t, std::pair<WGPUBuffer, std::uint64_t>> vertex;
        WGPUBuffer index = nullptr;
        std::uint32_t args[5] = {};
    } gBound;
    std::vector<Bound> gDraws;
    std::uint64_t gPicture = 0;
}

// What the bench's stubs do not have yet.
extern "C" void wgpuDevicePushErrorScope(WGPUDevice, WGPUErrorFilter) {}
extern "C" WGPUFuture wgpuDevicePopErrorScope(WGPUDevice, WGPUPopErrorScopeCallbackInfo cb)
{
    if (cb.callback) // no error here ever
        cb.callback(WGPUPopErrorScopeStatus_Success, WGPUErrorType_NoError, WGPUStringView{}, cb.userdata1, cb.userdata2);
    return {};
}
extern "C" WGPUFuture wgpuDeviceCreateRenderPipelineAsync(
    WGPUDevice, const WGPURenderPipelineDescriptor*, WGPUCreateRenderPipelineAsyncCallbackInfo)
{
    return {};
}
namespace omw::wg
{
    std::uint64_t maxBufferSize() { return 0; }
    namespace rtguard
    {
        void setOwner(const Owner&) {}
        Caps caps() { return {}; }
        bool halted() { return false; }
        void frameOpened() {}
        void frameSubmitted() {}
        WGPUTexture createTarget(Target, const void*, const WGPUTextureDescriptor& d)
        {
            return wgpuDeviceCreateTexture(nullptr, &d);
        }
    }
}

int hostAsmInt(const char* code)
{
    if (std::strstr(code, "wgkeepnames"))
        return gMode == "epochs" ? 0 : 1;
    return 0;
}
extern "C" double emscripten_get_now() { return 0.0; }
extern "C" WGPUBindGroup wgpuDeviceCreateBindGroup(WGPUDevice, const WGPUBindGroupDescriptor* d)
{
    WGPUBindGroup g = fake<WGPUBindGroup>();
    for (std::size_t i = 0; i < d->entryCount; ++i)
        gGroups[g].push_back({ d->entries[i].buffer, d->entries[i].offset, d->entries[i].size, d->entries[i].textureView });
    return g;
}
extern "C" void wgpuBindGroupRelease(WGPUBindGroup g) { gGroups.erase(g); }
extern "C" WGPUTexture wgpuDeviceCreateTexture(WGPUDevice, const WGPUTextureDescriptor*) { return fake<WGPUTexture>(); }
extern "C" WGPUTextureView wgpuTextureCreateView(WGPUTexture t, const WGPUTextureViewDescriptor*)
{
    WGPUTextureView v = fake<WGPUTextureView>();
    gViews[v] = t;
    return v;
}
extern "C" void wgpuQueueWriteTexture(WGPUQueue, const WGPUTexelCopyTextureInfo* t, const void* p, size_t n,
    const WGPUTexelCopyBufferLayout*, const WGPUExtent3D*)
{
    gTexels[t->texture] = fold(gTexels[t->texture] + 1, p, n);
}
extern "C" void wgpuQueueWriteBuffer(WGPUQueue, WGPUBuffer b, uint64_t offset, const void* p, size_t n)
{
    std::vector<unsigned char>& v = gBuffers[b];
    if (v.size() < offset + n)
        v.resize(offset + n);
    std::memcpy(v.data() + offset, p, n);
}
extern "C" void wgpuRenderPassEncoderSetPipeline(WGPURenderPassEncoder, WGPURenderPipeline p) { gBound.pipeline = p; }
extern "C" void wgpuRenderPassEncoderSetBindGroup(
    WGPURenderPassEncoder, uint32_t at, WGPUBindGroup g, size_t n, const uint32_t* offsets)
{
    if (!gGroups.count(g))
    {
        std::printf("FAIL: a released bind group is bound\n");
        std::exit(1);
    }
    gBound.groups[at] = { gGroups[g], std::vector<std::uint32_t>(offsets, offsets + n) };
}
extern "C" void wgpuRenderPassEncoderSetVertexBuffer(WGPURenderPassEncoder, uint32_t slot, WGPUBuffer b, uint64_t o, uint64_t)
{
    gBound.vertex[slot] = { b, o };
}
extern "C" void wgpuRenderPassEncoderSetIndexBuffer(WGPURenderPassEncoder, WGPUBuffer b, WGPUIndexFormat, uint64_t, uint64_t)
{
    gBound.index = b;
}
extern "C" void wgpuRenderPassEncoderDrawIndexed(
    WGPURenderPassEncoder, uint32_t count, uint32_t instances, uint32_t first, int32_t base, uint32_t firstInstance)
{
    const std::uint32_t args[5] = { count, instances, first, static_cast<std::uint32_t>(base), firstInstance };
    std::memcpy(gBound.args, args, sizeof args);
    gDraws.push_back(gBound);
}
extern "C" void wgpuQueueSubmit(WGPUQueue, size_t, const WGPUCommandBuffer*)
{
    std::uint64_t h = 1469598103934665603ull;
    for (const Bound& d : gDraws)
    {
        h = foldValue(foldValue(foldValue(h, d.pipeline), d.index), d.args);
        for (const auto& [slot, b] : d.vertex)
            h = foldValue(foldValue(h, b.first), b.second);
        for (const auto& [at, group] : d.groups)
        {
            std::size_t dynamic = 0;
            for (const GroupEntry& e : group.first)
            {
                if (e.buffer)
                {
                    const std::uint64_t o = e.offset + (dynamic < group.second.size() ? group.second[dynamic++] : 0);
                    std::vector<unsigned char>& v = gBuffers[e.buffer];
                    if (o + e.size <= v.size())
                        h = fold(h, v.data() + o, e.size);
                    else
                        h = foldValue(h, 0xbadbadull);
                }
                if (e.view)
                    h = foldValue(h, gTexels[gViews[e.view]]);
            }
        }
    }
    gPicture = h;
    gDraws.clear();
}
// The batched pass (the layout of wgpu_scene.cpp's omw_wg_pass_replay_js), through the calls above.
extern "C" int omw_wg_pass_replay_js(const void* pass, const void* words, int count)
{
    const std::uint32_t* u = static_cast<const std::uint32_t*>(words);
    const auto u64 = [&](int k) { return u[k] | (static_cast<std::uint64_t>(u[k + 1]) << 32); };
    const auto enc = static_cast<WGPURenderPassEncoder>(const_cast<void*>(pass));
    static const int len[10] = { 0, 3, 5, 8, 8, 5, 6, 7, 2, 1 };
    int n = 0;
    for (int i = 0; i < count; ++n)
    {
        const std::uint32_t op = u[i];
        if (op < 1 || op > 9)
            return -4;
        if (op == 1)
            wgpuRenderPassEncoderSetPipeline(enc, reinterpret_cast<WGPURenderPipeline>(u64(i + 1)));
        else if (op == 2)
            wgpuRenderPassEncoderSetBindGroup(enc, u[i + 1], reinterpret_cast<WGPUBindGroup>(u64(i + 2)), u[i + 4], u + i + 5);
        else if (op == 3)
            wgpuRenderPassEncoderSetVertexBuffer(enc, u[i + 1], reinterpret_cast<WGPUBuffer>(u64(i + 2)), u64(i + 4), 0);
        else if (op == 4)
            wgpuRenderPassEncoderSetIndexBuffer(enc, reinterpret_cast<WGPUBuffer>(u64(i + 1)), WGPUIndexFormat_Uint16, 0, 0);
        else if (op == 6)
            wgpuRenderPassEncoderDrawIndexed(enc, u[i + 1], u[i + 2], u[i + 3], static_cast<std::int32_t>(u[i + 4]), u[i + 5]);
        i += op == 2 ? 5 + static_cast<int>(u[i + 4]) : len[op];
    }
    return n;
}

namespace
{
    using namespace OmwWgpu;
    struct Uniform
    {
        std::vector<float> f;
        std::vector<std::int32_t> i;
        std::uint32_t version = 1;
    };
    // Every name answered from one object with a version, the per-draw matrices straight.
    class Inputs : public DrawInputs
    {
    public:
        Inputs(std::map<std::string, Uniform>& u, const float* m, const TextureSource* t)
            : mUniforms(u)
            , mMatrix(m)
            , mTexture(t)
        {
        }
        bool uniform(std::string_view name, UniformValue& out) const override
        {
            Uniform& u = mUniforms[std::string(name)];
            if (u.f.empty())
            {
                for (int k = 0; k < 512; ++k)
                    u.f.push_back(static_cast<float>(name.size() * 7 + static_cast<std::size_t>(k)) * 0.125f);
                u.i.assign(512, 0); // the sampler units too: unit 0
            }
            const bool ints = name.find("Map") != name.npos || name.find("Tex") != name.npos || name == "lastShader"
                || name == "sky" || name == "colorMode" || name == "PointLightCount";
            out = UniformValue();
            out.floats = ints && name != "shadowSpaceMatrix0" && name != "maximumShadowMapDistance" ? nullptr : u.f.data();
            out.ints = out.floats ? nullptr : u.i.data();
            out.count = 512;
            out.source = &u;
            out.version = u.version;
            return true;
        }
        bool drawMatrices(DrawMatrices& out) const override
        {
            out.modelView = out.modelViewProjection = out.normal = mMatrix;
            return true;
        }
        const TextureSource* texture(std::uint32_t) const override { return mTexture; }
        GlBinding glBinding(std::string_view) const override { return GlBinding::Set; }

    private:
        std::map<std::string, Uniform>& mUniforms;
        const float* mMatrix;
        const TextureSource* mTexture;
    };
    struct Texture
    {
        std::vector<std::uint8_t> texels;
        TextureSource src;
        void make(int look)
        {
            texels.assign(64, static_cast<std::uint8_t>(look));
            src = TextureSource();
            src.id = this;
            src.version = 1;
            src.width = src.height = 4;
            src.internalFormat = 0x8058;
            src.pixelFormat = 0x1908;
            src.dataType = 0x1401;
            src.layers.resize(1);
            src.layers[0].levels.push_back({ texels.data(), texels.size() });
            src.wantsMips = false;
            src.sampler.mipmapped = false;
        }
    };
    struct Mesh
    {
        std::vector<float> pos, uv;
        std::vector<std::uint16_t> idx;
        char prim = 0; // its address is the primitive set's
        float matrix[16];
        int texture = 0;
        std::uint64_t version = 1;
        KeptDraw kept;
    };
}

int main(int argc, char** argv)
{
    gMode = argc > 1 ? argv[1] : "names";
    Scene& scene = Scene::instance();
    scene.setWgslRoot(argc > 2 ? argv[2] : "wgsl");
    constexpr int kMeshes = 120, kTextures = 12;
    std::vector<std::unique_ptr<Texture>> textures;
    std::vector<std::unique_ptr<Mesh>> meshes;
    for (int i = 0; i < kTextures + 20; ++i)
    {
        textures.push_back(std::make_unique<Texture>());
        textures.back()->make(i + 1);
    }
    for (int i = 0; i < kMeshes + 20; ++i)
    {
        meshes.push_back(std::make_unique<Mesh>());
        Mesh& m = *meshes.back();
        for (int v = 0; v < 12; ++v)
        {
            m.pos.insert(m.pos.end(), { float(i), float(v), 1.f });
            m.uv.insert(m.uv.end(), { float(v), float(i) });
        }
        for (int k = 0; k < 30; ++k)
            m.idx.push_back(static_cast<std::uint16_t>((k + i) % 12));
        for (int k = 0; k < 16; ++k)
            m.matrix[k] = static_cast<float>(i * 16 + k);
        m.texture = i < kMeshes ? i % kTextures : kTextures + i - kMeshes; // the last twenty: one each of their own
    }
    std::map<std::string, Uniform> uniforms;
    const char vs = 0, fs = 0;
    int kept = 0;
    const auto draw = [&](Mesh& m) {
        const Inputs inputs(uniforms, m.matrix, &textures[static_cast<std::size_t>(m.texture)]->src);
        if (gMode != "full" && m.kept.valid && scene.drawKept(m.kept, inputs))
        {
            ++kept;
            return;
        }
        DrawSource d;
        d.vertex = ShaderSource{ "compatibility/objects.vert", "a548e48db81138f0", nullptr, &vs, "vert" };
        d.fragment = ShaderSource{ "compatibility/objects.frag", "459766a1a98ef672", nullptr, &fs, "frag" };
        VertexStream s;
        s.data = m.pos.data();
        s.count = m.pos.size() / 3;
        d.streams.push_back(s);
        s.slot = VertexSlot::TexCoord;
        s.components = 2;
        s.data = m.uv.data();
        d.streams.push_back(s);
        PrimitiveSource p;
        p.id = &m.prim;
        p.version = 1;
        p.indices = m.idx.data();
        p.count = static_cast<std::uint32_t>(m.idx.size());
        d.primitives.push_back(p);
        d.geometryId = &m;
        d.geometryVersion = m.version;
        d.gl.depthTest = true;
        d.inputs = &inputs;
        d.record = gMode == "full" ? nullptr : &m.kept;
        scene.draw(d);
    };
    PassTarget target;
    target.surface = true;
    target.clearColor = target.clearDepth = true;
    const auto streamed = [&](int n) -> Mesh& { return *meshes[static_cast<std::size_t>(kMeshes + n)]; };
    for (int f = 1; f <= 14; ++f)
    {
        const char* what = "still";
        int extra = -1;
        if (f == 4)
        {
            what = "another-mesh-and-its-texture-come";
            extra = 0;
        }
        else if (f == 5)
        {
            what = "that-mesh-is-freed";
            scene.forgetObject(&streamed(0));
            scene.forgetObject(&streamed(0).prim);
        }
        else if (f == 6)
        {
            what = "its-texture-is-freed";
            scene.forgetObject(textures[kTextures].get());
        }
        else if (f == 8)
        {
            what = "a-shown-texture-is-replaced"; // another object at the same address, as an allocator does it
            scene.forgetObject(textures[3].get());
            textures[3]->make(99);
        }
        else if (f == 10)
        {
            what = "a-shown-mesh-is-replaced";
            Mesh& m = *meshes[7];
            scene.forgetObject(&m);
            scene.forgetObject(&m.prim);
            for (std::uint16_t& i : m.idx)
                i = static_cast<std::uint16_t>(11 - i);
        }
        else if (f == 12)
        {
            what = "the-samplers-change";
            scene.samplersChanged();
        }
        kept = 0;
        if (!scene.beginFrame(static_cast<std::uint64_t>(f)))
        {
            std::printf("FAIL: beginFrame\n");
            return 1;
        }
        scene.beginPass(target);
        gBound = Bound();
        if (extra >= 0)
            draw(streamed(extra));
        for (int i = 0; i < kMeshes; ++i)
            draw(*meshes[static_cast<std::size_t>(i)]);
        scene.endFrame();
        std::printf("frame %d %s kept=%d/%d picture=%016llx\n", f, what, kept, kMeshes + (extra >= 0 ? 1 : 0),
            static_cast<unsigned long long>(gPicture));
    }
    return 0;
}
