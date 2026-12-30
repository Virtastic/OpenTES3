// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// gen/gen_record.cpp whole, against a made-up browser on the host: it keeps what every bundle names, refuses a frame that names
// something destroyed, and reads the arguments as they lie in the buffer when the frame is submitted. No picture, no real WebGPU.
// By hand, because the repository has no webgpu.h (any copy of emdawnwebgpu's will do; and an emscripten.h with emscripten_get_now):
//   c++ -std=c++17 -g -fsanitize=address,undefined -I <dir of webgpu/webgpu.h> -I <dir of emscripten.h> record-fake.cpp ../gen_record.cpp
#include "../../test/check.hpp"
#include "../../wg_device.hpp"
#include "../gen_join.hpp"
#include "../gen_record.hpp"

#include <emscripten.h>

#include <cstring>
#include <map>
#include <random>
#include <set>

// ---- the browser ------------------------------------------------------------------------------------------------------------------------
struct WGPUBufferImpl
{
    int refs = 1;
    bool alive = true;
    std::vector<unsigned char> bytes;
};
struct WGPUBindGroupImpl
{
    int refs = 1;
};
struct WGPURenderPipelineImpl
{
    int id = 0;
};
struct Drawn
{
    std::uint32_t slot; // read from the buffer of numbers
    WGPURenderPipeline pipeline;
    WGPUBindGroup material;
    WGPUBuffer arguments;
    std::uint64_t offset;
};
struct WGPURenderBundleImpl
{
    int refs = 1;
    std::uint32_t samples = 0;
    bool valid = true;
    std::set<WGPUBuffer> buffers;
    std::vector<Drawn> draws;
};
struct WGPURenderBundleEncoderImpl
{
    WGPURenderBundleImpl made;
    WGPUBindGroup groups[4] = {};
    WGPUBuffer vertex[4] = {}, index = nullptr;
    std::uint64_t numberAt = 0;
    WGPURenderPipeline pipeline = nullptr;
};
struct WGPURenderPassEncoderImpl
{
    std::uint32_t samples = 1;
    std::vector<WGPURenderBundle> ran;
};

namespace
{
    double now = 0;
    int faults = 0, bundlesAlive = 0;
    bool scopeOpen = false, scopeError = false, breakNext = false;
    std::vector<WGPUPopErrorScopeCallbackInfo> answers; // given at the end of the frame
    std::vector<bool> answerIs;
    std::vector<WGPUBufferImpl*> allBuffers;
    void fault(const char* what)
    {
        if (++faults <= 5)
            std::printf("browser: %s\n", what);
    }
}
double emscripten_get_now() { return now += 0.05; }
WGPUDevice omw::wg::device() { return nullptr; }
WGPUQueue omw::wg::queue() { return nullptr; }
WGPUTextureFormat OmwWgpu::wgpuFormat(OmwWgpu::TexFormat) { return WGPUTextureFormat_RGBA8Unorm; }

extern "C"
{
    WGPUBuffer wgpuDeviceCreateBuffer(WGPUDevice, const WGPUBufferDescriptor* d)
    {
        auto* b = new WGPUBufferImpl;
        b->bytes.resize(d->size);
        allBuffers.push_back(b);
        return b;
    }
    void wgpuBufferDestroy(WGPUBuffer b) { b->alive = false; }
    void wgpuBufferRelease(WGPUBuffer b) { --b->refs; }
    void wgpuQueueWriteBuffer(WGPUQueue, WGPUBuffer b, std::uint64_t at, const void* data, std::size_t size)
    {
        if (!b->alive || at + size > b->bytes.size())
            return fault("a write that does not fit");
        std::memcpy(b->bytes.data() + at, data, size);
    }
    void wgpuBindGroupAddRef(WGPUBindGroup g) { ++g->refs; }
    void wgpuBindGroupRelease(WGPUBindGroup g) { --g->refs; }
    void wgpuDevicePushErrorScope(WGPUDevice, WGPUErrorFilter)
    {
        if (scopeOpen)
            fault("a scope in a scope");
        scopeOpen = true;
        scopeError = false;
    }
    WGPUFuture wgpuDevicePopErrorScope(WGPUDevice, WGPUPopErrorScopeCallbackInfo cb)
    {
        scopeOpen = false;
        answers.push_back(cb);
        answerIs.push_back(!scopeError);
        return {};
    }
    WGPURenderBundleEncoder wgpuDeviceCreateRenderBundleEncoder(WGPUDevice, const WGPURenderBundleEncoderDescriptor* d)
    {
        auto* e = new WGPURenderBundleEncoderImpl;
        e->made.samples = d->sampleCount;
        return e;
    }
    void wgpuRenderBundleEncoderSetBindGroup(WGPURenderBundleEncoder e, uint32_t i, WGPUBindGroup g, size_t, const uint32_t*) { e->groups[i] = g; }
    void wgpuRenderBundleEncoderSetVertexBuffer(WGPURenderBundleEncoder e, uint32_t slot, WGPUBuffer b, uint64_t at, uint64_t)
    {
        e->vertex[slot] = b;
        if (slot == 3)
            e->numberAt = at;
    }
    void wgpuRenderBundleEncoderSetIndexBuffer(WGPURenderBundleEncoder e, WGPUBuffer b, WGPUIndexFormat, uint64_t, uint64_t) { e->index = b; }
    void wgpuRenderBundleEncoderSetPipeline(WGPURenderBundleEncoder e, WGPURenderPipeline p) { e->pipeline = p; }
    void wgpuRenderBundleEncoderDrawIndexedIndirect(WGPURenderBundleEncoder e, WGPUBuffer a, uint64_t offset)
    {
        if (!e->groups[0] || !e->groups[1] || !e->groups[2] || !e->vertex[0] || !e->vertex[3] || !e->index || !e->pipeline || !a)
            return fault("a draw with something not bound");
        if (offset + 20 > a->bytes.size() || e->numberAt + 4 > e->vertex[3]->bytes.size())
            return fault("a draw past the end of a buffer");
        e->made.buffers.insert({ e->vertex[0], e->vertex[3], e->index, a });
        std::uint32_t slot;
        std::memcpy(&slot, e->vertex[3]->bytes.data() + e->numberAt, 4);
        e->made.draws.push_back({ slot, e->pipeline, e->groups[1], a, offset });
    }
    WGPURenderBundle wgpuRenderBundleEncoderFinish(WGPURenderBundleEncoder e, const WGPURenderBundleDescriptor*)
    {
        auto* b = new WGPURenderBundleImpl(e->made);
        ++bundlesAlive;
        for (WGPUBuffer x : b->buffers)
            b->valid &= x->alive;
        if (breakNext)
            b->valid = false;
        breakNext = false;
        if (!b->valid)
            scopeError = true;
        return b;
    }
    void wgpuRenderBundleEncoderRelease(WGPURenderBundleEncoder e) { delete e; }
    void wgpuRenderBundleRelease(WGPURenderBundle b)
    {
        if (--b->refs == 0)
        {
            delete b;
            --bundlesAlive;
        }
    }
    void wgpuRenderPassEncoderExecuteBundles(WGPURenderPassEncoder p, size_t n, const WGPURenderBundle* b)
    {
        for (size_t i = 0; i < n; ++i)
        {
            if (!b[i]->valid || b[i]->samples != p->samples)
                fault("a faulty bundle, or one for another pass");
            ++b[i]->refs;
            p->ran.push_back(b[i]);
        }
    }
}

// ---- part material --------------------------------------------------------------------------------------------------------------------------
using namespace omw::gen;
namespace
{
    WGPUBuffer arena = nullptr, indices = nullptr;
    std::set<std::uint64_t> there; // geometries on the card
    WGPURenderPipelineImpl pipelines[3];
    WGPUBindGroupImpl materials[5];
}
struct Gpu::Impl
{
};
Gpu::Gpu(OmwWgpu::GenAccess&, MaterialTable&) {}
Gpu::~Gpu() = default;
Readiness Gpu::pipeline(const MaterialDesc&, const Mesh& m) { return there.count(m.geometryId) ? Readiness::Ready : Readiness::Waiting; }
Readiness Gpu::texture(std::uint64_t) { return Readiness::Ready; }
bool Gpu::draw(const Part& p, DrawBinding& b)
{
    const std::uint64_t id = p.mesh.geometryId;
    if (!there.count(id))
        return false;
    b.pipeline = &pipelines[id % 3];
    b.material = &materials[id % 5];
    b.vertices = arena;
    b.indices = indices;
    b.readsPerDraw = id % 7 == 0;
    b.perDrawOffset = id * 4;
    b.indexCount = static_cast<std::uint32_t>(3 * id);
    b.firstIndex = static_cast<std::uint32_t>(1000 * id); // tells the test which shape was drawn
    b.baseVertex = static_cast<std::int32_t>(id);
    return true;
}

namespace
{
    WGPUBuffer newBuffer(std::uint64_t size)
    {
        WGPUBufferDescriptor d = WGPU_BUFFER_DESCRIPTOR_INIT;
        d.size = size;
        return wgpuDeviceCreateBuffer(nullptr, &d);
    }

    // Frames as the lead's glue makes them: answers, step, changes, cull of the claimed groups, run, submit, then what went is
    // destroyed. The answers are part material's own (GroupAnswers) and the lead's (JoinedAnswers).
    void play(std::uint32_t seed, int frames, std::uint32_t slots, bool rough)
    {
        std::mt19937 rnd(seed);
        const auto one = [&](std::uint32_t n) { return static_cast<std::uint32_t>(rnd() % n); };
        MaterialTable table;
        alignas(16) static unsigned char door[sizeof(OmwWgpu::GenAccess)]; // never looked at
        alignas(Gpu) static unsigned char room[sizeof(Gpu)];
        Gpu& gpu = *new (room) Gpu(*reinterpret_cast<OmwWgpu::GenAccess*>(door), table);
        auto draws = std::make_unique<Draws>(gpu);
        GroupAnswers answersOf;
        JoinedAnswers joined;
        const MaterialHandle material = table.acquire(MaterialDesc());
        arena = newBuffer(4096);
        indices = newBuffer(4096);
        auto* frameGroup = new WGPUBindGroupImpl;
        auto* passGroup = new WGPUBindGroupImpl;
        std::vector<WGPUBindGroupImpl*> groupsMade{ frameGroup, passGroup };
        there.clear();
        for (std::uint64_t id = 1; id <= 60; ++id)
            there.insert(id);

        struct In
        {
            GroupHandle h;
            std::vector<std::uint64_t> shapes;
            bool claimed = false, faulty = false;
        };
        std::map<std::uint32_t, In> in;
        std::vector<Answer> out;
        OmwWgpu::GenAccess::PassShape shape;
        shape.colorCount = 1;
        shape.serial = 1;
        std::uint32_t serial = 0;
        bool masked = false, grew = false;
        std::uint64_t drawn = 0, expected = 0, maskedFrames = 0;
        int wrong = 0;
        const int before = faults;
        for (int f = 0; f < frames; ++f)
        {
            answersOf.refresh(table, gpu, out);
            draws->material(out);
            joined.tell(JoinedAnswers::Material, out);
            breakNext = rough && one(50) == 0;
            draws->step(frameGroup, passGroup, 0.4, out);
            breakNext = false;
            joined.tell(JoinedAnswers::Recording, out);
            joined.take(out);
            for (const Answer& a : out)
                if (in.count(a.group.slot) && in[a.group.slot].h == a.group)
                    in[a.group.slot].claimed = a.state == Readiness::Ready;

            WorldChanges c;
            // Later a whole place comes in at once, while others are drawn: the arguments outgrow their buffer in that very frame.
            const bool place = slots > 1000 && f == frames / 2;
            const int enter = f == 0 || place ? static_cast<int>(slots / 2) : one(4) == 0 ? 1 + one(4) : 0;
            masked = masked && !place;
            if (rough && one(400) == 0)
            {
                c.everythingLeft = true;
                in.clear();
            }
            std::set<std::uint32_t> used;
            for (int k = 0; k < enter; ++k)
            {
                const std::uint32_t slot = one(slots);
                if (!used.insert(slot).second)
                    continue;
                if (in.count(slot))
                    c.left.push_back(in[slot].h);
                In& g = in[slot] = In();
                g.h.slot = slot;
                g.h.serial = ++serial;
                c.entered.emplace_back();
                c.entered.back().handle = g.h;
                for (std::uint32_t p = 0, n = 1 + one(6); p < n; ++p)
                {
                    g.shapes.push_back(one(60) + 1);
                    c.entered.back().group.parts.emplace_back();
                    c.entered.back().group.parts.back().mesh.geometryId = g.shapes.back();
                    c.entered.back().group.parts.back().material = material;
                }
            }
            if (c.everythingLeft)
                answersOf.everythingLeft();
            for (const GroupHandle& h : c.left)
                answersOf.left(h);
            for (const WorldChanges::Enter& e : c.entered)
                answersOf.enter(e.handle, e.group);
            joined.apply(c);
            draws->apply(c);

            // The shape of the pass changes: the old path draws everything until the recorder has caught up.
            if (rough && one(150) == 0)
            {
                ++shape.serial;
                shape.samples = shape.samples == 1 ? 4 : 1;
                masked = true;
            }
            else if (masked && draws->readyFor(shape))
                masked = false;
            maskedFrames += masked;

            GroupsInView view;
            std::vector<PartInView> parts;
            std::multiset<std::tuple<std::uint32_t, std::uint32_t>> want; // slot, first index
            if (!masked)
                for (const auto& [slot, g] : in)
                    if (g.claimed && one(3) != 0)
                    {
                        bool any = false;
                        for (std::uint32_t p = 0; p < g.shapes.size(); ++p)
                            if (one(3) != 0)
                            {
                                parts.push_back({ slot, p });
                                want.insert({ slot, static_cast<std::uint32_t>(1000 * g.shapes[p]) });
                                any = true;
                            }
                        if (any)
                            view.slots.push_back(slot);
                    }
            WGPURenderPassEncoderImpl pass;
            pass.samples = shape.samples;
            draws->run(&pass, shape, view, parts);
            // While the frame is drawn something goes. It is destroyed after the submit.
            std::vector<WGPUBuffer> dying;
            if (one(6) == 0)
            {
                const std::uint64_t id = one(60) + 1;
                if (!there.erase(id))
                    there.insert(id);
                else
                    answersOf.meshGone(id);
            }
            if (rough && (one(120) == 0 || (grew && one(3) == 0))) // arenas like to grow in frames that follow each other
            {
                dying.push_back(arena);
                arena = newBuffer(4096);
                answersOf.again();
                grew = true;
            }
            else
                grew = false;
            // The submit: every buffer that is named must be alive, and the arguments are what they are now.
            std::multiset<std::tuple<std::uint32_t, std::uint32_t>> got;
            for (WGPURenderBundle b : pass.ran)
            {
                for (WGPUBuffer x : b->buffers)
                    if (!x->alive)
                        fault("a submit that names a destroyed buffer");
                for (const Drawn& d : b->draws)
                {
                    GpuDrawArgs a;
                    std::memcpy(&a, d.arguments->bytes.data() + d.offset, 20);
                    if (a.instanceCount == 1)
                    {
                        got.insert({ d.slot, a.firstIndex });
                        const std::uint32_t id = a.firstIndex / 1000;
                        wrong += a.indexCount != 3 * id || a.baseVertex != static_cast<std::int32_t>(id) || d.pipeline != &pipelines[id % 3]
                            || d.material != &materials[id % 5];
                    }
                    else
                        wrong += a.instanceCount != 0;
                }
                wgpuRenderBundleRelease(b);
            }
            wrong += got != want || draws->counts().missing != 0 || draws->counts().draws != want.size();
            drawn += got.size();
            expected += want.size();
            for (WGPUBuffer b : dying)
                wgpuBufferDestroy(b);
            if (rough && one(200) == 0)
            {
                groupsMade.push_back(new WGPUBindGroupImpl);
                (one(2) ? frameGroup : passGroup) = groupsMade.back();
            }
            // The browser answers one to two frames later.
            if (one(2) == 0)
            {
                for (std::size_t k = 0; k < answers.size(); ++k)
                    answers[k].callback(WGPUPopErrorScopeStatus_Success, answerIs[k] ? WGPUErrorType_NoError : WGPUErrorType_Validation,
                        { "made up", 7 }, answers[k].userdata1, answers[k].userdata2);
                answers.clear();
                answerIs.clear();
            }
        }
        std::printf("seed %u: %llu draws in %d frames, %llu frames masked\n", seed, static_cast<unsigned long long>(drawn), frames,
            static_cast<unsigned long long>(maskedFrames));
        CHECK(wrong == 0);
        CHECK(faults == before);
        CHECK(drawn == expected && drawn > static_cast<std::uint64_t>(frames));
        if (slots < 1000) // thousands of groups take longer than these few frames at 0.4 ms each
            CHECK(maskedFrames < static_cast<std::uint64_t>(frames) / 3);
        draws.reset();
        for (std::size_t k = 0; k < answers.size(); ++k) // they come after the object has gone
            answers[k].callback(WGPUPopErrorScopeStatus_Success, WGPUErrorType_NoError, { nullptr, 0 }, answers[k].userdata1, nullptr);
        answers.clear();
        answerIs.clear();
        CHECK(bundlesAlive == 0);
        for (WGPUBindGroupImpl* g : groupsMade)
        {
            CHECK(g->refs == 1);
            delete g;
        }
        gpu.~Gpu();
        for (WGPUBufferImpl* b : allBuffers)
            delete b;
        allBuffers.clear();
    }
}

int main()
{
    play(1, 3000, 40, false);
    for (std::uint32_t seed = 2; seed < 8; ++seed)
        play(seed, 3000, 60, true);
    play(9, 300, 9000, true); // more slots than numbers, more parts than places: both buffers grow
    return CHECK_DONE();
}
