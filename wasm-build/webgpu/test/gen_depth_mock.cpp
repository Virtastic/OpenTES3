// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2576: host test of gen/gen_depth_gpu.cpp against a played webgpu.h: what is drawn with which matrix, when a pipeline is made and let go,
// and that every handle is given back as often as it was taken. It says nothing about whether a card accepts it. Not named *_test.cpp
// because it needs webgpu.h: server/test/webgpu-gensun.test.ts compiles it when OMW_WEBGPU_INCLUDE names the folder.
#include "../scene_logic.cpp"

#include "../gen/gen_depth_gpu.cpp"
#include "check.hpp"

#include <cstring>
#include <map>

namespace
{
    std::map<const void*, int> gRefs;
    std::uintptr_t gNext = 0x1000;
    int gScopes = 0;
    bool gDevice = true;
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

    struct Async
    {
        WGPUCreateRenderPipelineAsyncCallbackInfo cb;
        std::uint64_t stride, offset;
        WGPUIndexFormat strip;
        std::uint32_t samples;
        int bias;
        float slope;
        double test; // -1: no fragment stage
        std::string entry;
    };
    std::vector<Async> gAsync;
    void land(bool good = true)
    {
        const Async a = gAsync.front();
        gAsync.erase(gAsync.begin());
        WGPUStringView why = {};
        why.data = "no";
        why.length = 2;
        a.cb.callback(good ? WGPUCreatePipelineAsyncStatus_Success : WGPUCreatePipelineAsyncStatus_ValidationError,
            good ? make<WGPURenderPipeline>() : nullptr, why, a.cb.userdata1, a.cb.userdata2);
    }
    std::map<const void*, std::vector<unsigned char>> gWritten;
    WGPUBuffer gBound = nullptr; // the buffer of the newest bind group

    // The encoder: what is bound, and a line for each draw.
    struct Drawn
    {
        WGPURenderPipeline pipeline;
        WGPUBindGroup material;
        WGPUBuffer vertices, indices;
        WGPUIndexFormat format;
        std::uint32_t count, instances, first, place;
        std::int32_t base;
    };
    Drawn gNow = {};
    std::vector<Drawn> gDrawn;
    int gBinds = 0;
    bool gGroup = false;
    void encoder()
    {
        gNow = Drawn();
        gDrawn.clear();
        gBinds = 0;
        gGroup = false;
    }
}

extern "C"
{
    void wgpuDevicePushErrorScope(WGPUDevice, WGPUErrorFilter) { ++gScopes; }
    WGPUFuture wgpuDevicePopErrorScope(WGPUDevice, WGPUPopErrorScopeCallbackInfo cb)
    {
        --gScopes;
        cb.callback(WGPUPopErrorScopeStatus_Success, WGPUErrorType_NoError, WGPUStringView{}, cb.userdata1, cb.userdata2);
        return {};
    }
    WGPUShaderModule wgpuDeviceCreateShaderModule(WGPUDevice, const WGPUShaderModuleDescriptor* d)
    {
        const auto* w = reinterpret_cast<const WGPUShaderSourceWGSL*>(d->nextInChain);
        const std::string text(w->code.data, w->code.length);
        CHECK(text == omw::gen::kDepthWgsl || text == omw::gen::kTestedDepthWgsl);
        return make<WGPUShaderModule>();
    }
    WGPUBindGroupLayout wgpuDeviceCreateBindGroupLayout(WGPUDevice, const WGPUBindGroupLayoutDescriptor* d)
    {
        CHECK(d->entryCount == 1 && d->entries[0].buffer.type == WGPUBufferBindingType_ReadOnlyStorage);
        return make<WGPUBindGroupLayout>();
    }
    WGPUPipelineLayout wgpuDeviceCreatePipelineLayout(WGPUDevice, const WGPUPipelineLayoutDescriptor*) { return make<WGPUPipelineLayout>(); }
    WGPUBuffer wgpuDeviceCreateBuffer(WGPUDevice, const WGPUBufferDescriptor* d)
    {
        const WGPUBuffer b = make<WGPUBuffer>();
        gWritten[b].resize(d->size);
        return b;
    }
    void wgpuQueueWriteBuffer(WGPUQueue, WGPUBuffer b, uint64_t at, const void* data, size_t size)
    {
        CHECK(at % 4 == 0 && size % 4 == 0 && at + size <= gWritten.at(b).size());
        std::memcpy(gWritten[b].data() + at, data, size);
    }
    WGPUBindGroup wgpuDeviceCreateBindGroup(WGPUDevice, const WGPUBindGroupDescriptor* d)
    {
        CHECK(d->entryCount == 1 && d->entries[0].size == gWritten.at(d->entries[0].buffer).size());
        gBound = d->entries[0].buffer;
        return make<WGPUBindGroup>();
    }
    WGPUFuture wgpuDeviceCreateRenderPipelineAsync(WGPUDevice, const WGPURenderPipelineDescriptor* d, WGPUCreateRenderPipelineAsyncCallbackInfo cb)
    {
        const std::string entry(d->vertex.entryPoint.data, d->vertex.entryPoint.length);
        CHECK(d->vertex.bufferCount == 1 && d->vertex.buffers[0].attributeCount == (!d->fragment ? 1u : entry == "coloured" ? 3u : 2u));
        CHECK(!d->fragment || (d->fragment->targetCount == 0 && d->fragment->constantCount == 1 && d->fragment->module == d->vertex.module));
        CHECK(d->primitive.cullMode == WGPUCullMode_None && d->depthStencil->depthWriteEnabled == WGPUOptionalBool_True);
        gAsync.push_back({ cb, d->vertex.buffers[0].arrayStride, d->vertex.buffers[0].attributes[0].offset, d->primitive.stripIndexFormat,
            d->multisample.count, d->depthStencil->depthBias, d->depthStencil->depthBiasSlopeScale,
            d->fragment ? d->fragment->constants[0].value : -1, entry });
        return {};
    }
    void wgpuRenderPassEncoderSetBindGroup(WGPURenderPassEncoder, uint32_t at, WGPUBindGroup g, size_t, const uint32_t*)
    {
        CHECK(at < 2 && g);
        at == 0 ? void(gGroup = true) : void(gNow.material = g);
    }
    void wgpuRenderPassEncoderSetPipeline(WGPURenderPassEncoder, WGPURenderPipeline p) { gNow.pipeline = p, ++gBinds; }
    void wgpuRenderPassEncoderSetVertexBuffer(WGPURenderPassEncoder, uint32_t at, WGPUBuffer b, uint64_t offset, uint64_t)
    {
        CHECK(at == 0 && offset == 0);
        gNow.vertices = b, ++gBinds;
    }
    void wgpuRenderPassEncoderSetIndexBuffer(WGPURenderPassEncoder, WGPUBuffer b, WGPUIndexFormat f, uint64_t, uint64_t)
    {
        gNow.indices = b, gNow.format = f, ++gBinds;
    }
    void wgpuRenderPassEncoderDrawIndexed(WGPURenderPassEncoder, uint32_t count, uint32_t instances, uint32_t first, int32_t base, uint32_t place)
    {
        CHECK(gGroup && gNow.pipeline && gNow.vertices && gNow.indices);
        gNow.count = count, gNow.instances = instances, gNow.first = first, gNow.base = base, gNow.place = place;
        gDrawn.push_back(gNow);
    }
    void wgpuRenderPipelineRelease(WGPURenderPipeline h) { unref(h); }
    void wgpuBindGroupRelease(WGPUBindGroup h) { unref(h); }
    void wgpuBufferRelease(WGPUBuffer h) { unref(h); }
    void wgpuPipelineLayoutRelease(WGPUPipelineLayout h) { unref(h); }
    void wgpuBindGroupLayoutRelease(WGPUBindGroupLayout h) { unref(h); }
    void wgpuShaderModuleRelease(WGPUShaderModule h) { unref(h); }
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

    // Shapes by their number: 1 to 3 lie in one pair of buffers, 4 is a strip in others.
    struct Door final : GenAccess
    {
        std::vector<VertexAttributeDesc> vertex, none;
        std::vector<std::pair<VertexSlot, std::uint32_t>> slots, noSlots;
        std::map<std::uintptr_t, MeshPlace> places;
        Door()
        {
            vertex = { { 0, VertexFormat::Float32x3, PerVertexBuffer, 12, 32 } };
            slots = { { VertexSlot::Position, 0 } };
            for (std::uint32_t i = 1; i <= 4; ++i)
            {
                MeshPlace p;
                p.vertices = i == 4 ? make<WGPUBuffer>() : i == 1 ? make<WGPUBuffer>() : places[1].vertices;
                p.indices = i == 4 ? make<WGPUBuffer>() : i == 1 ? make<WGPUBuffer>() : places[1].indices;
                p.firstIndex = i * 100;
                p.indexCount = 30 * i;
                p.baseVertex = std::int32_t(i) * 7;
                p.topology = i == 4 ? Topology::TriangleStrip : Topology::TriangleList;
                p.perVertex = &vertex;
                p.perVertexSlots = &slots;
                p.perDraw = &none;
                p.perDrawSlots = &noSlots;
                places[i] = p;
            }
        }
        Has texture(const void*, WGPUTextureView&) override
        {
            CHECK(false); // a solid shadow asks for none
            return Has::No;
        }
        WGPUSampler sampler(const SamplerDesc&) override { return nullptr; }
        void passMap(const TextureSource*, TextureDim, TextureSample, std::string_view, WGPUTextureView&, WGPUSampler&) override {}
        Has mesh(const void* id, std::uint64_t, const void*, std::uint32_t, MeshPlace& out) override
        {
            const auto it = places.find(reinterpret_cast<std::uintptr_t>(id));
            if (it == places.end())
                return Has::No;
            out = it->second;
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

    Mesh mesh(std::uint64_t id)
    {
        Mesh m;
        m.geometryId = m.primitiveId = id;
        m.bounds = { { -1, -1, -1 }, { 1, 1, 1 } };
        return m;
    }

    void run()
    {
        Door door;
        const int before = alive();
        const WGPURenderPassEncoder pass = reinterpret_cast<WGPURenderPassEncoder>(24);
        {
            DepthGpu gpu(door);
            MaterialDesc solid, ground;
            ground.state = kStateGround;
            CHECK(gpu.pipeline(solid, mesh(1)) == Readiness::Waiting && gAsync.empty()); // no map was seen yet
            CHECK(gpu.pipeline(ground, mesh(1)) == Readiness::Ready && gAsync.empty()); // the old path casts it
            DepthShape shape;
            shape.depth = TexFormat::Depth32Float;
            shape.offsetFactor = 1.1f;
            shape.offsetUnits = 4;
            CHECK(gpu.shape(shape) && !gpu.shape(shape));
            CHECK(gpu.pipeline(solid, mesh(1)) == Readiness::Waiting && gAsync.size() == 1);
            CHECK(gpu.pipeline(solid, mesh(2)) == Readiness::Waiting && gAsync.size() == 1); // the same one
            CHECK(gpu.pipeline(solid, mesh(4)) == Readiness::Waiting && gAsync.size() == 2);
            CHECK(gpu.pipeline(solid, mesh(9)) == Readiness::Waiting && gAsync.size() == 2); // not on the card
            CHECK(gAsync[0].stride == 32 && gAsync[0].offset == 12 && gAsync[0].samples == 1 && gAsync[0].strip == WGPUIndexFormat_Undefined);
            CHECK(gAsync[0].bias == 4 && gAsync[0].slope == 1.1f && gAsync[1].strip == WGPUIndexFormat_Uint16);
            land();
            CHECK(gpu.pipeline(solid, mesh(2)) == Readiness::Ready && gpu.pipeline(solid, mesh(4)) == Readiness::Waiting);

            // two groups in two maps
            std::map<std::uint32_t, Group> groups;
            WorldChanges c;
            for (std::uint32_t slot : { 10u, 20u })
            {
                Group g;
                g.origin[0] = slot;
                for (std::uint64_t id : slot == 10 ? std::vector<std::uint64_t>{ 1, 4, 2 } : std::vector<std::uint64_t>{ 3 })
                {
                    g.parts.emplace_back();
                    g.parts.back().mesh = mesh(id);
                }
                groups[slot] = g;
                c.entered.emplace_back();
                c.entered.back().handle.slot = slot;
                c.entered.back().group = g;
            }
            ViewTest test;
            test.apply(c);
            const auto groupAt = [&](std::uint32_t slot) { return groups.count(slot) ? &groups[slot] : nullptr; };
            const double one[16] = { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 };
            DepthViews views;
            views.newFrame();
            views.add(one, { { 10, 0 }, { 10, 1 }, { 10, 2 }, { 20, 0 } }, test);
            views.add(one, { { 20, 0 } }, test);
            DepthGpu::Counts counts;
            gpu.write(views);
            encoder();
            gpu.run(pass, views, 0, groupAt, counts);
            CHECK(gDrawn.size() == 3 && counts.draws == 3 && counts.missing == 1); // the strip's pipeline has not landed
            land();
            counts = DepthGpu::Counts();
            encoder();
            gpu.run(pass, views, 0, groupAt, counts);
            CHECK(gDrawn.size() == 4 && counts.missing == 0 && counts.triangles == 10 + 20 + 30 + 118);
            CHECK(gBinds == 6); // two sorts of shapes: a pipeline and two buffers each, however many there are
            const auto whereOf = [&](const Drawn& d) {
                float m[16];
                std::memcpy(m, gWritten.at(gBound).data() + d.place * sizeof m, sizeof m);
                return m[12];
            };
            for (const Drawn& d : gDrawn)
            {
                CHECK(d.instances == 1 && d.first % 100 == 0 && d.count == d.first / 100 * 30 && d.base == std::int32_t(d.first / 100 * 7));
                CHECK(whereOf(d) == (d.first == 300 ? 20.f : 10.f)); // at its own group's place
            }
            counts = DepthGpu::Counts();
            encoder();
            gpu.run(pass, views, 1, groupAt, counts);
            CHECK(gDrawn.size() == 1 && gDrawn[0].first == 300 && whereOf(gDrawn[0]) == 20.f);
            groups.erase(20);
            door.places.erase(1);
            counts = DepthGpu::Counts();
            encoder();
            gpu.run(pass, views, 0, groupAt, counts);
            CHECK(gDrawn.size() == 2 && counts.missing == 2); // a group that left, a shape that went

            // more groups than there is room for: another buffer, another bind group, the first ones let go
            const WGPUBuffer first = gBound;
            views.newFrame();
            std::vector<PartInView> many;
            for (int i = 0; i < 1500; ++i)
                many.push_back({ i % 2 ? 10u : 20u, 0 });
            views.add(one, many, test);
            gpu.write(views);
            CHECK(gBound != first && gRefs[first] == 0 && gWritten[gBound].size() >= 1500 * 64);

            // another pass: every pipeline is made again, and one that lands late is let go
            shape.offsetUnits = 8;
            CHECK(gpu.pipeline(solid, mesh(2)) == Readiness::Ready && gpu.shape(shape));
            CHECK(gpu.pipeline(solid, mesh(2)) == Readiness::Waiting && gAsync.size() == 1);
            shape.offsetUnits = 9;
            gpu.shape(shape);
            CHECK(gpu.pipeline(solid, mesh(2)) == Readiness::Waiting && gAsync.size() == 2);
            const int held = alive();
            land();
            CHECK(alive() == held && gpu.pipeline(solid, mesh(2)) == Readiness::Waiting);
            land(false);
            CHECK(gpu.pipeline(solid, mesh(2)) == Readiness::Never); // the card refused it: the old path has it
        }
        CHECK(alive() == before && gScopes == 0);

        // one that lands after everything has gone
        {
            DepthGpu gpu(door);
            DepthShape shape;
            shape.depth = TexFormat::Depth32Float;
            gpu.shape(shape);
            gpu.pipeline(MaterialDesc(), mesh(2));
            gDevice = false;
            DepthShape other = shape;
            other.samples = 4;
            gpu.shape(other);
            CHECK(gpu.pipeline(MaterialDesc(), mesh(2)) == Readiness::Waiting && gAsync.size() == 1);
            gDevice = true;
        }
        land();
        CHECK(alive() == before);
    }
}

namespace
{
    // Leaves: the picture's bind group for their material, their own comparison, and nothing of it for solids.
    void leaves()
    {
        Door door;
        door.vertex = { { 0, VertexFormat::Float32x3, PerVertexBuffer, 0, 32 }, { 1, VertexFormat::Float32x2, PerVertexBuffer, 12, 32 },
            { 2, VertexFormat::Unorm8x4, PerVertexBuffer, 20, 32 } };
        door.slots = { { VertexSlot::Position, 0 }, { VertexSlot::TexCoord, 0 }, { VertexSlot::Color, 0 } };
        MaterialTable table;
        MaterialDesc solid, leaf, painted;
        leaf.state = *cutOutState(0, 0x0204);
        painted.state = *cutOutState(0, 0x0206);
        painted.block.colorMode = 2;
        const MaterialHandle hs = table.acquire(solid), hl = table.acquire(leaf), hp = table.acquire(painted);
        const WGPUBindGroupLayout layout = make<WGPUBindGroupLayout>();
        std::map<std::uint32_t, WGPUBindGroup> groups = { { hl.slot, make<WGPUBindGroup>() }, { hp.slot, make<WGPUBindGroup>() } };
        const int before = alive();
        {
            DepthGpu alone(door);
            CHECK(alone.pipeline(leaf, mesh(1)) == Readiness::Never && alone.pipeline(solid, mesh(1)) == Readiness::Waiting);
            SurfaceGroups surfaces;
            surfaces.layout = [&] { return layout; };
            surfaces.group = [&](MaterialHandle h) { return groups.count(h.slot) ? groups[h.slot] : nullptr; };
            surfaces.desc = [&](MaterialHandle h) { return table.get(h); };
            DepthGpu gpu(door, surfaces);
            DepthShape shape;
            shape.depth = TexFormat::Depth32Float;
            gpu.shape(shape);
            CHECK(gpu.pipeline(solid, mesh(1)) == Readiness::Waiting && gpu.pipeline(leaf, mesh(1)) == Readiness::Waiting);
            CHECK(gpu.pipeline(painted, mesh(2)) == Readiness::Waiting && gAsync.size() == 3);
            CHECK(gAsync[0].test == -1 && gAsync[1].test == 0x0204 && gAsync[1].entry == "main" && gAsync[2].test == 0x0206 && gAsync[2].entry == "coloured");
            while (!gAsync.empty())
                land();
            WorldChanges c;
            c.entered.emplace_back();
            c.entered[0].handle.slot = 1;
            Group& g = c.entered[0].group;
            g.parts.resize(4);
            const std::pair<MaterialHandle, std::uint64_t> parts[] = { { hl, 1 }, { hs, 2 }, { hp, 3 }, { hl, 3 } };
            for (std::size_t i = 0; i < 4; ++i)
                g.parts[i].material = parts[i].first, g.parts[i].mesh = mesh(parts[i].second);
            ViewTest test;
            test.apply(c);
            const double one[16] = { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 };
            DepthViews views;
            views.newFrame();
            views.add(one, { { 1, 0 }, { 1, 1 }, { 1, 2 }, { 1, 3 } }, test);
            gpu.write(views);
            DepthGpu::Counts counts;
            encoder();
            gpu.run(reinterpret_cast<WGPURenderPassEncoder>(24), views, 0, [&](std::uint32_t) { return &g; }, counts);
            CHECK(gDrawn.size() == 4 && counts.missing == 0);
            int leavesSeen = 0;
            for (const Drawn& d : gDrawn)
                for (const auto& [slot, group] : groups)
                    leavesSeen += d.material == group;
            CHECK(leavesSeen >= 3); // a solid may come after them with their group still bound: its pipeline does not look
            groups.erase(hp.slot); // its texture went
            counts = DepthGpu::Counts();
            encoder();
            gpu.run(reinterpret_cast<WGPURenderPassEncoder>(24), views, 0, [&](std::uint32_t) { return &g; }, counts);
            CHECK(gDrawn.size() == 3 && counts.missing == 1);
        }
        CHECK(alive() == before && gScopes == 0);
    }
}

int main()
{
    run();
    leaves();
    return CHECK_DONE();
}
