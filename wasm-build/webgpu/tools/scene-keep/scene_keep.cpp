// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Finding 1321: the real Scene (wgpu_scene.cpp) on the host, drawing a still scene from kept draws while things it
// does not show are streamed in and out, and while things it does show are taken away or replaced.
//   scene_keep full     every draw in full in every frame
//   scene_keep names    kept draws, refused only for what they name
//   scene_keep epochs   kept draws, all refused when anything moved (?wgkeepnames=0)
// A third argument "more": the second story (finding 1420's review), what else can change under a kept draw: a value, the
// uniform ring and the arenas growing, a second target, a body drawn for its depth and then its colour, a render target
// taken away, more bind groups than the cache holds.
// "copies": the third story (finding 1422), merged copies of meshes that were drawn before, each piece with the slot table,
// the stamp and the check of wg_keep.hpp behind a draw callback that is copied with it, as osg::Drawable's is.
// Per frame: "frame N <what happened> kept=K/D picture=H". The picture is a hash over every draw's pipeline, buffers,
// draw arguments, the bytes of its buffers and uniform blocks and the texels of its textures as they are at the submit, so the
// three runs must print the same pictures (server/test/scenekeep.test.ts).
#include "wg_keep.hpp"
#include "wg_rtscope.hpp"
#include "wgpu_scene.hpp"

#include <emscripten/emscripten.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <memory>
#include <set>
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
#define wgpuCommandEncoderCopyBufferToBuffer unusedCopyBuffer
#define wgpuBufferDestroy unusedBufferDestroy
#define wgpuTextureDestroy unusedTextureDestroy
#include "../scene-bench/stubs.cpp"
#undef wgpuCommandEncoderCopyBufferToBuffer
#undef wgpuBufferDestroy
#undef wgpuTextureDestroy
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
    bool gShipped = false; // the second story: the pass batched, the arenas and the fast bind on, as in the game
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
    std::vector<WGPUCreateRenderPipelineAsyncCallbackInfo> gCompiling;
    std::set<const void*> gDestroyed;
    std::map<WGPURenderPipeline, std::uint32_t> gPipelines; // by the order they were first drawn with
    bool gCopied = false; // the next submit is an arena's growth, not the frame's
    omw::wg::rtguard::Owner gOwner;
    void living(const void* what, const char* name)
    {
        if (!gDestroyed.count(what))
            return;
        std::printf("FAIL: a destroyed %s is submitted\n", name);
        std::exit(1);
    }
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
    WGPUDevice, const WGPURenderPipelineDescriptor*, WGPUCreateRenderPipelineAsyncCallbackInfo cb)
{
    gCompiling.push_back(cb); // ready when the story says so
    return {};
}
namespace omw::wg
{
    std::uint64_t maxBufferSize() { return 0; }
    namespace rtguard
    {
        void setOwner(const Owner& o) { gOwner = o; }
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
    for (const char* shipped : { "batch", "Batch", "arena", "Arena", "fastbind", "FastBind" })
        if (gShipped && std::strstr(code, shipped))
            return -1; // nothing said: on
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
extern "C" void wgpuCommandEncoderCopyBufferToBuffer(
    WGPUCommandEncoder, WGPUBuffer from, uint64_t, WGPUBuffer to, uint64_t, uint64_t)
{
    gBuffers[to] = gBuffers[from]; // (submitted at once, from its start to its start)
    gCopied = true;
}
extern "C" void wgpuBufferDestroy(WGPUBuffer b)
{
    gDestroyed.insert(b);
    gBuffers.erase(b);
}
extern "C" void wgpuTextureDestroy(WGPUTexture t) { gDestroyed.insert(t); }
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
    if (gCopied)
    {
        gCopied = false;
        return;
    }
    std::uint64_t h = 1469598103934665603ull;
    const auto bytes = [&](WGPUBuffer b, std::uint64_t from, std::uint64_t n) {
        living(b, "buffer");
        const std::vector<unsigned char>& v = gBuffers[b];
        h = from + n <= v.size() ? fold(h, v.data() + from, n) : foldValue(h, 0xbadbadull);
    };
    for (const Bound& d : gDraws)
    {
        const auto pipeline = gPipelines.emplace(d.pipeline, static_cast<std::uint32_t>(gPipelines.size())).first->second;
        h = foldValue(foldValue(foldValue(h, pipeline), d.args[0]), d.args[1]);
        bytes(d.index, d.args[2] * 2ull, d.args[0] * 2ull);
        // the first twelve vertices of the draw (a stride of 20: position and texture coordinate), what else it reads
        for (const auto& [slot, b] : d.vertex)
            bytes(b.first, slot == 0 ? b.second + d.args[3] * 20ull : b.second, slot == 0 ? 240 : 4);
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
                    living(gViews[e.view], "texture");
                if (e.view)
                    h = foldValue(h, gTexels[gViews[e.view]]);
            }
        }
    }
    gPicture = h;
    gDraws.clear();
}
// Finding 2582: nobody answers here.
extern "C" void omw_wg_work_done_js(const void*, int) {}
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
        std::map<int, KeptDraw> parts; // one for each other state it is drawn under, as the bridge's slots
    };
    // A drawable as osg::Drawable is: its copy constructor copies the pointer to its draw callback.
    struct Recorder
    {
        struct Slot
        {
            omw::wg::keep::Record record;
            KeptDraw scene;
            omw::wg::keep::Backoff backoff;
        };
        const void* mOwner = nullptr;
        omw::wg::keep::SlotTable<Slot> slots;
        omw::wg::keep::PassStamp stamp;
        const void* owner() const { return mOwner; }
        std::shared_ptr<Recorder> original() const { return nullptr; }
    };
    struct Piece
    {
        Mesh* mesh = nullptr; // its arrays: merging gave each copy others
        std::shared_ptr<Recorder> callback;
        const std::shared_ptr<Recorder>& getDrawCallback() const { return callback; }
        void setDrawCallback(std::shared_ptr<Recorder> cb) { callback = std::move(cb); }
    };
    struct NoOps // the chain of this story holds nothing to look up
    {
        const void* uniformAt(const void*, const std::string&) const { return nullptr; }
        std::uint32_t versionOf(const void*) const { return 0; }
        bool textureCurrent(const omw::wg::keep::TextureUse&) const { return true; }
        std::uint64_t pass() const { return 0; }
        bool syncShared(omw::wg::keep::Shared&, const omw::wg::keep::Chain&) const { return true; }
    };
    // What the bridge does before drawKept (keepDraw): the values that moved are handed to the record.
    void handMoved(KeptDraw& k)
    {
        for (std::uint32_t i = 0; i < k.sources.size(); ++i)
        {
            KeptDraw::Source& s = k.sources[i];
            const auto* u = static_cast<const Uniform*>(s.value.source);
            if (!u || u->version == s.value.version)
                continue;
            s.value.version = u->version;
            s.value.token = 0;
            if (!s.dirty)
                k.dirtyList.push_back(i);
            s.dirty = true;
        }
    }
}

int main(int argc, char** argv)
{
    gMode = argc > 1 ? argv[1] : "names";
    const std::string story = argc > 3 ? argv[3] : "";
    gShipped = !story.empty();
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
    enum Part { Whole, Depth, Colour, Late }; // Late + n: a state no draw had before
    const auto inFull = [&](Mesh& m, int part, KeptDraw* record) {
        const Inputs inputs(uniforms, m.matrix, &textures[static_cast<std::size_t>(m.texture)]->src);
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
        if (part == Depth)
            d.gl.colorMask = { false, false, false, false };
        else if (part == Colour)
        {
            d.gl.blend = true;
            d.gl.depthWrite = false;
            d.gl.depthFunc = 0x0203; // GL_LEQUAL
        }
        else if (part >= Late)
        {
            d.gl.polygonOffset = true;
            d.gl.offsetUnits = static_cast<float>(part);
        }
        d.inputs = &inputs;
        d.record = record;
        scene.draw(d);
    };
    const auto draw = [&](Mesh& m, int part = Whole) {
        KeptDraw& record = part == Whole ? m.kept : m.parts[part];
        const Inputs inputs(uniforms, m.matrix, &textures[static_cast<std::size_t>(m.texture)]->src);
        if (gMode != "full" && record.valid && (handMoved(record), scene.drawKept(record, inputs)))
        {
            ++kept;
            return;
        }
        inFull(m, part, gMode == "full" ? nullptr : &record);
    };
    PassTarget target;
    target.surface = true;
    target.clearColor = target.clearDepth = true;
    const auto streamed = [&](int n) -> Mesh& { return *meshes[static_cast<std::size_t>(kMeshes + n)]; };
    if (story == "copies")
    {
        // Ten meshes stand near and are drawn; then paging makes three merged pieces from copies of each.
        constexpr int kFrom = 10, kOf = 3;
        TextureSource map;
        map.id = &map;
        map.version = 1;
        map.width = map.height = 64;
        map.renderTarget = true;
        map.internalFormat = 0x8058;
        map.wantsMips = false;
        map.sampler.mipmapped = false;
        PassTarget second;
        second.surface = false;
        second.color = { &map };
        second.width = second.height = 64;
        second.clearColor = true;
        std::vector<Piece> near(kFrom), pieces, unseen;
        for (int i = 0; i < kFrom; ++i)
            near[static_cast<std::size_t>(i)].mesh = meshes[static_cast<std::size_t>(i)].get();
        std::uint64_t pass = 0;
        std::vector<std::uint32_t> changed;
        const auto drawPiece = [&](Piece& p, int f, const void* camera) {
            omw::wg::keep::ownCallback(
                p, [](const std::shared_ptr<Recorder>& cb) { return cb.get(); },
                [](std::shared_ptr<Recorder>, const Piece* owner) {
                    auto cb = std::make_shared<Recorder>();
                    cb->mOwner = owner;
                    return cb;
                });
            Mesh& m = *p.mesh;
            if (gMode == "full")
                return inFull(m, Whole, nullptr);
            Recorder& cb = *p.callback;
            const auto stampOf = [&] { return omw::wg::keep::mixPtr(0x9e01, m.pos.data()); };
            omw::wg::keep::Chain chain;
            chain.structure = 7;
            Recorder::Slot* slot = cb.slots.take(
                chain.structure, camera, static_cast<std::uint64_t>(f), [](Recorder::Slot& s) { s = Recorder::Slot(); });
            NoOps ops;
            std::uint64_t refound = 0;
            const auto verdict = omw::wg::keep::check(slot->record, chain, cb.stamp.of(pass, stampOf), 1, ops, changed, refound);
            const Inputs inputs(uniforms, m.matrix, &textures[static_cast<std::size_t>(m.texture)]->src);
            if (verdict == omw::wg::keep::Verdict::Keep && (handMoved(slot->scene), scene.drawKept(slot->scene, inputs)))
            {
                ++kept;
                slot->backoff.kept();
                return;
            }
            if (verdict != omw::wg::keep::Verdict::None)
            {
                slot->record.valid = false;
                slot->backoff.refused(static_cast<std::uint64_t>(f));
            }
            const bool again = slot->backoff.ready(static_cast<std::uint64_t>(f));
            inFull(m, Whole, again ? &slot->scene : nullptr);
            if (!again || !slot->scene.valid)
                return;
            slot->record.geometry = stampOf();
            slot->record.epoch = 1;
            slot->record.setChain(chain);
            slot->record.valid = true;
        };
        for (int f = 1; f <= 20; ++f)
        {
            const char* what = "still";
            if (f == 4)
            {
                what = "merged-pieces-come";
                for (int i = 0; i < kFrom; ++i)
                    for (int n = 1; n <= kOf; ++n)
                    {
                        pieces.push_back(near[static_cast<std::size_t>(i)]);
                        pieces.back().mesh = meshes[static_cast<std::size_t>(i + n * kFrom)].get();
                        unseen.push_back(pieces.back());
                    }
            }
            else if (f == 6)
                what = "the-first-meshes-leave-the-view";
            else if (f == 10)
                what = "they-are-back";
            else if (f == 12)
            {
                // Their addresses come back as pieces made before, with the callback that names these addresses.
                what = "a-piece-at-the-address-of-the-first";
                for (int i = 0; i < kFrom; ++i)
                {
                    scene.forgetObject(near[static_cast<std::size_t>(i)].mesh);
                    near[static_cast<std::size_t>(i)] = unseen[static_cast<std::size_t>(i * kOf)];
                    near[static_cast<std::size_t>(i)].mesh = meshes[static_cast<std::size_t>(i + 4 * kFrom)].get();
                }
            }
            else if (f == 15)
                what = "a-second-camera-the-other-way-round";
            kept = 0;
            if (!scene.beginFrame(static_cast<std::uint64_t>(f)))
            {
                std::printf("FAIL: beginFrame\n");
                return 1;
            }
            std::vector<Piece*> view;
            for (int i = 0; i < kFrom; ++i)
            {
                if (f < 6 || f >= 10)
                    view.push_back(&near[static_cast<std::size_t>(i)]);
                for (std::size_t n = 0; n < kOf && !pieces.empty(); ++n)
                    view.push_back(&pieces[static_cast<std::size_t>(i * kOf) + n]);
            }
            std::size_t draws = view.size();
            if (f >= 15)
            {
                ++pass;
                scene.beginPass(second);
                for (std::size_t i = view.size(); i-- > 0; ++draws)
                    drawPiece(*view[i], f, &second);
            }
            ++pass;
            scene.beginPass(target);
            gBound = Bound();
            for (Piece* p : view)
                drawPiece(*p, f, &target);
            scene.endFrame();
            std::printf("frame %d %s kept=%d/%zu picture=%016llx\n", f, what, kept, draws,
                static_cast<unsigned long long>(gPicture));
        }
        return 0;
    }
    if (story == "more")
    {
        TextureSource shown, away; // a render target ten meshes show, and one drawn into
        for (TextureSource* t : { &shown, &away })
        {
            t->id = t;
            t->version = 1;
            t->width = t->height = 64;
            t->renderTarget = true;
            t->internalFormat = t == &shown ? 0x8058 : 0x881A;
            t->wantsMips = false;
            t->sampler.mipmapped = false;
        }
        PassTarget second;
        second.surface = false;
        second.color = { &away };
        second.width = second.height = 64;
        second.clearColor = true;
        textures[5]->src = shown;
        textures[5]->src.id = &shown;
        Mesh big; // fills the vertex and the uint16 index arena
        for (int v = 0; v < 1000000; ++v)
        {
            big.pos.insert(big.pos.end(), { 1.f, 2.f, 3.f });
            big.uv.insert(big.uv.end(), { 4.f, 5.f });
        }
        big.idx.assign(2200000, 7);
        std::fill(std::begin(big.matrix), std::end(big.matrix), 3.f);
        // The record goes with each of these: their matrix or texture is another one in every draw.
        const auto once = [&](Mesh& m) {
            m.kept.valid = false;
            draw(m);
        };
        for (int f = 1; f <= 32; ++f)
        {
            const char* what = "still";
            if (f == 4 || f == 5)
            {
                what = "a-value-moves";
                Uniform& sun = uniforms[f == 4 ? "sun_diffuse" : "LightBuffer"];
                sun.f[1] += 1.f;
                ++sun.version;
            }
            else if (f == 7)
                what = "the-uniform-ring-grows";
            else if (f == 10)
                what = "the-arenas-grow";
            else if (f == 13)
                what = "drawn-into-a-second-target";
            else if (f >= 16 && f <= 18)
                what = "depth-first-then-colour";
            else if (f == 21)
            {
                what = "a-shown-target-is-dropped";
                gOwner.drop(gOwner.user, omw::wg::rtguard::Target::Rtt, &shown);
            }
            else if (f == 23)
            {
                what = "more-bind-groups-than-are-kept";
                for (int i = 0; i < 8300; ++i)
                {
                    textures.push_back(std::make_unique<Texture>());
                    textures.back()->make(i);
                }
            }
            else if (f == 25)
            {
                what = "a-shown-target-is-resized";
                textures[5]->src.width = textures[5]->src.height = 128;
                ++textures[5]->src.version;
            }
            else if (f == 27)
                what = "six-new-pipelines"; // two are made at once, the others when they are ready
            else if (f == 29)
            {
                what = "the-late-ones-are-ready";
                for (const auto& cb : std::exchange(gCompiling, {}))
                    cb.callback(WGPUCreatePipelineAsyncStatus_Success, fake<WGPURenderPipeline>(), {}, cb.userdata1, cb.userdata2);
            }
            kept = 0;
            if (!scene.beginFrame(static_cast<std::uint64_t>(f)))
            {
                std::printf("FAIL: beginFrame\n");
                return 1;
            }
            int extra = 0;
            if (f == 13)
            {
                scene.beginPass(second);
                for (int i = 0; i < kMeshes; ++i, ++extra)
                    draw(*meshes[static_cast<std::size_t>(i)]);
            }
            scene.beginPass(target);
            gBound = Bound();
            for (int i = 0; i < kMeshes; ++i)
            {
                Mesh& m = *meshes[static_cast<std::size_t>(i)];
                if (f == 10 && i == 60)
                    ++extra, once(big);
                if (f == 7 && i == 60)
                    for (int n = 0; n < 17000; ++n, ++extra)
                    {
                        streamed(0).matrix[0] = static_cast<float>(n);
                        once(streamed(0));
                    }
                if (f == 23 && i == 60)
                    for (int n = 0; n < 8300; ++n, ++extra)
                    {
                        streamed(1).texture = kTextures + 20 + n;
                        once(streamed(1));
                    }
                const bool twice = f >= 16 && f <= 18 && i < 20;
                if (twice)
                    ++extra, draw(m, Depth);
                draw(m, twice ? Colour : f >= 27 && i < 6 ? Late + i : Whole);
            }
            scene.endFrame();
            std::printf("frame %d %s kept=%d/%d picture=%016llx\n", f, what, kept, kMeshes + extra,
                static_cast<unsigned long long>(gPicture));
        }
        return 0;
    }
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
