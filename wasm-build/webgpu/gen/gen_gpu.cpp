// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_gpu.hpp. What can be decided without a card is in gen_pack.hpp; here are only the calls. Host test, with a
// webgpu.h whose calls are played: test/gen_gpu_mock.cpp. Never run in the engine yet.
#include "gen_gpu.hpp"

#include "../wg_device.hpp"
#include "../wg_post.hpp"
#include "gen_lampshadow.hpp"
#include "gen_lights_cluster.hpp"

#include <algorithm>
#include <cctype>
#include <cstdio>
#include <deque>
#include <set>
#include <utility>

namespace omw::gen
{
    // Named, not anonymous: Gpu::Impl has members of these types, and the host test includes this file.
    namespace gpu_impl
    {
        inline WGPUStringView sv(std::string_view s)
        {
            WGPUStringView v;
            v.data = s.data();
            v.length = s.size();
            return v;
        }
        inline std::string text(WGPUStringView m)
        {
            return !m.data ? std::string() : m.length == WGPU_STRLEN ? std::string(m.data) : std::string(m.data, m.length);
        }
        inline const void* idOf(std::uint64_t id) { return reinterpret_cast<const void*>(static_cast<std::uintptr_t>(id)); }

        // What a callback needs, which may come after the Gpu went.
        struct Shared
        {
            int inFlight = 0;
            std::uint32_t refused = 0;
            std::set<std::string> said;
            void once(const std::string& key, const std::string& line)
            {
                if (said.insert(key).second)
                    std::printf("[gpu] wgen: %s\n", line.c_str());
            }
        };
        struct Pipe
        {
            WGPURenderPipeline pipeline = nullptr;
            Readiness state = Readiness::Waiting;
            bool readsPerDraw = false, readsConstant = false;
        };
        struct Pending
        {
            std::shared_ptr<Shared> shared;
            std::shared_ptr<Pipe> pipe;
            std::string name;
        };

        // An error caught here never reaches the page.
        class Scope
        {
        public:
            explicit Scope(const std::shared_ptr<Shared>& shared)
                : mShared(shared)
            {
                wgpuDevicePushErrorScope(omw::wg::device(), WGPUErrorFilter_Validation);
            }
            ~Scope()
            {
                WGPUPopErrorScopeCallbackInfo cb = WGPU_POP_ERROR_SCOPE_CALLBACK_INFO_INIT;
                cb.mode = WGPUCallbackMode_AllowSpontaneous;
                cb.callback = [](WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView message, void* u1, void*) {
                    const std::unique_ptr<std::shared_ptr<Shared>> s(static_cast<std::shared_ptr<Shared>*>(u1));
                    if (status == WGPUPopErrorScopeStatus_Success && type != WGPUErrorType_NoError)
                        (*s)->once("scope", "refused: " + text(message));
                };
                cb.userdata1 = new std::shared_ptr<Shared>(mShared);
                wgpuDevicePopErrorScope(omw::wg::device(), cb);
            }
            Scope(const Scope&) = delete;
            Scope& operator=(const Scope&) = delete;

        private:
            std::shared_ptr<Shared> mShared;
        };
    }
    using namespace gpu_impl;

    struct Gpu::Impl
    {
        Impl(OmwWgpu::GenAccess& s, MaterialTable& t, LampOptions l)
            : scene(s)
            , table(t)
            , lamps(std::move(l))
        {
        }

        OmwWgpu::GenAccess& scene;
        MaterialTable& table;
        const LampOptions lamps;
        std::shared_ptr<Shared> shared = std::make_shared<Shared>();

        // ---- shaders ----
        ShaderPack packs[kSurfaces]; // by Surface: the ground's copies and the cut-outs' are files of their own, each with its switch
        Readiness packState[kSurfaces] = { Readiness::Waiting, Readiness::Waiting, Readiness::Waiting };
        const ShaderPack::Module* text(std::uint64_t hash, bool fragment) const
        {
            for (const ShaderPack& p : packs)
                if (const ShaderPack::Module* m = p.module(hash, fragment))
                    return m;
            return nullptr;
        }
        struct Loaded
        {
            WGPUShaderModule module = nullptr; // null: it cannot be used
            OmwWgpu::Reflection reflection;
            std::uint32_t maps = 0;
        };
        std::unordered_map<std::uint64_t, Loaded> modules[2];

        const Loaded* loaded(std::uint64_t hash, bool fragment, Surface surface)
        {
            const auto [it, fresh] = modules[fragment].try_emplace(hash);
            Loaded& l = it->second;
            if (!fresh)
                return l.module ? &l : nullptr;
            const ShaderPack::Module* m = packs[std::size_t(surface)].module(hash, fragment);
            std::string error = m ? std::string() : "not in the file";
            if (m && OmwWgpu::parseReflection(m->reflect, l.reflection, error))
                error = misfit(l.reflection, surface);
            std::string own; // the text with the lamps' switches, empty without them
            if (error.empty() && lamps.cells)
                lampCellsWgsl(m->wgsl, own, error);
            if (error.empty() && lamps.shadows)
            {
                const std::string before = own.empty() ? std::string(m->wgsl) : std::move(own);
                lampShadowWgsl(before, own, error);
            }
            if (!error.empty())
            {
                shared->once("module:" + error, "a shader copy cannot be used: " + error);
                return nullptr;
            }
            l.maps = mapsRead(l.reflection, surface);
            WGPUShaderSourceWGSL wgsl = {};
            wgsl.chain.sType = WGPUSType_ShaderSourceWGSL;
            wgsl.code = sv(own.empty() ? std::string_view(m->wgsl) : std::string_view(own));
            WGPUShaderModuleDescriptor d = {};
            d.nextInChain = &wgsl.chain;
            d.label = sv(fragment ? "wgen fragment" : "wgen vertex");
            const Scope scope(shared);
            l.module = wgpuDeviceCreateShaderModule(omw::wg::device(), &d);
            return l.module ? &l : nullptr;
        }

        // ---- layouts, shared by everything ----
        WGPUBindGroupLayout groupLayout[3] = {};
        WGPUPipelineLayout layout = nullptr;
        // The ground's: another layout of bind group 1, the same groups 0 and 2. Made with its first material.
        WGPUBindGroupLayout groundLayout = nullptr;
        WGPUPipelineLayout groundPipelines = nullptr;
        WGPUTexture whiteTexture = nullptr;
        WGPUTextureView white = nullptr;

        WGPUBindGroupLayout makeLayout(std::uint32_t group, Surface surface)
        {
            std::vector<WGPUBindGroupLayoutEntry> entries;
            for (const LayoutEntry& e : layoutEntries(group, surface))
            {
                WGPUBindGroupLayoutEntry w = {};
                w.binding = e.binding;
                w.visibility = (e.stages & Stage_Vertex ? WGPUShaderStage_Vertex : WGPUShaderStage_None)
                    | (e.stages & Stage_Fragment ? WGPUShaderStage_Fragment : WGPUShaderStage_None);
                switch (e.slot)
                {
                    case Slot::Uniform:
                    case Slot::Storage:
                        w.buffer.type = e.slot == Slot::Uniform ? WGPUBufferBindingType_Uniform : WGPUBufferBindingType_ReadOnlyStorage;
                        w.buffer.minBindingSize = e.minSize;
                        break;
                    case Slot::Texture:
                    case Slot::DepthTexture:
                        w.texture.sampleType = e.slot == Slot::Texture ? WGPUTextureSampleType_Float : WGPUTextureSampleType_Depth;
                        w.texture.viewDimension = WGPUTextureViewDimension_2D;
                        break;
                    case Slot::Sampler:
                    case Slot::CompareSampler:
                        w.sampler.type = e.slot == Slot::Sampler ? WGPUSamplerBindingType_Filtering : WGPUSamplerBindingType_Comparison;
                        break;
                }
                entries.push_back(w);
            }
            if (group == Bind_Frame && lamps.cells)
            {
                WGPUBindGroupLayoutEntry w = {};
                w.binding = kCellBinding;
                w.visibility = WGPUShaderStage_Fragment;
                w.buffer.type = WGPUBufferBindingType_ReadOnlyStorage;
                w.buffer.minBindingSize = sizeof(GpuCellHead) + 16; // with one word, as WGSL rounds it
                entries.push_back(w);
            }
            WGPUBindGroupLayoutDescriptor d = {};
            d.label = sv("wgen");
            d.entryCount = entries.size();
            d.entries = entries.data();
            return wgpuDeviceCreateBindGroupLayout(omw::wg::device(), &d);
        }
        WGPUPipelineLayout makePipelineLayout(WGPUBindGroupLayout material)
        {
            const WGPUBindGroupLayout all[4]
                = { groupLayout[Bind_Frame], material, groupLayout[Bind_Pass], lamps.shadows ? lamps.shadows() : nullptr };
            WGPUPipelineLayoutDescriptor p = {};
            p.label = sv("wgen");
            p.bindGroupLayoutCount = lamps.shadows ? 4 : 3;
            p.bindGroupLayouts = all;
            return wgpuDeviceCreatePipelineLayout(omw::wg::device(), &p);
        }
        void ensureGround()
        {
            ensure();
            if (groundPipelines)
                return;
            const Scope scope(shared);
            groundLayout = makeLayout(Bind_Material, Surface::Ground);
            groundPipelines = makePipelineLayout(groundLayout);
        }

        void ensure()
        {
            if (layout)
                return;
            const Scope scope(shared);
            for (std::uint32_t g = 0; g < 3; ++g)
                groupLayout[g] = makeLayout(g, Surface::Solid);
            // What stands where a material has no map and no shader looks.
            WGPUTextureDescriptor t = {};
            t.label = sv("wgen white");
            t.usage = WGPUTextureUsage_TextureBinding | WGPUTextureUsage_CopyDst;
            t.dimension = WGPUTextureDimension_2D;
            t.size = { 1, 1, 1 };
            t.format = WGPUTextureFormat_RGBA8Unorm;
            t.mipLevelCount = 1;
            t.sampleCount = 1;
            whiteTexture = wgpuDeviceCreateTexture(omw::wg::device(), &t);
            white = wgpuTextureCreateView(whiteTexture, nullptr);
            const std::uint8_t one[4] = { 255, 255, 255, 255 };
            WGPUTexelCopyTextureInfo to = {};
            to.texture = whiteTexture;
            to.aspect = WGPUTextureAspect_All;
            WGPUTexelCopyBufferLayout from = {};
            from.bytesPerRow = 4;
            from.rowsPerImage = 1;
            const WGPUExtent3D size = { 1, 1, 1 };
            wgpuQueueWriteTexture(omw::wg::queue(), &to, one, sizeof one, &from, &size);

            layout = makePipelineLayout(groupLayout[Bind_Material]);
        }

        // ---- the materials ----
        std::vector<WGPUBuffer> pages;
        std::vector<std::uint32_t> writes; // kept for its capacity
        struct Bound
        {
            WGPUBindGroup group = nullptr;
            std::uint32_t maps = 0; // MaterialTable::mapsVersion it was made for
        };
        std::vector<Bound> bound; // by slot

        void writeBlocks()
        {
            table.takeWrites(writes);
            for (const std::uint32_t slot : writes)
            {
                while (pages.size() <= materialPage(slot))
                {
                    WGPUBufferDescriptor d = {};
                    d.label = sv("wgen materials");
                    d.size = std::uint64_t(kMaterialStride) * kMaterialsPerPage;
                    d.usage = WGPUBufferUsage_Uniform | WGPUBufferUsage_CopyDst;
                    pages.push_back(wgpuDeviceCreateBuffer(omw::wg::device(), &d));
                }
                if (const MaterialDesc* m = table.at(slot))
                    wgpuQueueWriteBuffer(omw::wg::queue(), pages[materialPage(slot)], materialOffset(slot), m,
                        blockSize(surfaceOf(m->state))); // the ground's second half lies right behind (gen_material.hpp)
            }
        }

        // Null: one of its textures is not there (any more).
        WGPUBindGroup materialGroup(std::uint32_t slot, const MaterialDesc& d)
        {
            const Surface surface = surfaceOf(d.state);
            surface == Surface::Ground ? ensureGround() : ensure();
            if (bound.size() <= slot)
                bound.resize(slot + 1);
            Bound& b = bound[slot];
            const std::uint32_t version = table.mapsVersion(slot);
            if (b.group && b.maps == version)
                return b.group;
            if (b.group)
                wgpuBindGroupRelease(b.group);
            b.group = nullptr;
            WGPUBindGroupEntry entries[1 + 2 * kMaxMaps] = {};
            entries[0].binding = kMaterialBlock;
            entries[0].buffer = pages[materialPage(slot)];
            entries[0].offset = materialOffset(slot);
            entries[0].size = blockSize(surface);
            for (std::uint32_t m = 0; m < mapCount(surface); ++m)
            {
                WGPUTextureView view = white;
                if (d.maps[m].texture && scene.texture(idOf(d.maps[m].texture), view) != OmwWgpu::GenAccess::Has::Yes)
                    return nullptr;
                WGPUBindGroupEntry& t = entries[mapTexture(m)];
                t.binding = mapTexture(m);
                t.textureView = view;
                WGPUBindGroupEntry& s = entries[mapSampler(m)];
                s.binding = mapSampler(m);
                s.sampler = scene.sampler(
                    d.maps[m].texture ? samplerOfKey(static_cast<std::uint32_t>(d.maps[m].sampler)) : OmwWgpu::SamplerDesc());
            }
            b.group = makeGroup(Bind_Material, entries, 1 + 2 * mapCount(surface), surface);
            b.maps = version;
            return b.group;
        }

        WGPUBindGroup makeGroup(
            std::uint32_t group, const WGPUBindGroupEntry* entries, std::size_t count, Surface surface = Surface::Solid)
        {
            WGPUBindGroupDescriptor d = {};
            d.label = sv(group == Bind_Frame ? "wgen frame" : group == Bind_Material ? "wgen material" : "wgen pass");
            d.layout = group == Bind_Material && surface == Surface::Ground ? groundLayout : groupLayout[group];
            d.entryCount = count;
            d.entries = entries;
            const Scope scope(shared);
            return wgpuDeviceCreateBindGroup(omw::wg::device(), &d);
        }

        // ---- the pipelines ----
        OmwWgpu::GenAccess::PassShape pass;
        std::unordered_map<std::string, std::shared_ptr<Pipe>> pipes;
        std::vector<std::uint8_t> keyBytes;
        std::string keyText;
        struct Queued
        {
            OmwWgpu::PipelineKey key;
            const Loaded *vertex, *fragment; // `modules` never moves or drops one
            Surface surface;
            std::shared_ptr<Pipe> pipe;
        };
        std::deque<Queued> queue;
        void startSome()
        {
            while (!queue.empty() && shared->inFlight < kInFlight)
            {
                const Queued q = std::move(queue.front());
                queue.pop_front();
                start(q.key, *q.vertex, *q.fragment, q.surface, q.pipe);
            }
        }

        struct Asked
        {
            Readiness state = Readiness::Waiting;
            const Pipe* pipe = nullptr;
            OmwWgpu::GenAccess::MeshPlace mesh;
        };
        Asked ask(const MaterialDesc& d, const Mesh& mesh)
        {
            using Has = OmwWgpu::GenAccess::Has;
            using namespace OmwWgpu;
            Asked a;
            const auto never = [&](const char* why) {
                shared->once(why, std::string("stays on the old path: ") + why);
                a.state = Readiness::Never;
                return a;
            };
            const Surface surface = surfaceOf(d.state);
            if (packState[std::size_t(surface)] != Readiness::Ready)
            {
                a.state = packState[std::size_t(surface)];
                return a;
            }
            if (!packs[std::size_t(surface)].hasProgram(d.vertexModule, d.fragmentModule))
                return never("a shader without a copy");
            if (pass.serial == 0)
                return a;
            const Has has = scene.mesh(
                idOf(mesh.geometryId), mesh.geometryVersion, idOf(mesh.primitiveId), mesh.primitiveVersion, a.mesh);
            if (has == Has::No)
                return a;
            if (has == Has::Never || (a.mesh.topology != Topology::TriangleList && a.mesh.topology != Topology::TriangleStrip))
                return never("a mesh that is instanced or not of triangles");
            const Loaded *v = loaded(d.vertexModule, false, surface), *f = loaded(d.fragmentModule, true, surface);
            if (!v || !f)
                return never("a shader copy that cannot be used");
            for (std::uint32_t m = 0; m < mapCount(surface); ++m)
                if ((f->maps >> m & 1) && !d.maps[m].texture)
                    return never("a shader that reads a map the surface does not have");
            if (!(d.state >> 63))
                return never("a surface without its state");

            PipelineKey key;
            key.vertexModule = d.vertexModule;
            key.fragmentModule = d.fragmentModule;
            key.attributes = attributesFor(
                v->reflection.inputs, *a.mesh.perVertexSlots, *a.mesh.perVertex, *a.mesh.perDrawSlots, *a.mesh.perDraw);
            key.topology = a.mesh.topology;
            key.stripIndexFormat = key.topology == Topology::TriangleStrip ? a.mesh.indexFormat : IndexFormat::Undefined;
            key.state = derivePipelineState(unpackState(d.state), key.topology, pass.depth != TexFormat::Undefined, pass.conv);
            key.state.alphaToCoverage = omw::wg::post::alphaToCoverageAllowed(key.state.alphaToCoverage, pass.samples);
            key.colorFormats = pass.colors;
            key.colorCount = pass.colorCount;
            key.opaqueAlphaTargets = pass.opaqueAlpha;
            key.depthFormat = pass.depth;
            key.sampleCount = pass.samples;
            if (key.state.drawsNothing)
                return never("a surface of which nothing is seen");
            key.encodeInto(keyBytes);
            keyText.assign(keyBytes.begin(), keyBytes.end());
            auto it = pipes.find(keyText);
            if (it == pipes.end())
            {
                it = pipes.emplace(keyText, std::make_shared<Pipe>()).first;
                // Whoever asked does not ask for this one again until those before it are there (GroupAnswers), so it is kept.
                queue.push_back({ std::move(key), v, f, surface, it->second });
                startSome();
            }
            a.pipe = it->second.get();
            a.state = a.pipe->state;
            return a;
        }

        void start(const OmwWgpu::PipelineKey& key, const Loaded& vs, const Loaded& fs, Surface surface, const std::shared_ptr<Pipe>& pipe)
        {
            using namespace OmwWgpu;
            surface == Surface::Ground ? ensureGround() : ensure();
            std::vector<WGPUVertexAttribute> attributes[VertexBufferCount];
            WGPUVertexBufferLayout buffers[VertexBufferCount] = {};
            for (const VertexAttributeDesc& a : key.attributes)
            {
                WGPUVertexAttribute w = {};
                w.format = wgpuFormat(a.format);
                w.offset = a.offset;
                w.shaderLocation = a.location;
                attributes[a.buffer].push_back(w);
                buffers[a.buffer].arrayStride = a.stride;
            }
            for (int b = 0; b < VertexBufferCount; ++b)
            {
                buffers[b].stepMode = attributes[b].empty() ? WGPUVertexStepMode_Undefined // not read
                    : b == PerVertexBuffer                  ? WGPUVertexStepMode_Vertex
                                                            : WGPUVertexStepMode_Instance;
                buffers[b].attributeCount = attributes[b].size();
                buffers[b].attributes = attributes[b].data();
            }
            pipe->readsPerDraw = !attributes[PerDrawBuffer].empty();
            pipe->readsConstant = !attributes[ConstantBuffer].empty();

            const PipelineState& s = key.state;
            // The ground's passes alone blend, colour and alpha the same way (packGroundState), and as on today's path on every target.
            WGPUBlendState blend = {};
            blend.color.operation = WGPUBlendOperation_Add;
            blend.color.srcFactor = WGPUBlendFactor_SrcAlpha;
            blend.color.dstFactor = s.color.dst == BlendFactor::One ? WGPUBlendFactor_One : WGPUBlendFactor_Zero;
            blend.alpha = blend.color;
            WGPUColorTargetState targets[4] = {};
            for (std::uint32_t i = 0; i < key.colorCount && i < 4; ++i)
            {
                targets[i].format = wgpuFormat(key.colorFormats[i]);
                targets[i].blend = s.blend ? &blend : nullptr;
                targets[i].writeMask = targetWriteMask(s.writeMask, key.opaqueAlphaTargets >> i & 1);
            }
            WGPUFragmentState fragment = {};
            fragment.module = fs.module;
            fragment.entryPoint = sv(fs.reflection.entry);
            fragment.targetCount = key.colorCount;
            fragment.targets = targets;

            WGPUDepthStencilState depth = {};
            if (key.depthFormat != TexFormat::Undefined)
            {
                depth.format = wgpuFormat(key.depthFormat);
                depth.depthWriteEnabled = s.depthWrite ? WGPUOptionalBool_True : WGPUOptionalBool_False;
                depth.depthCompare = wgpuCompare(s.depthCompare);
                depth.stencilFront.compare = WGPUCompareFunction_Always;
                depth.stencilFront.failOp = depth.stencilFront.depthFailOp = depth.stencilFront.passOp = WGPUStencilOperation_Keep;
                depth.stencilBack = depth.stencilFront;
                depth.stencilReadMask = depth.stencilWriteMask = 0xFFFFFFFF;
                depth.depthBias = s.depthBias;
                depth.depthBiasSlopeScale = s.depthBiasSlopeScale;
            }

            WGPURenderPipelineDescriptor d = {};
            d.label = sv("wgen");
            d.layout = surface == Surface::Ground ? groundPipelines : layout;
            d.vertex.module = vs.module;
            d.vertex.entryPoint = sv(vs.reflection.entry);
            d.vertex.bufferCount = VertexBufferCount;
            d.vertex.buffers = buffers;
            d.primitive.topology = wgpuTopology(key.topology);
            d.primitive.stripIndexFormat = wgpuFormat(key.stripIndexFormat);
            d.primitive.frontFace = s.frontFace == FrontFace::CW ? WGPUFrontFace_CW : WGPUFrontFace_CCW;
            d.primitive.cullMode = s.cull == CullMode::Front ? WGPUCullMode_Front
                : s.cull == CullMode::Back                   ? WGPUCullMode_Back
                                                             : WGPUCullMode_None;
            d.depthStencil = key.depthFormat != TexFormat::Undefined ? &depth : nullptr;
            d.multisample.count = key.sampleCount;
            d.multisample.mask = 0xFFFFFFFF;
            d.multisample.alphaToCoverageEnabled = s.alphaToCoverage ? 1 : 0;
            d.fragment = &fragment;

            char name[40];
            std::snprintf(name, sizeof name, "%016llx %016llx", static_cast<unsigned long long>(key.vertexModule),
                static_cast<unsigned long long>(key.fragmentModule));
            WGPUCreateRenderPipelineAsyncCallbackInfo cb = {};
            cb.mode = WGPUCallbackMode_AllowSpontaneous;
            cb.callback = onPipeline;
            cb.userdata1 = new Pending{ shared, pipe, name };
            ++shared->inFlight;
            const Scope scope(shared);
            wgpuDeviceCreateRenderPipelineAsync(omw::wg::device(), &d, cb);
        }

        static void onPipeline(
            WGPUCreatePipelineAsyncStatus status, WGPURenderPipeline pipeline, WGPUStringView message, void* u1, void*)
        {
            const std::unique_ptr<Pending> p(static_cast<Pending*>(u1));
            --p->shared->inFlight;
            if (status == WGPUCreatePipelineAsyncStatus_Success && pipeline)
            {
                if (p->pipe.use_count() == 1) // the Gpu went, or the device was lost meanwhile
                {
                    wgpuRenderPipelineRelease(pipeline);
                    return;
                }
                p->pipe->pipeline = pipeline;
                p->pipe->state = Readiness::Ready;
                return;
            }
            if (pipeline)
                wgpuRenderPipelineRelease(pipeline);
            p->pipe->state = Readiness::Never;
            ++p->shared->refused;
            p->shared->once("pipeline:" + p->name, "a pipeline was refused, its surfaces stay on the old path: " + p->name + ": " + gpu_impl::text(message));
        }

        // ---- groups 0 and 2 ----
        FrameBuffers frame;
        WGPUBindGroup frameBound = nullptr;
        PassMaps maps;
        WGPUBindGroup passBound = nullptr;

        void dropFrame()
        {
            if (!frameBound)
                return;
            wgpuBindGroupRelease(frameBound);
            for (WGPUBuffer b : { frame.frame, frame.frame2, frame.groups, frame.lights, frame.groupLights, frame.cells })
                if (b)
                    wgpuBufferRelease(b);
            frameBound = nullptr;
        }
        void dropPass()
        {
            if (!passBound)
                return;
            wgpuBindGroupRelease(passBound);
            for (int i = 0; i < 3; ++i)
            {
                wgpuTextureViewRelease(maps.view[i]);
                wgpuSamplerRelease(maps.smp[i]);
            }
            passBound = nullptr;
        }

        void releaseAll()
        {
            dropFrame();
            dropPass();
            for (Bound& b : bound)
                if (b.group)
                    wgpuBindGroupRelease(b.group);
            for (const auto& [key, p] : pipes)
                if (p->pipeline)
                    wgpuRenderPipelineRelease(p->pipeline);
            for (auto& list : modules)
                for (auto& [hash, l] : list)
                    if (l.module)
                        wgpuShaderModuleRelease(l.module);
            for (WGPUBuffer b : pages)
                wgpuBufferRelease(b);
            if (layout)
            {
                wgpuPipelineLayoutRelease(layout);
                for (WGPUBindGroupLayout g : groupLayout)
                    wgpuBindGroupLayoutRelease(g);
                wgpuTextureViewRelease(white);
                wgpuTextureRelease(whiteTexture);
            }
            if (groundPipelines)
            {
                wgpuPipelineLayoutRelease(groundPipelines);
                wgpuBindGroupLayoutRelease(groundLayout);
            }
            forget();
        }
        // The handles alone; what they named is gone with its device.
        void forget()
        {
            frameBound = passBound = nullptr;
            bound.clear();
            pipes.clear();
            queue.clear();
            modules[0].clear();
            modules[1].clear();
            pages.clear();
            layout = groundPipelines = nullptr;
            groundLayout = nullptr;
            for (WGPUBindGroupLayout& g : groupLayout)
                g = nullptr;
            white = nullptr;
            whiteTexture = nullptr;
            const std::set<std::string> said = shared->said;
            shared = std::make_shared<Shared>();
            shared->said = said;
            pass = {};
        }
    };

    Gpu::Gpu(OmwWgpu::GenAccess& scene, MaterialTable& table, LampOptions lamps)
        : mImpl(std::make_unique<Impl>(scene, table, std::move(lamps)))
    {
    }

    Gpu::~Gpu()
    {
        mImpl->releaseAll();
    }

    void Gpu::setPack(std::string text, std::string_view stamp, Surface surface)
    {
        Impl& i = *mImpl;
        ShaderPack& pack = i.packs[std::size_t(surface)];
        Readiness& state = i.packState[std::size_t(surface)];
        const char* what = surface == Surface::Ground ? " of the ground" : surface == Surface::CutOut ? " of cut-outs" : "";
        if (state != Readiness::Waiting)
            return;
        std::string error = "there is none";
        const bool good = !text.empty() && pack.read(std::move(text), stamp, error);
        state = good ? Readiness::Ready : Readiness::Never;
        if (good)
            std::printf("[gpu] wgen: %zu shader pairs%s\n", pack.programs().size(), what);
        else
            std::printf("[gpu] wgen: the file of shader copies%s is not used (%s): everything%s stays on the old path\n", what, error.c_str(), what);
    }

    bool Gpu::beginFrame()
    {
        Impl& i = *mImpl;
        if (!omw::wg::device())
            return false;
        i.writeBlocks();
        i.startSome();
        const OmwWgpu::GenAccess::PassShape& now = i.scene.mainPass();
        const bool other = now.serial != i.pass.serial;
        i.pass = now;
        return other;
    }

    Readiness Gpu::pipeline(const MaterialDesc& d, const Mesh& mesh)
    {
        return omw::wg::device() ? mImpl->ask(d, mesh).state : Readiness::Waiting;
    }

    Readiness Gpu::texture(std::uint64_t id)
    {
        WGPUTextureView view = nullptr;
        switch (mImpl->scene.texture(idOf(id), view))
        {
            case OmwWgpu::GenAccess::Has::Yes:
                return Readiness::Ready;
            case OmwWgpu::GenAccess::Has::Never:
                mImpl->shared->once("texture", "stays on the old path: a texture that is not a plain one");
                return Readiness::Never;
            default:
                return Readiness::Waiting;
        }
    }

    WGPUBindGroupLayout Gpu::surfaceLayout()
    {
        if (!omw::wg::device())
            return nullptr;
        mImpl->ensure();
        return mImpl->groupLayout[Bind_Material];
    }
    WGPUBindGroup Gpu::surfaceGroup(MaterialHandle material)
    {
        const MaterialDesc* d = mImpl->table.get(material);
        if (!d || surfaceOf(d->state) == Surface::Ground || !omw::wg::device())
            return nullptr;
        mImpl->writeBlocks();
        return mImpl->materialGroup(material.slot, *d);
    }

    bool Gpu::draw(const Part& part, DrawBinding& out)
    {
        Impl& i = *mImpl;
        const MaterialDesc* d = i.table.get(part.material);
        if (!d || !omw::wg::device())
            return false;
        const Impl::Asked a = i.ask(*d, part.mesh);
        if (a.state != Readiness::Ready)
            return false;
        i.writeBlocks(); // a material that came after beginFrame()
        out = DrawBinding();
        out.material = i.materialGroup(part.material.slot, *d);
        if (!out.material)
            return false;
        out.pipeline = a.pipe->pipeline;
        out.vertices = a.mesh.vertices;
        out.indices = a.mesh.indices;
        out.indexFormat = OmwWgpu::wgpuFormat(a.mesh.indexFormat);
        out.constant = a.pipe->readsConstant ? i.scene.constantAttribute() : nullptr;
        out.inOrder = surfaceOf(d->state) == Surface::Ground;
        out.perDrawOffset = a.mesh.perDrawOffset;
        out.readsPerDraw = a.pipe->readsPerDraw;
        out.firstIndex = a.mesh.firstIndex;
        out.indexCount = a.mesh.indexCount;
        out.baseVertex = a.mesh.baseVertex;
        return true;
    }

    WGPUBindGroup Gpu::frameGroup(const FrameBuffers& b)
    {
        Impl& i = *mImpl;
        if (i.frameBound && i.frame == b)
            return i.frameBound;
        const WGPUBuffer all[] = { b.frame, b.frame2, b.groups, b.lights, b.groupLights, b.cells }; // FrameBinding, kCellBinding
        const std::uint32_t count = i.lamps.cells ? 6 : 5;
        for (std::uint32_t n = 0; n < 6; ++n)
            if ((all[n] != nullptr) != (n < count))
                return nullptr;
        i.ensure();
        for (std::uint32_t n = 0; n < count; ++n)
            wgpuBufferAddRef(all[n]); // before the old ones go: some may be the same
        i.dropFrame();
        WGPUBindGroupEntry entries[6] = {};
        for (std::uint32_t n = 0; n < count; ++n)
        {
            entries[n].binding = n;
            entries[n].buffer = all[n];
            entries[n].size = n == Frame_Block ? kFrameBlockSize : n == Frame_Block2 ? sizeof(GpuFrameBlock2) : WGPU_WHOLE_SIZE;
        }
        i.frame = b;
        return i.frameBound = i.makeGroup(Bind_Frame, entries, count);
    }

    void KeptMaps::hold(const PassMaps& now)
    {
        const PassMaps was = std::exchange(mMaps, now);
        for (int n = 0; n < 3; ++n) // the new ones first: they may be the same
        {
            if (now.view[n])
                wgpuTextureViewAddRef(now.view[n]);
            if (now.smp[n])
                wgpuSamplerAddRef(now.smp[n]);
        }
        for (int n = 0; n < 3; ++n)
        {
            if (was.view[n])
                wgpuTextureViewRelease(was.view[n]);
            if (was.smp[n])
                wgpuSamplerRelease(was.smp[n]);
        }
    }

    bool KeptMaps::seen(const PassMaps& now, const void* const (&ids)[3])
    {
        hold(now);
        std::copy(std::begin(ids), std::end(ids), mIds);
        mMoved = false;
        return !std::exchange(mDead, false);
    }

    void KeptMaps::gone(const void* id, bool inFrame)
    {
        if (!id)
            return;
        if (!inFrame)
            mDead = mDead || std::find(std::begin(mIds), std::end(mIds), id) != std::end(mIds);
        else // not the sky: an ordinary texture may be written anew in every frame, after the draw too
            mMoved = mMoved || id == mIds[0] || id == mIds[1];
    }

    bool KeptMaps::begins()
    {
        mDead = std::exchange(mMoved, false) || mDead; // destroyed with the submit
        return !mDead;
    }

    WGPUBindGroup Gpu::passGroup(const PassMaps& m)
    {
        Impl& i = *mImpl;
        if (i.passBound && std::equal(m.view, m.view + 3, i.maps.view) && std::equal(m.smp, m.smp + 3, i.maps.smp))
            return i.passBound;
        for (int n = 0; n < 3; ++n)
            if (!m.view[n] || !m.smp[n])
                return nullptr;
        i.ensure();
        WGPUBindGroupEntry entries[6] = {};
        for (std::uint32_t n = 0; n < 3; ++n)
        {
            wgpuTextureViewAddRef(m.view[n]);
            wgpuSamplerAddRef(m.smp[n]);
            entries[2 * n].binding = 2 * n;
            entries[2 * n].textureView = m.view[n];
            entries[2 * n + 1].binding = 2 * n + 1;
            entries[2 * n + 1].sampler = m.smp[n];
        }
        i.dropPass();
        i.maps = m;
        return i.passBound = i.makeGroup(Bind_Pass, entries, 6);
    }

    void Gpu::textureGone(const void* id)
    {
        mImpl->table.textureGone(static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(id)));
    }

    void Gpu::samplersChanged()
    {
        mImpl->table.samplersChanged();
    }

    void Gpu::deviceLost()
    {
        mImpl->forget();
        mImpl->table.deviceLost();
    }

    bool Gpu::reads(std::uint64_t module, bool fragment, std::string_view member) const
    {
        const ShaderPack::Module* m = mImpl->text(module, fragment);
        if (!m)
            return false;
        const std::string name = "gen_material." + std::string(member);
        for (std::size_t at = m->wgsl.find(name); at != std::string_view::npos; at = m->wgsl.find(name, at + 1))
        {
            std::size_t end = at + name.size();
            if (end < m->wgsl.size() && m->wgsl[end] == '_') // naga ends a name in a digit with it
                ++end;
            if (end == m->wgsl.size() || !(std::isalnum(static_cast<unsigned char>(m->wgsl[end])) || m->wgsl[end] == '_'))
                return true;
        }
        return false;
    }

    std::uint32_t Gpu::maps(std::uint64_t fragmentModule, Surface surface) const
    {
        OmwWgpu::Reflection r;
        std::string error;
        const ShaderPack::Module* m = mImpl->text(fragmentModule, true);
        return m && OmwWgpu::parseReflection(m->reflect, r, error) ? mapsRead(r, surface) : 0;
    }

    Gpu::Counts Gpu::counts() const
    {
        const Impl& i = *mImpl;
        Counts c;
        for (const auto& [key, p] : i.pipes)
            c.pipelines += p->state == Readiness::Ready;
        c.inFlight = static_cast<std::uint32_t>(i.shared->inFlight);
        c.queued = static_cast<std::uint32_t>(i.queue.size());
        c.refused = i.shared->refused;
        for (const Impl::Bound& b : i.bound)
            c.materialGroups += b.group != nullptr;
        c.pages = static_cast<std::uint32_t>(i.pages.size());
        return c;
    }
}
