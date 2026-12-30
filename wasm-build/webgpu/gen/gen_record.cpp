// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_record.hpp. Only what needs webgpu.h is here.
#include "gen_record.hpp"

#include "../wg_device.hpp"

#include <emscripten.h>

#include <algorithm>
#include <cstdio>
#include <numeric>
#include <string>

namespace omw::gen
{
    namespace
    {
        constexpr std::uint32_t kPerDrawBuffer = 1, kConstantBuffer = 2, kNumberBuffer = 3; // vertex buffer slots (gen_gpu.hpp)
        constexpr std::uint32_t kFirstNumbers = 8192; // groups; 32 KB

        WGPUBuffer makeBuffer(std::uint64_t size, WGPUBufferUsage usage, const char* label)
        {
            WGPUBufferDescriptor d = WGPU_BUFFER_DESCRIPTOR_INIT;
            d.label = { label, WGPU_STRLEN };
            d.size = size;
            d.usage = usage | WGPUBufferUsage_CopyDst;
            return wgpuDeviceCreateBuffer(wg::device(), &d);
        }
        // Only between two frames, and only after voidedAll(): nothing on its way to the queue names it.
        void destroy(WGPUBuffer& b)
        {
            if (!b)
                return;
            wgpuBufferDestroy(b);
            wgpuBufferRelease(b);
            b = nullptr;
        }
        // Held, so that the handle does not come back as another object while it is compared with.
        void hold(WGPUBindGroup& held, WGPUBindGroup now)
        {
            if (now)
                wgpuBindGroupAddRef(now);
            if (held)
                wgpuBindGroupRelease(held);
            held = now;
        }
    }

    struct Draws::Impl final : Recorder
    {
        // What the browser said of the recordings. Shared with the callbacks, which may come after this object has gone.
        using Said = std::vector<std::pair<std::uint32_t, bool>>;
        struct Question
        {
            std::shared_ptr<Said> said;
            std::uint32_t number;
        };

        Gpu& gpu;
        RecordPlan plan;
        DrawList list;
        Counts counts;
        OmwWgpu::GenAccess::PassShape shape; // serial 0: no pass was seen yet
        WGPUBindGroup frame = nullptr, pass = nullptr, later = nullptr;
        WGPUBuffer arguments = nullptr, numbers = nullptr;
        std::uint32_t argumentsMade = 0; // DrawList::generation() they were made for
        std::uint32_t argumentsRoom = 0; // and its capacity()
        std::uint32_t numbersMade = 0, highestSlot = 0;
        std::uint32_t last = 0;
        int complaints = 0;
        std::unordered_map<std::uint32_t, WGPURenderBundle> bundles;
        std::shared_ptr<Said> said = std::make_shared<Said>();
        // scratch
        std::vector<DrawBinding> bindings;
        std::vector<std::uint64_t> pipelines;
        std::vector<std::uint32_t> order;
        std::vector<WGPURenderBundle> running;

        explicit Impl(Gpu& g)
            : gpu(g)
        {
        }
        ~Impl() override
        {
            for (const auto& [number, bundle] : bundles)
                wgpuRenderBundleRelease(bundle);
            hold(frame, nullptr);
            hold(pass, nullptr);
            hold(later, nullptr);
            // Released, not destroyed: this may be the middle of a frame.
            if (arguments)
                wgpuBufferRelease(arguments);
            if (numbers)
                wgpuBufferRelease(numbers);
        }

        // ---- Recorder -------------------------------------------------------------------------------------------------------------
        double nowMs() override { return emscripten_get_now(); }

        void takeChecked(Said& out) override
        {
            out.clear();
            out.swap(*said);
        }

        void drop(std::uint32_t number) override
        {
            const auto it = bundles.find(number);
            if (it == bundles.end())
                return;
            wgpuRenderBundleRelease(it->second);
            bundles.erase(it);
        }

        std::uint32_t record(const GroupHandle& h, const std::vector<Part>& parts, std::size_t& from) override
        {
            if (!shape.serial || !frame || !pass || !arguments || !numbers)
                return 0;
            bindings.assign(parts.size(), DrawBinding());
            for (std::size_t k = 0; k < parts.size(); ++k)
            {
                const std::size_t p = (from + k) % parts.size();
                if (!gpu.draw(parts[p], bindings[p]))
                {
                    from = p;
                    return 0;
                }
            }
            for (std::uint32_t p = 0; p < parts.size(); ++p)
                if (list.place(h, p) == kNone
                    || !list.setShape(h, p, bindings[p].indexCount, bindings[p].firstIndex, bindings[p].baseVertex))
                    return 0;
            pipelines.clear();
            for (const DrawBinding& b : bindings)
                pipelines.push_back(reinterpret_cast<std::uintptr_t>(b.pipeline));
            if (std::any_of(bindings.begin(), bindings.end(), [](const DrawBinding& b) { return b.inOrder; }))
            {
                order.resize(parts.size()); // the ground: each later pass needs the first one's depth and adds to its colour
                std::iota(order.begin(), order.end(), 0u);
            }
            else
                drawOrder(pipelines, order);

            WGPUTextureFormat colours[4];
            for (std::size_t i = 0; i < shape.colorCount && i < 4; ++i)
                colours[i] = OmwWgpu::wgpuFormat(shape.colors[i]);
            WGPURenderBundleEncoderDescriptor d = WGPU_RENDER_BUNDLE_ENCODER_DESCRIPTOR_INIT;
            d.label = { "omw-gen-group", WGPU_STRLEN };
            d.colorFormatCount = shape.colorCount;
            d.colorFormats = colours;
            d.depthStencilFormat = OmwWgpu::wgpuFormat(shape.depth);
            d.sampleCount = shape.samples;

            wgpuDevicePushErrorScope(wg::device(), WGPUErrorFilter_Validation);
            WGPURenderBundleEncoder e = wgpuDeviceCreateRenderBundleEncoder(wg::device(), &d);
            // Nothing is bound when a bundle begins.
            wgpuRenderBundleEncoderSetBindGroup(e, Bind_Frame, frame, 0, nullptr);
            wgpuRenderBundleEncoderSetBindGroup(e, Bind_Pass, pass, 0, nullptr);
            if (later)
                wgpuRenderBundleEncoderSetBindGroup(e, Bind_Later, later, 0, nullptr);
            wgpuRenderBundleEncoderSetVertexBuffer(e, kNumberBuffer, numbers, std::uint64_t(4) * h.slot, 4);
            DrawBinding bound;
            bool constantBound = false, perDrawBound = false;
            for (const std::uint32_t p : order)
            {
                const DrawBinding& b = bindings[p];
                if (b.pipeline != bound.pipeline)
                    wgpuRenderBundleEncoderSetPipeline(e, b.pipeline);
                if (b.material != bound.material)
                    wgpuRenderBundleEncoderSetBindGroup(e, Bind_Material, b.material, 0, nullptr);
                if (b.readsPerDraw
                    && (!perDrawBound || b.vertices != bound.vertices || b.perDrawOffset != bound.perDrawOffset))
                {
                    wgpuRenderBundleEncoderSetVertexBuffer(e, kPerDrawBuffer, b.vertices, b.perDrawOffset, WGPU_WHOLE_SIZE);
                    perDrawBound = true;
                }
                if (b.vertices != bound.vertices)
                    wgpuRenderBundleEncoderSetVertexBuffer(e, 0, b.vertices, 0, WGPU_WHOLE_SIZE);
                if (b.constant && !constantBound)
                {
                    wgpuRenderBundleEncoderSetVertexBuffer(e, kConstantBuffer, b.constant, 0, 16);
                    constantBound = true;
                }
                if (b.indices != bound.indices || b.indexFormat != bound.indexFormat)
                    wgpuRenderBundleEncoderSetIndexBuffer(e, b.indices, b.indexFormat, 0, WGPU_WHOLE_SIZE);
                wgpuRenderBundleEncoderDrawIndexedIndirect(
                    e, arguments, std::uint64_t(list.place(h, p)) * sizeof(GpuDrawArgs));
                bound = b;
            }
            WGPURenderBundle bundle = wgpuRenderBundleEncoderFinish(e, nullptr);
            wgpuRenderBundleEncoderRelease(e);
            if (++last == 0)
                ++last;
            WGPUPopErrorScopeCallbackInfo pop = WGPU_POP_ERROR_SCOPE_CALLBACK_INFO_INIT;
            pop.mode = WGPUCallbackMode_AllowSpontaneous;
            pop.callback = [](WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView message, void* u, void*) {
                const std::unique_ptr<Question> q(static_cast<Question*>(u));
                const bool good = status == WGPUPopErrorScopeStatus_Success && type == WGPUErrorType_NoError;
                q->said->push_back({ q->number, good });
                static int told = 0;
                if (!good && message.data && ++told <= 5)
                    std::printf("[gpu] new path: a group stays on the old one: %.*s\n",
                        static_cast<int>(message.length == WGPU_STRLEN ? std::char_traits<char>::length(message.data)
                                                                      : message.length),
                        message.data);
            };
            pop.userdata1 = new Question{ said, last };
            wgpuDevicePopErrorScope(wg::device(), pop);
            bundles.emplace(last, bundle);
            return last;
        }

        // ---- buffers ----------------------------------------------------------------------------------------------------------------
        void makeBuffers()
        {
            if (list.capacity() && (!arguments || argumentsMade != list.generation()))
            {
                destroy(arguments);
                const std::uint64_t size = std::uint64_t(list.capacity()) * sizeof(GpuDrawArgs);
                arguments = makeBuffer(size, WGPUBufferUsage_Indirect, "omw-gen-arguments");
                wgpuQueueWriteBuffer(wg::queue(), arguments, 0, list.data(), size);
                argumentsMade = list.generation();
                argumentsRoom = list.capacity();
                plan.voidedAll();
            }
            if (!numbers || highestSlot >= numbersMade)
            {
                destroy(numbers);
                numbersMade = std::max(numbersMade, kFirstNumbers);
                while (highestSlot >= numbersMade)
                    numbersMade *= 2;
                std::vector<std::uint32_t> count(numbersMade);
                for (std::uint32_t i = 0; i < numbersMade; ++i)
                    count[i] = i;
                numbers = makeBuffer(std::uint64_t(4) * numbersMade, WGPUBufferUsage_Vertex, "omw-gen-numbers");
                wgpuQueueWriteBuffer(wg::queue(), numbers, 0, count.data(), std::uint64_t(4) * numbersMade);
                plan.voidedAll();
            }
        }
    };

    Draws::Draws(Gpu& gpu)
        : mImpl(std::make_unique<Impl>(gpu))
    {
    }
    Draws::~Draws() = default;

    void Draws::apply(const WorldChanges& changes)
    {
        Impl& I = *mImpl;
        I.plan.apply(changes, I);
        I.list.apply(changes);
        if (changes.everythingLeft)
        {
            // Perhaps another device by now.
            I.highestSlot = 0;
            I.argumentsRoom = 0; // the next step() makes them again
            if (I.numbers)
                wgpuBufferRelease(I.numbers);
            I.numbers = nullptr;
        }
        for (const WorldChanges::Enter& in : changes.entered)
            if (in.handle.slot != kNone)
                I.highestSlot = std::max(I.highestSlot, in.handle.slot);
    }

    void Draws::material(const std::vector<Answer>& answers)
    {
        for (const Answer& a : answers)
            mImpl->plan.material(a);
    }
    void Draws::voidedAll() { mImpl->plan.voidedAll(); }
    void Draws::paged(bool walked) { mImpl->plan.paged(walked); }

    void Draws::step(WGPUBindGroup frame, WGPUBindGroup pass, double limitMs, std::vector<Answer>& out, WGPUBindGroup later)
    {
        Impl& I = *mImpl;
        if (frame != I.frame || pass != I.pass || later != I.later)
        {
            hold(I.frame, frame);
            hold(I.pass, pass);
            hold(I.later, later);
            I.plan.voidedAll();
        }
        I.makeBuffers();
        I.plan.step(I, limitMs, out);
        I.counts.plan = I.plan.counts();
    }

    bool Draws::readyFor(const OmwWgpu::GenAccess::PassShape& shape) const
    {
        return shape.serial != 0 && shape.serial == mImpl->shape.serial && mImpl->plan.caughtUp();
    }

    void Draws::run(WGPURenderPassEncoder encoder, const OmwWgpu::GenAccess::PassShape& shape, const GroupsInView& groups,
        const std::vector<PartInView>& parts)
    {
        Impl& I = *mImpl;
        const double start = I.nowMs();
        RecordPlan::Counts kept = I.counts.plan;
        I.counts = Counts();
        I.counts.plan = kept;
        const bool sameShape = shape.serial == I.shape.serial;
        if (!sameShape)
            I.plan.voidedAll(); // recorded for another pass: running one here would cost the frame
        I.shape = shape;
        if (I.arguments)
        {
            // The list may have outgrown the buffer since the last step(): groups that came in then lie past its end and are not
            // recorded yet. All others are where they were, and their recordings name this buffer.
            const DrawList::Shown shown = I.list.show(parts);
            const std::uint32_t end = std::min(shown.first + shown.count, I.argumentsRoom);
            if (shown.first < end)
            {
                I.counts.written = end - shown.first;
                wgpuQueueWriteBuffer(wg::queue(), I.arguments, std::uint64_t(shown.first) * sizeof(GpuDrawArgs),
                    I.list.data() + shown.first, std::size_t(I.counts.written) * sizeof(GpuDrawArgs));
            }
            I.counts.missing = shown.missing;
            I.running.clear();
            for (const std::uint32_t slot : groups.slots)
            {
                const auto it = sameShape ? I.bundles.find(I.plan.recording(slot)) : I.bundles.end();
                if (it == I.bundles.end())
                    ++I.counts.missing;
                else
                    I.running.push_back(it->second);
            }
            if (encoder && !I.running.empty())
            {
                wgpuRenderPassEncoderExecuteBundles(encoder, I.running.size(), I.running.data());
                I.counts.ran = static_cast<std::uint32_t>(I.running.size());
                I.counts.draws = shown.draws;
                I.counts.triangles = shown.triangles;
            }
        }
        else
            I.counts.missing = static_cast<std::uint32_t>(groups.slots.size());
        if (I.counts.missing && I.complaints < 5)
        {
            ++I.complaints;
            std::printf("[gpu] new path: %u claimed groups or parts in view could not be drawn this frame\n", I.counts.missing);
        }
        I.counts.runMs = I.nowMs() - start;
    }

    const Draws::Counts& Draws::counts() const { return mImpl->counts; }

    bool Draws::ran(std::uint32_t slot) const
    {
        return mImpl->counts.ran != 0 && mImpl->bundles.count(mImpl->plan.recording(slot)) != 0;
    }
}
