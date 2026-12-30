// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2576: host test of gen/gen_lampshadow_gpu.* against a played webgpu.h: when a lamp's map is drawn and when it is left alone, what goes
// into it, what happens without the memory for it, and that every handle is given back. It says nothing about whether a card accepts it. Not
// named *_test.cpp because it needs webgpu.h: server/test/webgpu-genlampshadow.test.ts compiles it when OMW_WEBGPU_INCLUDE names the folder.
#include "../scene_logic.cpp"

#include "../gen/gen_depth_gpu.cpp"
#include "../gen/gen_lampshadow_gpu.cpp"
#include "check.hpp"

#include <cstring>
#include <map>

namespace
{
    std::map<const void*, int> gRefs;
    std::uintptr_t gNext = 0x1000;
    template <class T>
    T make()
    {
        const T h = reinterpret_cast<T>(gNext += 16);
        gRefs[h] = 1;
        return h;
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

    // Error scopes answer when told to, as a card does.
    std::vector<WGPUPopErrorScopeCallbackInfo> gAsked;
    int gScopes = 0;
    void answer(bool refuse = false)
    {
        std::vector<WGPUPopErrorScopeCallbackInfo> all;
        all.swap(gAsked);
        for (const auto& cb : all)
            cb.callback(WGPUPopErrorScopeStatus_Success, refuse ? WGPUErrorType_OutOfMemory : WGPUErrorType_NoError, WGPUStringView{}, cb.userdata1, cb.userdata2);
    }
    std::vector<WGPUCreateRenderPipelineAsyncCallbackInfo> gPipes;
    void land()
    {
        std::vector<WGPUCreateRenderPipelineAsyncCallbackInfo> all;
        all.swap(gPipes);
        for (const auto& cb : all)
            cb.callback(WGPUCreatePipelineAsyncStatus_Success, make<WGPURenderPipeline>(), WGPUStringView{}, cb.userdata1, cb.userdata2);
    }
    std::map<const void*, std::vector<unsigned char>> gWritten;
    std::vector<WGPUExtent3D> gTextures;
    std::map<const void*, std::uint32_t> gLayer; // view -> the layer it shows
    std::vector<std::uint32_t> gPasses; // layers drawn into
    std::vector<std::uint32_t> gFirst; // firstIndex of every draw
    WGPUBuffer gBlock = nullptr;
    int gSubmits = 0;
    bool gOpen = false;
}

extern "C"
{
    void wgpuDevicePushErrorScope(WGPUDevice, WGPUErrorFilter) { ++gScopes; }
    WGPUFuture wgpuDevicePopErrorScope(WGPUDevice, WGPUPopErrorScopeCallbackInfo cb)
    {
        --gScopes;
        gAsked.push_back(cb);
        return {};
    }
    WGPUShaderModule wgpuDeviceCreateShaderModule(WGPUDevice, const WGPUShaderModuleDescriptor*) { return make<WGPUShaderModule>(); }
    WGPUBindGroupLayout wgpuDeviceCreateBindGroupLayout(WGPUDevice, const WGPUBindGroupLayoutDescriptor* d)
    {
        for (std::size_t i = 0; i < d->entryCount; ++i)
            CHECK(d->entries[i].binding == i);
        if (d->entryCount == 3)
            CHECK(d->entries[1].texture.viewDimension == WGPUTextureViewDimension_2DArray && d->entries[2].sampler.type == WGPUSamplerBindingType_Comparison);
        return make<WGPUBindGroupLayout>();
    }
    WGPUPipelineLayout wgpuDeviceCreatePipelineLayout(WGPUDevice, const WGPUPipelineLayoutDescriptor*) { return make<WGPUPipelineLayout>(); }
    WGPUBuffer wgpuDeviceCreateBuffer(WGPUDevice, const WGPUBufferDescriptor* d)
    {
        const WGPUBuffer b = make<WGPUBuffer>();
        gWritten[b].resize(d->size);
        if (d->size == sizeof(omw::gen::GpuLampShadows))
            gBlock = b;
        return b;
    }
    void wgpuQueueWriteBuffer(WGPUQueue, WGPUBuffer b, uint64_t at, const void* data, size_t size)
    {
        CHECK(at % 4 == 0 && size % 4 == 0 && at + size <= gWritten.at(b).size());
        std::memcpy(gWritten[b].data() + at, data, size);
    }
    WGPUBindGroup wgpuDeviceCreateBindGroup(WGPUDevice, const WGPUBindGroupDescriptor*) { return make<WGPUBindGroup>(); }
    WGPUTexture wgpuDeviceCreateTexture(WGPUDevice, const WGPUTextureDescriptor* d)
    {
        CHECK(d->format == WGPUTextureFormat_Depth32Float && d->sampleCount == 1);
        gTextures.push_back(d->size);
        return make<WGPUTexture>();
    }
    WGPUTextureView wgpuTextureCreateView(WGPUTexture, const WGPUTextureViewDescriptor* d)
    {
        const WGPUTextureView v = make<WGPUTextureView>();
        gLayer[v] = d->dimension == WGPUTextureViewDimension_2D ? d->baseArrayLayer : 99;
        return v;
    }
    WGPUSampler wgpuDeviceCreateSampler(WGPUDevice, const WGPUSamplerDescriptor* d)
    {
        CHECK(d->compare == WGPUCompareFunction_LessEqual);
        return make<WGPUSampler>();
    }
    WGPUFuture wgpuDeviceCreateRenderPipelineAsync(WGPUDevice, const WGPURenderPipelineDescriptor* d, WGPUCreateRenderPipelineAsyncCallbackInfo cb)
    {
        CHECK(!d->fragment && d->depthStencil->depthBiasSlopeScale == 2.5f && d->depthStencil->depthBiasClamp == 0);
        gPipes.push_back(cb);
        return {};
    }
    WGPUCommandEncoder wgpuDeviceCreateCommandEncoder(WGPUDevice, const WGPUCommandEncoderDescriptor*) { return make<WGPUCommandEncoder>(); }
    WGPURenderPassEncoder wgpuCommandEncoderBeginRenderPass(WGPUCommandEncoder, const WGPURenderPassDescriptor* d)
    {
        CHECK(!gOpen && d->colorAttachmentCount == 0 && d->depthStencilAttachment->depthLoadOp == WGPULoadOp_Clear && d->depthStencilAttachment->depthClearValue == 1);
        gOpen = true;
        gPasses.push_back(gLayer.at(d->depthStencilAttachment->view));
        return make<WGPURenderPassEncoder>();
    }
    void wgpuRenderPassEncoderEnd(WGPURenderPassEncoder)
    {
        CHECK(gOpen);
        gOpen = false;
    }
    WGPUCommandBuffer wgpuCommandEncoderFinish(WGPUCommandEncoder, const WGPUCommandBufferDescriptor*)
    {
        CHECK(!gOpen);
        return make<WGPUCommandBuffer>();
    }
    void wgpuQueueSubmit(WGPUQueue, size_t n, const WGPUCommandBuffer*)
    {
        CHECK(n == 1 && gScopes == 1); // an error in it does not reach the page
        ++gSubmits;
    }
    void wgpuRenderPassEncoderSetBindGroup(WGPURenderPassEncoder, uint32_t, WGPUBindGroup, size_t, const uint32_t*) {}
    void wgpuRenderPassEncoderSetPipeline(WGPURenderPassEncoder, WGPURenderPipeline) {}
    void wgpuRenderPassEncoderSetVertexBuffer(WGPURenderPassEncoder, uint32_t, WGPUBuffer, uint64_t, uint64_t) {}
    void wgpuRenderPassEncoderSetIndexBuffer(WGPURenderPassEncoder, WGPUBuffer, WGPUIndexFormat, uint64_t, uint64_t) {}
    void wgpuRenderPassEncoderDrawIndexed(WGPURenderPassEncoder, uint32_t, uint32_t, uint32_t first, int32_t, uint32_t) { gFirst.push_back(first); }
#define RELEASE(T) \
    void wgpu##T##Release(WGPU##T h) { unref(h); }
    RELEASE(BindGroup)
    RELEASE(BindGroupLayout)
    RELEASE(Buffer)
    RELEASE(CommandBuffer)
    RELEASE(CommandEncoder)
    RELEASE(PipelineLayout)
    RELEASE(RenderPassEncoder)
    RELEASE(RenderPipeline)
    RELEASE(Sampler)
    RELEASE(ShaderModule)
    RELEASE(Texture)
    RELEASE(TextureView)
}
namespace omw::wg
{
    WGPUDevice device() { return reinterpret_cast<WGPUDevice>(8); }
    WGPUQueue queue() { return reinterpret_cast<WGPUQueue>(16); }
}
namespace OmwWgpu
{
    WGPUVertexFormat wgpuFormat(VertexFormat f) { return static_cast<WGPUVertexFormat>(static_cast<int>(f) + 1); }
    WGPUTextureFormat wgpuFormat(TexFormat f) { return static_cast<WGPUTextureFormat>(static_cast<int>(f)); }
    WGPUIndexFormat wgpuFormat(IndexFormat f) { return f == IndexFormat::Uint32 ? WGPUIndexFormat_Uint32 : WGPUIndexFormat_Uint16; }
    WGPUCompareFunction wgpuCompare(CompareFunc) { return WGPUCompareFunction_Less; }
    WGPUPrimitiveTopology wgpuTopology(Topology) { return WGPUPrimitiveTopology_TriangleList; }
}

namespace
{
    using namespace omw::gen;
    using namespace OmwWgpu;
    using Has = GenAccess::Has;

    struct Door final : GenAccess
    {
        std::vector<VertexAttributeDesc> vertex{ { 0, VertexFormat::Float32x3, PerVertexBuffer, 0, 12 } }, none;
        std::vector<std::pair<VertexSlot, std::uint32_t>> slots{ { VertexSlot::Position, 0 } }, noSlots;
        std::map<std::uintptr_t, bool> there; // by shape
        Has texture(const void*, WGPUTextureView&) override { return Has::No; }
        WGPUSampler sampler(const SamplerDesc&) override { return nullptr; }
        void passMap(const TextureSource*, TextureDim, TextureSample, std::string_view, WGPUTextureView&, WGPUSampler&) override {}
        Has mesh(const void* id, std::uint64_t, const void*, std::uint32_t, MeshPlace& out) override
        {
            const std::uintptr_t n = reinterpret_cast<std::uintptr_t>(id);
            if (!there[n])
                return Has::No;
            out.vertices = reinterpret_cast<WGPUBuffer>(40);
            out.indices = reinterpret_cast<WGPUBuffer>(48);
            out.firstIndex = std::uint32_t(n) * 100;
            out.indexCount = 30;
            out.perVertex = &vertex;
            out.perVertexSlots = &slots;
            out.perDraw = &none;
            out.perDrawSlots = &noSlots;
            return Has::Yes;
        }
        WGPUBuffer constantAttribute() const override { return nullptr; }
        const PassShape& mainPass() const override
        {
            static const PassShape shape;
            return shape;
        }
        WGPURenderPassEncoder takePass() override { return nullptr; }
        void givePass() override {}
        void listen(Listener*) override {}
    };

    struct Room
    {
        Door door;
        MaterialTable table;
        ViewTest test;
        std::map<std::uint32_t, Group> groups;
        std::vector<LightNow> lights;
        LampShadows shadows;
        double view[16] = { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -120, 1 }; // the eye at (0, 0, 120), looking down

        explicit Room(std::uint32_t lamps)
            : shadows(door, lamps)
        {
        }
        void light(int id, float x)
        {
            LightNow l;
            l.id = id;
            l.position[0] = x;
            l.position[2] = 200;
            l.radius = 400;
            l.diffuse[0] = l.diffuse[1] = l.diffuse[2] = 1;
            lights.push_back(l);
        }
        void thing(std::uint32_t slot, double x, std::uint64_t shape, float alphaRef = 0)
        {
            MaterialDesc d;
            d.block.alphaRef = alphaRef;
            WorldChanges::Enter e;
            e.handle.slot = slot;
            e.handle.serial = 1;
            e.group.origin[0] = x;
            e.group.origin[2] = 20;
            e.group.flags = Group_CastsLamp;
            e.group.bounds = { { -20, -20, -20 }, { 20, 20, 20 } };
            e.group.sphere = { 0, 0, 0, 35 };
            e.group.parts.resize(1);
            e.group.parts[0].mesh.geometryId = e.group.parts[0].mesh.primitiveId = shape;
            e.group.parts[0].material = table.acquire(d);
            groups[slot] = e.group;
            WorldChanges c;
            c.entered = { e };
            test.apply(c);
            shadows.apply(c, table);
        }
        void frames(int n, bool indoors = true) // as the glue does it
        {
            for (int i = 0; i < n; ++i)
            {
                shadows.group();
                shadows.draw(table, test, [this](std::uint32_t slot) { return groups.count(slot) ? &groups[slot] : nullptr; });
                shadows.pick(lights, view, 0.02, indoors);
                shadows.write(view);
            }
        }
        std::uint64_t maps() const { return shadows.counts().maps; }
    };
    GpuLampShadows block()
    {
        GpuLampShadows b;
        std::memcpy(&b, gWritten.at(gBlock).data(), sizeof b);
        return b;
    }

    void run()
    {
        const int before = alive();
        {
            Room room(2);
            room.light(1, 50);
            room.light(2, 1000);
            room.thing(0, 60, 1);
            room.thing(1, 1000, 2);
            room.thing(2, 80, 3); // always behind the player: not on the card
            room.thing(3, 90, 4, 0.5f); // with holes
            room.door.there = { { 1, true }, { 2, true }, { 4, true } };
            room.frames(5);
            CHECK(!room.shadows.group() && room.shadows.layout() && gSubmits == 0); // the card has not said whether there is room
            CHECK(gTextures.size() == 1 && gTextures[0].width == kLampMapSize && gTextures[0].depthOrArrayLayers == 2);
            answer();
            CHECK(room.shadows.group() && room.shadows.group() == room.shadows.group());
            CHECK(room.shadows.slotOf(1) == -1);
            room.frames(40);
            CHECK(room.shadows.slotOf(1) == 0 && room.shadows.slotOf(2) == 1 && room.shadows.slotOf(7) == -1);
            CHECK(gFirst.empty()); // drawn, but the pipeline has not landed: an empty map
            const std::uint64_t empty = room.maps();
            land();
            room.frames(20);
            CHECK((gFirst == std::vector<std::uint32_t>{ 100, 200 }) && room.maps() == empty + 2);
            CHECK((std::vector<std::uint32_t>(gPasses.end() - 2, gPasses.end()) == std::vector<std::uint32_t>{ 0, 1 })); // each into its own layer
            CHECK(room.shadows.counts().waiting == 1);
            room.frames(60);
            CHECK(block().lamp[0][0] == 1 && block().lamp[1][0] == 1 && block().lamp[2][0] == 0);

            // Nothing moves, one shape is still missing, the player walks and turns: no map is drawn.
            const std::uint64_t still = room.maps();
            const int submits = gSubmits;
            for (int i = 0; i < 200; ++i)
            {
                room.view[12] = i % 50;
                room.frames(1);
            }
            CHECK(room.maps() == still && gSubmits == submits);
            // It comes to the card: that lamp's map, once.
            room.door.there[3] = true;
            gFirst.clear();
            room.frames(100);
            CHECK(room.maps() == still + 1 && (gFirst == std::vector<std::uint32_t>{ 100, 300 }) && gPasses.back() == 0);
            CHECK(room.shadows.counts().waiting == 0 && gSubmits == submits + 1);
            // Something moves at the other lamp: that one's.
            WorldChanges c;
            c.moved.emplace_back();
            c.moved[0].group.slot = 1;
            c.moved[0].group.serial = 1;
            c.moved[0].origin[0] = 1010;
            c.moved[0].rotationScale[0] = c.moved[0].rotationScale[4] = c.moved[0].rotationScale[8] = 1;
            room.test.apply(c);
            room.shadows.apply(c, room.table);
            room.frames(30);
            CHECK(room.maps() == still + 2 && gPasses.back() == 1);
            // Outdoors they fade, and nothing is drawn.
            room.frames(60, false);
            CHECK(room.shadows.slotOf(1) == -1 && block().lamp[0][0] == 0 && room.maps() == still + 2);
            answer();
        }
        CHECK(alive() == before && gScopes == 0);

        // No memory for the maps: small ones that nobody draws, and the group is there all the same.
        gTextures.clear();
        gSubmits = 0;
        {
            Room room(4);
            room.light(1, 50);
            room.thing(0, 60, 1);
            room.door.there[1] = true;
            room.frames(2);
            answer(true);
            room.frames(2);
            CHECK(!room.shadows.group() && gTextures.size() == 2 && gTextures[0].depthOrArrayLayers == 4 && gTextures[1].width == 1);
            answer();
            room.frames(100);
            CHECK(room.shadows.group() && room.shadows.slotOf(1) == -1 && gSubmits == 0 && block().lamp[0][0] == 0);
        }
        CHECK(alive() == before && gScopes == 0);
        // The answer comes after everything has gone.
        {
            Room room(2);
            room.frames(1);
        }
        answer();
        CHECK(alive() == before && gAsked.empty());
    }
}

int main()
{
    run();
    return CHECK_DONE();
}
