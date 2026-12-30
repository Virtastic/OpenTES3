// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_depth_gpu.hpp. Host test, with a webgpu.h whose calls are played: test/gen_depth_mock.cpp. Never run in the engine yet.
#include "gen_depth_gpu.hpp"

#include "../wg_device.hpp"

#include <cstdio>
#include <string>

namespace omw::gen
{
    namespace depth_impl
    {
        constexpr std::uint64_t kFirstRoom = 1024; // groups in all maps of a frame; 64 KB

        inline WGPUStringView sv(std::string_view s)
        {
            WGPUStringView v;
            v.data = s.data();
            v.length = s.size();
            return v;
        }
        inline void say(WGPUStringView m)
        {
            static int told = 0;
            if (m.data && ++told <= 5)
                std::printf("[gpu] wgen: a shadow stays on the old path: %.*s\n",
                    static_cast<int>(m.length == WGPU_STRLEN ? std::char_traits<char>::length(m.data) : m.length), m.data);
        }
        // An error caught here never reaches the page, which would send the tab to WebGL2.
        class Scope
        {
        public:
            Scope() { wgpuDevicePushErrorScope(omw::wg::device(), WGPUErrorFilter_Validation); }
            ~Scope()
            {
                WGPUPopErrorScopeCallbackInfo cb = WGPU_POP_ERROR_SCOPE_CALLBACK_INFO_INIT;
                cb.mode = WGPUCallbackMode_AllowSpontaneous;
                cb.callback = [](WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView message, void*, void*) {
                    if (status == WGPUPopErrorScopeStatus_Success && type != WGPUErrorType_NoError)
                        say(message);
                };
                wgpuDevicePopErrorScope(omw::wg::device(), cb);
            }
            Scope(const Scope&) = delete;
            Scope& operator=(const Scope&) = delete;
        };

        inline WGPUShaderModule moduleOf(std::string_view text)
        {
            WGPUShaderSourceWGSL wgsl = {};
            wgsl.chain.sType = WGPUSType_ShaderSourceWGSL;
            wgsl.code = sv(text);
            WGPUShaderModuleDescriptor m = {};
            m.nextInChain = &wgsl.chain;
            m.label = sv("wgen depth");
            return wgpuDeviceCreateShaderModule(omw::wg::device(), &m);
        }
        inline WGPUPipelineLayout layoutOf(const WGPUBindGroupLayout* groups, std::size_t count)
        {
            WGPUPipelineLayoutDescriptor p = {};
            p.label = sv("wgen depth");
            p.bindGroupLayoutCount = count;
            p.bindGroupLayouts = groups;
            return wgpuDeviceCreatePipelineLayout(omw::wg::device(), &p);
        }
    }
    using namespace depth_impl;

    DepthGpu::Pipe::~Pipe()
    {
        if (pipeline)
            wgpuRenderPipelineRelease(pipeline);
    }

    DepthGpu::~DepthGpu()
    {
        // Released, not destroyed: a recorded frame may still name them.
        if (mGroup)
            wgpuBindGroupRelease(mGroup);
        if (mPlaces)
            wgpuBufferRelease(mPlaces);
        for (WGPUPipelineLayout l : { mLayout, mTestedLayout })
            if (l)
                wgpuPipelineLayoutRelease(l);
        if (mGroupLayout)
            wgpuBindGroupLayoutRelease(mGroupLayout);
        for (WGPUShaderModule m : { mModule, mTestedModule })
            if (m)
                wgpuShaderModuleRelease(m);
    }

    void DepthGpu::deviceLost()
    {
        for (auto& [key, p] : mPipes)
            p->pipeline = nullptr;
        mPipes.clear();
        mModule = mTestedModule = nullptr;
        mGroupLayout = nullptr;
        mLayout = mTestedLayout = nullptr;
        mPlaces = nullptr;
        mGroup = nullptr;
        mRoom = 0;
        mShape = DepthShape();
    }

    bool DepthGpu::shape(const DepthShape& now)
    {
        if (now == mShape)
            return false;
        mShape = now;
        mPipes.clear(); // one that is on its way is let go when it lands
        return true;
    }

    bool DepthGpu::make()
    {
        if (mLayout)
            return true;
        const Scope scope;
        mModule = moduleOf(kDepthWgsl);
        WGPUBindGroupLayoutEntry e = {};
        e.binding = 0;
        e.visibility = WGPUShaderStage_Vertex;
        e.buffer.type = WGPUBufferBindingType_ReadOnlyStorage;
        e.buffer.minBindingSize = sizeof(DepthViews::Matrix);
        WGPUBindGroupLayoutDescriptor g = {};
        g.label = sv("wgen depth");
        g.entryCount = 1;
        g.entries = &e;
        mGroupLayout = wgpuDeviceCreateBindGroupLayout(omw::wg::device(), &g);
        mLayout = layoutOf(&mGroupLayout, 1);
        return mLayout != nullptr;
    }

    bool DepthGpu::makeTested()
    {
        if (mTestedLayout)
            return true;
        const WGPUBindGroupLayout both[2] = { make() ? mGroupLayout : nullptr, mSurfaces.layout ? mSurfaces.layout() : nullptr };
        if (!both[0] || !both[1])
            return false;
        const Scope scope;
        mTestedModule = moduleOf(kTestedDepthWgsl);
        mTestedLayout = layoutOf(both, 2);
        return mTestedLayout != nullptr;
    }

    std::shared_ptr<DepthGpu::Pipe> DepthGpu::pipe(const DepthKey& key)
    {
        using namespace OmwWgpu;
        if (const auto it = mPipes.find(key); it != mPipes.end())
            return it->second;
        const auto pipe = std::make_shared<Pipe>();
        mPipes.emplace(key, pipe);
        const bool tested = key.test != kTestAlways, coloured = key.colour != VertexFormat::Invalid;
        if (!(tested ? makeTested() : make()))
        {
            pipe->state = Readiness::Never;
            return pipe;
        }
        WGPUVertexAttribute attributes[3] = {};
        const auto attribute = [&](std::uint32_t at, VertexFormat format, std::uint32_t offset) {
            attributes[at].format = wgpuFormat(format);
            attributes[at].offset = offset;
            attributes[at].shaderLocation = at;
        };
        attribute(0, key.format, key.offset);
        if (tested)
            attribute(1, key.uv, key.uvOffset);
        if (coloured)
            attribute(2, key.colour, key.colourOffset);
        WGPUVertexBufferLayout buffer = {};
        buffer.stepMode = WGPUVertexStepMode_Vertex;
        buffer.arrayStride = key.stride;
        buffer.attributeCount = tested ? (coloured ? 3 : 2) : 1;
        buffer.attributes = attributes;

        const PipelineState s = derivePipelineState(depthState(mShape), key.topology, true, mShape.convention());
        WGPUDepthStencilState depth = {};
        depth.format = wgpuFormat(mShape.depth);
        depth.depthWriteEnabled = s.depthWrite ? WGPUOptionalBool_True : WGPUOptionalBool_False;
        depth.depthCompare = wgpuCompare(s.depthCompare);
        depth.stencilFront.compare = WGPUCompareFunction_Always;
        depth.stencilFront.failOp = depth.stencilFront.depthFailOp = depth.stencilFront.passOp = WGPUStencilOperation_Keep;
        depth.stencilBack = depth.stencilFront;
        depth.stencilReadMask = depth.stencilWriteMask = 0xFFFFFFFF;
        depth.depthBias = s.depthBias;
        depth.depthBiasSlopeScale = s.depthBiasSlopeScale;

        WGPURenderPipelineDescriptor d = {};
        d.label = sv("wgen depth");
        d.layout = tested ? mTestedLayout : mLayout;
        d.vertex.module = tested ? mTestedModule : mModule;
        d.vertex.entryPoint = sv(coloured ? "coloured" : "main");
        d.vertex.bufferCount = 1;
        d.vertex.buffers = &buffer;
        d.primitive.topology = wgpuTopology(key.topology);
        d.primitive.stripIndexFormat = wgpuFormat(key.strip);
        d.primitive.frontFace = s.frontFace == FrontFace::CW ? WGPUFrontFace_CW : WGPUFrontFace_CCW;
        d.primitive.cullMode = WGPUCullMode_None;
        d.depthStencil = &depth;
        d.multisample.count = mShape.samples;
        d.multisample.mask = 0xFFFFFFFF;
        // Solid: no fragment stage, the depth is all there is to say.
        WGPUConstantEntry test = {};
        test.key = sv("test");
        test.value = key.test;
        WGPUFragmentState fragment = {};
        fragment.module = mTestedModule;
        fragment.entryPoint = sv("cut");
        fragment.constantCount = 1;
        fragment.constants = &test;
        d.fragment = tested ? &fragment : nullptr;

        WGPUCreateRenderPipelineAsyncCallbackInfo cb = {};
        cb.mode = WGPUCallbackMode_AllowSpontaneous;
        cb.callback = [](WGPUCreatePipelineAsyncStatus status, WGPURenderPipeline pipeline, WGPUStringView message, void* u, void*) {
            const std::unique_ptr<std::shared_ptr<Pipe>> p(static_cast<std::shared_ptr<Pipe>*>(u));
            const bool good = status == WGPUCreatePipelineAsyncStatus_Success && pipeline;
            if (pipeline && (!good || p->use_count() == 1)) // the pass is another one by now, or the device was lost
                wgpuRenderPipelineRelease(pipeline);
            else
                (*p)->pipeline = pipeline;
            (*p)->state = good ? Readiness::Ready : Readiness::Never;
            if (!good)
                say(message);
        };
        cb.userdata1 = new std::shared_ptr<Pipe>(pipe);
        const Scope scope;
        wgpuDeviceCreateRenderPipelineAsync(omw::wg::device(), &d, cb);
        return pipe;
    }

    OmwWgpu::GenAccess::Has DepthGpu::keyOf(
        const MaterialDesc* material, const Mesh& mesh, OmwWgpu::GenAccess::MeshPlace& at, DepthKey& key)
    {
        using Has = OmwWgpu::GenAccess::Has;
        const Has has = mScene.mesh(reinterpret_cast<const void*>(static_cast<std::uintptr_t>(mesh.geometryId)), mesh.geometryVersion,
            reinterpret_cast<const void*>(static_cast<std::uintptr_t>(mesh.primitiveId)), mesh.primitiveVersion, at);
        if (has != Has::Yes)
            return has;
        if (!depthKeyOf(*at.perVertexSlots, *at.perVertex, at.topology, at.indexFormat, key))
            return Has::Never;
        if (material && surfaceOf(material->state) == Surface::CutOut
            && !testedKeyOf(*at.perVertexSlots, *at.perVertex, testOf(material->state), material->block.colorMode, key))
            return Has::Never;
        return Has::Yes;
    }

    Readiness DepthGpu::pipeline(const MaterialDesc& material, const Mesh& mesh)
    {
        using Has = OmwWgpu::GenAccess::Has;
        const Surface surface = surfaceOf(material.state);
        if (surface == Surface::Ground)
            return Readiness::Ready; // the old path casts its shadow
        if (surface != Surface::Solid && !(surface == Surface::CutOut && mSurfaces.group))
            return Readiness::Never;
        if (mShape.depth == OmwWgpu::TexFormat::Undefined || !omw::wg::device())
            return Readiness::Waiting;
        OmwWgpu::GenAccess::MeshPlace at;
        DepthKey key;
        const Has has = keyOf(&material, mesh, at, key);
        return has == Has::Yes ? pipe(key)->state : has == Has::No ? Readiness::Waiting : Readiness::Never;
    }

    bool DepthGpu::place(const Part& part, std::uint32_t where)
    {
        const MaterialDesc* material = mSurfaces.desc ? mSurfaces.desc(part.material) : nullptr;
        if (mSurfaces.desc && !material)
            return false;
        OmwWgpu::GenAccess::MeshPlace at;
        DepthKey key;
        if (keyOf(material, part.mesh, at, key) != OmwWgpu::GenAccess::Has::Yes)
            return false;
        const auto it = mPipes.find(key);
        if (it == mPipes.end() || it->second->state != Readiness::Ready)
            return false;
        Item i;
        if (key.test != kTestAlways && !(i.material = mSurfaces.group(part.material)))
            return false;
        i.pipeline = it->second->pipeline;
        i.vertices = at.vertices;
        i.indices = at.indices;
        i.format = wgpuFormat(at.indexFormat);
        i.first = at.firstIndex;
        i.count = at.indexCount;
        i.base = at.baseVertex;
        i.place = where;
        i.list = key.topology == OmwWgpu::Topology::TriangleList;
        mBatch.push_back(i);
        return true;
    }

    void DepthGpu::write(const DepthViews& views)
    {
        const std::vector<DepthViews::Matrix>& all = views.matrices();
        if (all.empty() || !make())
            return;
        if (all.size() > mRoom)
        {
            mRoom = std::max(mRoom, kFirstRoom);
            while (mRoom < all.size())
                mRoom *= 2;
            if (mGroup)
                wgpuBindGroupRelease(mGroup);
            if (mPlaces)
                wgpuBufferRelease(mPlaces);
            const Scope scope;
            WGPUBufferDescriptor b = {};
            b.label = sv("wgen depth places");
            b.size = mRoom * sizeof(DepthViews::Matrix);
            b.usage = WGPUBufferUsage_Storage | WGPUBufferUsage_CopyDst;
            mPlaces = wgpuDeviceCreateBuffer(omw::wg::device(), &b);
            WGPUBindGroupEntry e = {};
            e.binding = 0;
            e.buffer = mPlaces;
            e.size = b.size;
            WGPUBindGroupDescriptor g = {};
            g.label = sv("wgen depth");
            g.layout = mGroupLayout;
            g.entryCount = 1;
            g.entries = &e;
            mGroup = wgpuDeviceCreateBindGroup(omw::wg::device(), &g);
        }
        wgpuQueueWriteBuffer(omw::wg::queue(), mPlaces, 0, all.data(), all.size() * sizeof(DepthViews::Matrix));
    }

    void DepthGpu::encode(WGPURenderPassEncoder encoder, Counts& counts)
    {
        if (!encoder || mBatch.empty() || !mGroup)
        {
            counts.missing += static_cast<std::uint32_t>(mBatch.size());
            return;
        }
        std::stable_sort(mBatch.begin(), mBatch.end(), [](const Item& a, const Item& b) {
            return std::tie(a.pipeline, a.material, a.vertices, a.indices, a.format)
                < std::tie(b.pipeline, b.material, b.vertices, b.indices, b.format);
        });
        wgpuRenderPassEncoderSetBindGroup(encoder, 0, mGroup, 0, nullptr);
        Item bound;
        WGPUBindGroup group1 = nullptr;
        for (const Item& i : mBatch)
        {
            if (i.pipeline != bound.pipeline)
                wgpuRenderPassEncoderSetPipeline(encoder, i.pipeline);
            if (i.material && i.material != group1)
                wgpuRenderPassEncoderSetBindGroup(encoder, 1, group1 = i.material, 0, nullptr);
            if (i.vertices != bound.vertices)
                wgpuRenderPassEncoderSetVertexBuffer(encoder, 0, i.vertices, 0, WGPU_WHOLE_SIZE);
            if (i.indices != bound.indices || i.format != bound.format)
                wgpuRenderPassEncoderSetIndexBuffer(encoder, i.indices, i.format, 0, WGPU_WHOLE_SIZE);
            wgpuRenderPassEncoderDrawIndexed(encoder, i.count, 1, i.first, i.base, i.place);
            bound = i;
            ++counts.draws;
            counts.triangles += i.list ? i.count / 3 : i.count > 2 ? i.count - 2 : 0;
        }
    }
}
