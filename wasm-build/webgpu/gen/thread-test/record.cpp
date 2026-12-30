// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// gen/gen_record.cpp whole in a real browser: groups enter, leave, lose their buffers, the pass changes its samples, one group is
// faulty on purpose. Every frame is drawn twice into textures, once by Draws and once plainly (drawIndexed, no bundle), and the
// two pictures must be the same byte for byte. Part material and today's scene are made up here; no picture on the page.
// build-record.sh builds it; record.html is its page; record-fake.cpp is the same without a browser.
#include "../../wg_device.hpp"
#include "../gen_record.hpp"

#include <emscripten.h>
#include <emscripten/html5.h>

#include <cstring>
#include <map>
#include <random>
#include <string>

using namespace omw::gen;
using OmwWgpu::GenAccess;

namespace
{
    constexpr std::uint32_t kSize = 256, kSlots = 64; // 8 x 8 fields, one a group
    constexpr int kFrames = 400;
    WGPUInstance instance;
    WGPUAdapter adapter;
    WGPUDevice device;
    WGPUQueue queue;
    int uncaptured = 0, compared = 0, different = 0, painted = 0, reading = 0;

    void say(const char* k, const std::string& v)
    {
        EM_ASM({ say(UTF8ToString($0), UTF8ToString($1)); }, k, v.c_str());
    }
    WGPUBuffer buffer(std::uint64_t size, WGPUBufferUsage usage, const void* data = nullptr)
    {
        WGPUBufferDescriptor d = WGPU_BUFFER_DESCRIPTOR_INIT;
        d.size = size;
        d.usage = usage | WGPUBufferUsage_CopyDst;
        WGPUBuffer b = wgpuDeviceCreateBuffer(device, &d);
        if (data)
            wgpuQueueWriteBuffer(queue, b, 0, data, size);
        return b;
    }

    // ---- the made-up scene: six shapes, a triangle each, in one vertex and one index buffer
    struct Vertex
    {
        float x, y;
        std::uint8_t colour[4];
    };
    constexpr std::uint32_t kShapes = 6;
    WGPUBuffer vertices = nullptr, indices = nullptr, constant = nullptr, matrices = nullptr;
    std::uint64_t perDrawAt = 0;
    void makeArena()
    {
        std::vector<Vertex> v;
        for (std::uint32_t s = 0; s < kShapes; ++s)
        {
            const float x = 0.02f * float(s % 3), y = 0.05f * float(s / 3);
            const std::uint8_t r = std::uint8_t(40 * s + 40), g = std::uint8_t(255 - 40 * s), b = 128;
            v.push_back({ x, y, { r, g, b, 255 } });
            v.push_back({ x + 0.1f, y, { g, b, r, 255 } });
            v.push_back({ x, y + 0.1f, { b, r, g, 255 } });
        }
        perDrawAt = v.size() * sizeof(Vertex);
        v.push_back({ 0.5f, 0.75f, { 0, 0, 0, 0 } }); // what slot 1 reads: two factors
        vertices = buffer(v.size() * sizeof(Vertex), WGPUBufferUsage_Vertex, v.data());
        std::vector<std::uint32_t> i;
        for (std::uint32_t s = 0; s < kShapes; ++s)
            i.insert(i.end(), { 0u, 1u, 2u });
        indices = buffer(i.size() * 4, WGPUBufferUsage_Index, i.data());
    }

    const char* kCode = R"(
@group(0) @binding(0) var<storage, read> places: array<vec4f>;
@group(1) @binding(0) var<uniform> tint: vec4f;
@group(2) @binding(0) var<uniform> light: vec4f;
struct O { @builtin(position) p: vec4f, @location(0) c: vec4f }
@vertex fn plain(@location(0) p: vec2f, @location(1) c: vec4f, @location(2) k: vec4f, @location(7) n: u32) -> O {
  return O(vec4f(places[n].xy + p, 0.5, 1.0), vec4f(c.rgb + k.rgb, 1.0)); }
@vertex fn factor(@location(0) p: vec2f, @location(1) c: vec4f, @location(3) f: vec2f, @location(7) n: u32) -> O {
  return O(vec4f(places[n].xy + p, 0.5, 1.0), vec4f(c.rgb * f.xyx, 1.0)); }
@fragment fn f(i: O) -> @location(0) vec4f { return i.c * tint * light; })";
    WGPUBindGroupLayout layouts[3];
    WGPURenderPipeline pipelines[2][2]; // [reads slot 1][4 samples]
    WGPUBindGroup frameGroup, passGroups[2], materials[3];

    WGPUBindGroup bind(WGPUBindGroupLayout l, WGPUBuffer b)
    {
        WGPUBindGroupEntry e = WGPU_BIND_GROUP_ENTRY_INIT;
        e.binding = 0;
        e.buffer = b;
        e.size = WGPU_WHOLE_SIZE;
        WGPUBindGroupDescriptor d = WGPU_BIND_GROUP_DESCRIPTOR_INIT;
        d.layout = l;
        d.entryCount = 1;
        d.entries = &e;
        return wgpuDeviceCreateBindGroup(device, &d);
    }

    void makePipelines()
    {
        WGPUShaderSourceWGSL w = WGPU_SHADER_SOURCE_WGSL_INIT;
        w.code = { kCode, WGPU_STRLEN };
        WGPUShaderModuleDescriptor md = WGPU_SHADER_MODULE_DESCRIPTOR_INIT;
        md.nextInChain = &w.chain;
        WGPUShaderModule m = wgpuDeviceCreateShaderModule(device, &md);
        for (int i = 0; i < 3; ++i)
        {
            WGPUBindGroupLayoutEntry e = WGPU_BIND_GROUP_LAYOUT_ENTRY_INIT;
            e.binding = 0;
            e.visibility = i ? WGPUShaderStage_Fragment : WGPUShaderStage_Vertex;
            e.buffer.type = i ? WGPUBufferBindingType_Uniform : WGPUBufferBindingType_ReadOnlyStorage;
            WGPUBindGroupLayoutDescriptor d = WGPU_BIND_GROUP_LAYOUT_DESCRIPTOR_INIT;
            d.entryCount = 1;
            d.entries = &e;
            layouts[i] = wgpuDeviceCreateBindGroupLayout(device, &d);
        }
        WGPUPipelineLayoutDescriptor pl = WGPU_PIPELINE_LAYOUT_DESCRIPTOR_INIT;
        pl.bindGroupLayoutCount = 3;
        pl.bindGroupLayouts = layouts;
        WGPUPipelineLayout layout = wgpuDeviceCreatePipelineLayout(device, &pl);
        const auto attribute = [](WGPUVertexFormat f, std::uint64_t at, std::uint32_t location) {
            WGPUVertexAttribute a = WGPU_VERTEX_ATTRIBUTE_INIT;
            a.format = f;
            a.offset = at;
            a.shaderLocation = location;
            return a;
        };
        const WGPUVertexAttribute perVertex[2] = { attribute(WGPUVertexFormat_Float32x2, 0, 0), attribute(WGPUVertexFormat_Unorm8x4, 8, 1) };
        const WGPUVertexAttribute two = attribute(WGPUVertexFormat_Float32x2, 0, 3), four = attribute(WGPUVertexFormat_Float32x4, 0, 2),
                                  number = attribute(WGPUVertexFormat_Uint32, 0, 7);
        for (int reads = 0; reads < 2; ++reads)
            for (int ms = 0; ms < 2; ++ms)
            {
                WGPUVertexBufferLayout b[4];
                for (WGPUVertexBufferLayout& x : b)
                    x = WGPU_VERTEX_BUFFER_LAYOUT_INIT;
                b[0].arrayStride = sizeof(Vertex);
                b[0].stepMode = WGPUVertexStepMode_Vertex;
                b[0].attributeCount = 2;
                b[0].attributes = perVertex;
                WGPUVertexBufferLayout& extra = b[reads ? 1 : 2]; // the other slot stays without a layout, as part material's do
                extra.arrayStride = reads ? 8 : 16;
                extra.stepMode = WGPUVertexStepMode_Instance;
                extra.attributeCount = 1;
                extra.attributes = reads ? &two : &four;
                b[3].arrayStride = 4;
                b[3].stepMode = WGPUVertexStepMode_Instance;
                b[3].attributeCount = 1;
                b[3].attributes = &number;
                WGPUColorTargetState t = WGPU_COLOR_TARGET_STATE_INIT;
                t.format = WGPUTextureFormat_RGBA8Unorm;
                WGPUFragmentState f = WGPU_FRAGMENT_STATE_INIT;
                f.module = m;
                f.entryPoint = { "f", 1 };
                f.targetCount = 1;
                f.targets = &t;
                WGPUDepthStencilState z = WGPU_DEPTH_STENCIL_STATE_INIT;
                z.format = WGPUTextureFormat_Depth32Float;
                z.depthWriteEnabled = WGPUOptionalBool_True;
                z.depthCompare = WGPUCompareFunction_Always; // so that the order of the draws shows
                WGPURenderPipelineDescriptor d = WGPU_RENDER_PIPELINE_DESCRIPTOR_INIT;
                d.layout = layout;
                d.vertex.module = m;
                d.vertex.entryPoint = { reads ? "factor" : "plain", WGPU_STRLEN };
                d.vertex.bufferCount = 4;
                d.vertex.buffers = b;
                d.primitive.topology = WGPUPrimitiveTopology_TriangleList;
                d.depthStencil = &z;
                d.multisample.count = ms ? 4 : 1;
                d.fragment = &f;
                pipelines[reads][ms] = wgpuDeviceCreateRenderPipeline(device, &d);
            }
        std::vector<float> places(kSlots * 4);
        for (std::uint32_t s = 0; s < kSlots; ++s)
        {
            places[s * 4] = -1.0f + 0.25f * float(s % 8);
            places[s * 4 + 1] = -1.0f + 0.25f * float(s / 8);
        }
        matrices = buffer(places.size() * 4, WGPUBufferUsage_Storage, places.data());
        frameGroup = bind(layouts[0], matrices);
        const float lights[2][4] = { { 1, 1, 1, 1 }, { 0.5f, 1, 1, 1 } }, tints[3][4] = { { 1, 1, 1, 1 }, { 1, 0.5f, 1, 1 }, { 1, 1, 0.25f, 1 } },
                    zero[4] = { 0, 0, 0, 1 };
        for (int i = 0; i < 2; ++i)
            passGroups[i] = bind(layouts[2], buffer(16, WGPUBufferUsage_Uniform, lights[i]));
        for (int i = 0; i < 3; ++i)
            materials[i] = bind(layouts[1], buffer(16, WGPUBufferUsage_Uniform, tints[i]));
        constant = buffer(16, WGPUBufferUsage_Vertex, zero);
    }

    int samplesNow = 0; // index into pipelines
    std::uint64_t faultyShape = 0; // draw() gives the pipeline of the other pass for it
}

WGPUDevice omw::wg::device() { return ::device; }
WGPUQueue omw::wg::queue() { return ::queue; }
WGPUTextureFormat OmwWgpu::wgpuFormat(OmwWgpu::TexFormat f)
{
    return f == OmwWgpu::TexFormat::Undefined ? WGPUTextureFormat_Depth32Float : WGPUTextureFormat_RGBA8Unorm;
}
struct Gpu::Impl
{
};
Gpu::Gpu(GenAccess&, MaterialTable&) {}
Gpu::~Gpu() = default;
Readiness Gpu::pipeline(const MaterialDesc&, const Mesh&) { return Readiness::Ready; }
Readiness Gpu::texture(std::uint64_t) { return Readiness::Ready; }
bool Gpu::draw(const Part& p, DrawBinding& b)
{
    const std::uint32_t s = static_cast<std::uint32_t>(p.mesh.geometryId - 1) % kShapes;
    b.readsPerDraw = s % 2 == 1;
    b.pipeline = pipelines[b.readsPerDraw][faultyShape && p.mesh.geometryId == faultyShape ? 1 - samplesNow : samplesNow];
    b.material = materials[s % 3];
    b.vertices = vertices;
    b.indices = indices;
    b.indexFormat = WGPUIndexFormat_Uint32;
    b.constant = b.readsPerDraw ? nullptr : constant;
    b.perDrawOffset = perDrawAt;
    b.firstIndex = 3 * s;
    b.indexCount = 3;
    b.baseVertex = static_cast<std::int32_t>(3 * s);
    return true;
}

namespace
{
    struct In
    {
        GroupHandle h;
        std::vector<Part> parts;
        bool claimed = false, faulty = false;
    };
    std::map<std::uint32_t, In> in;
    std::mt19937 rnd(5);
    Draws* draws = nullptr;
    GenAccess::PassShape shape;
    std::uint32_t serial = 0;
    int frameNumber = 0, passGroup = 0, never = 0;
    bool masked = false;
    std::vector<GroupHandle> again; // to be told Ready in the next frame
    std::uint64_t drawn = 0;
    int missing = 0, maskedFrames = 0;
    std::uint32_t one(std::uint32_t n) { return static_cast<std::uint32_t>(rnd() % n); }

    WGPUTexture target(std::uint32_t samples, WGPUTextureFormat f)
    {
        WGPUTextureDescriptor d = WGPU_TEXTURE_DESCRIPTOR_INIT;
        d.size = { kSize, kSize, 1 };
        d.sampleCount = samples;
        d.format = f;
        d.usage = WGPUTextureUsage_RenderAttachment | (samples == 1 ? WGPUTextureUsage_CopySrc : WGPUTextureUsage_None);
        return wgpuDeviceCreateTexture(device, &d);
    }

    // One picture into `to` (kSize x kSize x 4 bytes).
    template <class Draw>
    void picture(WGPUCommandEncoder enc, WGPUBuffer to, std::uint64_t at, Draw draw)
    {
        const bool ms = shape.samples > 1;
        WGPUTexture colour = target(1, WGPUTextureFormat_RGBA8Unorm), many = ms ? target(4, WGPUTextureFormat_RGBA8Unorm) : nullptr,
                    depth = target(shape.samples, WGPUTextureFormat_Depth32Float);
        WGPUTextureView v = wgpuTextureCreateView(colour, nullptr), mv = ms ? wgpuTextureCreateView(many, nullptr) : nullptr,
                        dv = wgpuTextureCreateView(depth, nullptr);
        WGPURenderPassColorAttachment a = WGPU_RENDER_PASS_COLOR_ATTACHMENT_INIT;
        a.view = ms ? mv : v;
        a.resolveTarget = ms ? v : nullptr;
        a.loadOp = WGPULoadOp_Clear;
        a.storeOp = WGPUStoreOp_Store;
        WGPURenderPassDepthStencilAttachment z = WGPU_RENDER_PASS_DEPTH_STENCIL_ATTACHMENT_INIT;
        z.view = dv;
        z.depthLoadOp = WGPULoadOp_Clear;
        z.depthStoreOp = WGPUStoreOp_Store;
        z.depthClearValue = 1;
        WGPURenderPassDescriptor d = WGPU_RENDER_PASS_DESCRIPTOR_INIT;
        d.colorAttachmentCount = 1;
        d.colorAttachments = &a;
        d.depthStencilAttachment = &z;
        WGPURenderPassEncoder p = wgpuCommandEncoderBeginRenderPass(enc, &d);
        draw(p);
        wgpuRenderPassEncoderEnd(p);
        wgpuRenderPassEncoderRelease(p);
        WGPUTexelCopyTextureInfo from = WGPU_TEXEL_COPY_TEXTURE_INFO_INIT;
        from.texture = colour;
        WGPUTexelCopyBufferInfo b = WGPU_TEXEL_COPY_BUFFER_INFO_INIT;
        b.buffer = to;
        b.layout.offset = at;
        b.layout.bytesPerRow = kSize * 4;
        b.layout.rowsPerImage = kSize;
        const WGPUExtent3D size = { kSize, kSize, 1 };
        wgpuCommandEncoderCopyTextureToBuffer(enc, &from, &b, &size);
        for (WGPUTextureView x : { v, mv, dv })
            if (x)
                wgpuTextureViewRelease(x);
        for (WGPUTexture x : { colour, many, depth })
            if (x)
                wgpuTextureRelease(x);
    }

    void finish()
    {
        const Draws::Counts& c = draws->counts();
        const bool good = compared == kFrames && different == 0 && uncaptured == 0 && missing == 0 && never > 0 && drawn > kFrames
            && painted > kFrames / 2 && maskedFrames < kFrames / 3;
        say("pictures", std::to_string(compared) + " compared, " + std::to_string(different) + " different, " + std::to_string(painted) + " with something in them");
        say("draws", std::to_string(drawn) + " in all, " + std::to_string(missing) + " missing, " + std::to_string(never) + " faulty groups found, "
                + std::to_string(maskedFrames) + " frames left to the old path, " + std::to_string(uncaptured) + " errors that reached the page");
        say("last step", std::to_string(c.plan.recorded) + " of " + std::to_string(c.plan.groups) + " groups recorded");
        say("end", good ? "done" : "WRONG");
    }

    bool tick(double, void*)
    {
        if (frameNumber >= kFrames)
        {
            if (reading)
                return true;
            finish();
            return false;
        }
        const int f = frameNumber++;
        WorldChanges c;
        for (int k = 0, n = f == 0 ? 40 : one(5) == 0 ? 2 : 0; k < n; ++k)
        {
            const std::uint32_t slot = one(kSlots);
            if (std::any_of(c.entered.begin(), c.entered.end(), [&](const auto& e) { return e.handle.slot == slot; }))
                continue;
            if (in.count(slot))
                c.left.push_back(in[slot].h);
            In& g = in[slot] = In();
            g.h.slot = slot;
            g.h.serial = ++serial;
            g.faulty = f > 0 && one(10) == 0;
            for (std::uint32_t p = 0, parts = 1 + one(5); p < parts; ++p)
            {
                g.parts.emplace_back();
                g.parts.back().mesh.geometryId = 1 + one(kShapes) + (g.faulty ? 1000 * kShapes : 0);
            }
            c.entered.emplace_back();
            c.entered.back().handle = g.h;
            c.entered.back().group.parts = g.parts;
        }
        draws->apply(c);
        std::vector<Answer> out;
        for (const GroupHandle& h : again) // all of it is on the card: Ready, a frame after it came or was taken back
        {
            Answer a;
            a.group = h;
            a.state = Readiness::Ready;
            out.push_back(a);
        }
        draws->material(out);
        again.clear();
        for (const WorldChanges::Enter& e : c.entered)
            again.push_back(e.handle);
        faultyShape = 0;
        for (const auto& [slot, g] : in)
            if (g.faulty)
                faultyShape = g.parts[0].mesh.geometryId;
        draws->step(frameGroup, passGroups[passGroup], 0.5, out);
        for (const Answer& a : out)
            if (in.count(a.group.slot) && in[a.group.slot].h == a.group)
            {
                in[a.group.slot].claimed = a.state == Readiness::Ready;
                never += a.state == Readiness::Never;
            }
        if (one(60) == 0) // another pass from this frame on
        {
            ++shape.serial;
            shape.samples = shape.samples == 1 ? 4 : 1;
            samplesNow = shape.samples == 4;
            masked = true;
        }
        else if (masked && draws->readyFor(shape))
            masked = false;
        maskedFrames += masked;

        GroupsInView view;
        std::vector<PartInView> parts;
        if (!masked)
            for (const auto& [slot, g] : in)
                if (g.claimed && one(4) != 0)
                {
                    const std::size_t before = parts.size();
                    for (std::uint32_t p = 0; p < g.parts.size(); ++p)
                        if (one(4) != 0)
                            parts.push_back({ slot, p });
                    if (parts.size() != before)
                        view.slots.push_back(slot);
                }

        const std::uint64_t bytes = kSize * kSize * 4;
        WGPUBufferDescriptor bd = WGPU_BUFFER_DESCRIPTOR_INIT;
        bd.size = 2 * bytes;
        bd.usage = WGPUBufferUsage_MapRead | WGPUBufferUsage_CopyDst;
        WGPUBuffer back = wgpuDeviceCreateBuffer(device, &bd);
        WGPUCommandEncoder enc = wgpuDeviceCreateCommandEncoder(device, nullptr);
        picture(enc, back, 0, [&](WGPURenderPassEncoder p) { draws->run(p, shape, view, parts); });
        missing += static_cast<int>(draws->counts().missing);
        drawn += draws->counts().draws;
        picture(enc, back, bytes, [&](WGPURenderPassEncoder p) {
            std::vector<std::uint32_t> count(kSlots), order;
            for (std::uint32_t i = 0; i < kSlots; ++i)
                count[i] = i;
            static WGPUBuffer numbers = buffer(kSlots * 4, WGPUBufferUsage_Vertex, count.data());
            wgpuRenderPassEncoderSetBindGroup(p, 0, frameGroup, 0, nullptr);
            wgpuRenderPassEncoderSetBindGroup(p, 2, passGroups[passGroup], 0, nullptr);
            wgpuRenderPassEncoderSetVertexBuffer(p, 0, vertices, 0, WGPU_WHOLE_SIZE);
            wgpuRenderPassEncoderSetVertexBuffer(p, 1, vertices, perDrawAt, WGPU_WHOLE_SIZE);
            wgpuRenderPassEncoderSetVertexBuffer(p, 2, constant, 0, 16);
            wgpuRenderPassEncoderSetIndexBuffer(p, indices, WGPUIndexFormat_Uint32, 0, WGPU_WHOLE_SIZE);
            for (const std::uint32_t slot : view.slots)
            {
                const In& g = in[slot];
                std::vector<std::uint64_t> kinds;
                for (const Part& part : g.parts)
                    kinds.push_back((part.mesh.geometryId - 1) % kShapes % 2);
                drawOrder(kinds, order);
                for (const std::uint32_t k : order)
                {
                    if (std::find(parts.begin(), parts.end(), PartInView{ slot, k }) == parts.end())
                        continue;
                    const std::uint32_t s = static_cast<std::uint32_t>(g.parts[k].mesh.geometryId - 1) % kShapes;
                    wgpuRenderPassEncoderSetPipeline(p, pipelines[s % 2][samplesNow]);
                    wgpuRenderPassEncoderSetBindGroup(p, 1, materials[s % 3], 0, nullptr);
                    wgpuRenderPassEncoderSetVertexBuffer(p, 3, numbers, 4 * slot, 4);
                    wgpuRenderPassEncoderDrawIndexed(p, 3, 1, 3 * s, static_cast<std::int32_t>(3 * s), 0);
                }
            }
        });
        // While the frame is drawn: an arena gets another buffer, or a group loses something.
        WGPUBuffer dying[2] = {};
        if (one(40) == 0)
        {
            dying[0] = vertices;
            dying[1] = indices;
            makeArena();
            draws->voidedAll();
        }
        if (!in.empty() && one(5) == 0)
        {
            Answer lost;
            lost.group = std::next(in.begin(), one(static_cast<std::uint32_t>(in.size())))->second.h;
            again.push_back(lost.group);
            draws->material({ lost });
        }
        WGPUCommandBuffer cmd = wgpuCommandEncoderFinish(enc, nullptr);
        wgpuQueueSubmit(queue, 1, &cmd);
        wgpuCommandBufferRelease(cmd);
        wgpuCommandEncoderRelease(enc);
        for (WGPUBuffer b : dying)
            if (b)
            {
                wgpuBufferDestroy(b);
                wgpuBufferRelease(b);
            }
        if (one(50) == 0)
            passGroup = 1 - passGroup;

        ++reading;
        WGPUBufferMapCallbackInfo m = WGPU_BUFFER_MAP_CALLBACK_INFO_INIT;
        m.mode = WGPUCallbackMode_AllowSpontaneous;
        m.userdata1 = back;
        m.callback = [](WGPUMapAsyncStatus s, WGPUStringView, void* u, void*) {
            WGPUBuffer b = static_cast<WGPUBuffer>(u);
            const std::size_t n = kSize * kSize * 4;
            std::vector<unsigned char> px(2 * n);
            if (s == WGPUMapAsyncStatus_Success && wgpuBufferReadMappedRange(b, 0, px.data(), 2 * n) == WGPUStatus_Success)
            {
                ++compared;
                different += std::memcmp(px.data(), px.data() + n, n) != 0;
                painted += std::any_of(px.begin(), px.end(), [](unsigned char x) { return x != 0; });
            }
            wgpuBufferDestroy(b);
            wgpuBufferRelease(b);
            --reading;
        };
        wgpuBufferMapAsync(back, WGPUMapMode_Read, 0, 2 * bytes, m);
        return true;
    }

    void begin()
    {
        queue = wgpuDeviceGetQueue(device);
        makePipelines();
        makeArena();
        shape.colorCount = 1;
        shape.colors[0] = OmwWgpu::TexFormat::RGBA8Unorm;
        shape.depth = OmwWgpu::TexFormat::Undefined; // Depth32Float, in this file's wgpuFormat()
        shape.serial = 1;
        static MaterialTable table;
        alignas(16) static unsigned char door[sizeof(GenAccess)]; // never looked at
        static Gpu gpu(*reinterpret_cast<GenAccess*>(door), table);
        draws = new Draws(gpu);
        emscripten_request_animation_frame_loop(tick, nullptr);
    }
}

int main()
{
    instance = wgpuCreateInstance(nullptr);
    WGPURequestAdapterOptions o = WGPU_REQUEST_ADAPTER_OPTIONS_INIT;
    o.forceFallbackAdapter = EM_ASM_INT({ return /[?&]soft=1/.test(location.search) ? 1 : 0; });
    WGPURequestAdapterCallbackInfo a = WGPU_REQUEST_ADAPTER_CALLBACK_INFO_INIT;
    a.mode = WGPUCallbackMode_AllowSpontaneous;
    a.callback = [](WGPURequestAdapterStatus s, WGPUAdapter ad, WGPUStringView, void*, void*) {
        if (s != WGPURequestAdapterStatus_Success)
            return say("end", "no adapter");
        adapter = ad;
        WGPUDeviceDescriptor d = WGPU_DEVICE_DESCRIPTOR_INIT;
        d.uncapturedErrorCallbackInfo.callback = [](const WGPUDevice*, WGPUErrorType, WGPUStringView m, void*, void*) {
            if (++uncaptured <= 3)
                say("error", std::string(m.data ? m.data : "", m.data ? (m.length == WGPU_STRLEN ? std::strlen(m.data) : m.length) : 0).substr(0, 300));
        };
        WGPURequestDeviceCallbackInfo c = WGPU_REQUEST_DEVICE_CALLBACK_INFO_INIT;
        c.mode = WGPUCallbackMode_AllowSpontaneous;
        c.callback = [](WGPURequestDeviceStatus s2, WGPUDevice dev, WGPUStringView, void*, void*) {
            if (s2 != WGPURequestDeviceStatus_Success)
                return say("end", "no device");
            device = dev;
            begin();
        };
        wgpuAdapterRequestDevice(adapter, &d, c);
    };
    wgpuInstanceRequestAdapter(instance, &o, a);
}
