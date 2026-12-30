// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part thread: draws the claimed groups in view (docs/webgpu-engine/PLAN.md). How it does that is
// its own business: one render bundle a group, one drawIndexedIndirect a part, and one buffer of arguments of which a frame writes
// what came into view or left it. When a recording is void and when it is made again is decided in gen_record_plan.hpp.
//
// One frame, all on the main thread:
//   apply(changes);  material(its answers);  step(...), between two frames, before the changes of the next frame are applied
//   (combine both answers with worse());  OSG's cull with the view test;  run(...) inside the open scene pass, before the submit.
#pragma once

#include "gen_draws.hpp"
#include "gen_gpu.hpp"
#include "gen_record_plan.hpp"

#include <memory>

namespace omw::gen
{
    class Draws
    {
    public:
        explicit Draws(Gpu& gpu);
        ~Draws();
        Draws(const Draws&) = delete;
        Draws& operator=(const Draws&) = delete;

        // A lost device comes as everythingLeft: the buffers are made again.
        void apply(const WorldChanges& changes);

        // What GroupAnswers::refresh() told, all of it, each time. A group is recorded only while it is Ready there; any other
        // answer voids its recording in the next step().
        void material(const std::vector<Answer>& answers);
        // Taken note of; the frame that is being drawn still draws the groups, the one after the next step() does not.
        void voidedAll();
        void paged(bool walked); // RecordPlan::paged()

        // `frame` and `pass`: bind groups 0 and 2 (Gpu::frameGroup, passGroup); `later`: 3, if the pipelines have one (LampOptions::shadows).
        // Another handle than last time voids everything.
        // Records for `limitMs` at most, but at least one group. `out`: the groups whose answer has changed.
        void step(WGPUBindGroup frame, WGPUBindGroup pass, double limitMs, std::vector<Answer>& out, WGPUBindGroup later = nullptr);

        // Whoever was Ready before the scene pass changed its shape is so again. The mask of the claimed groups stays 0 until then.
        bool readyFor(const OmwWgpu::GenAccess::PassShape& shape) const;

        // Call it every frame in which the scene pass is opened, also with nothing in view: it learns the shape here. Leaves the
        // encoder with nothing bound.
        void run(WGPURenderPassEncoder encoder, const OmwWgpu::GenAccess::PassShape& shape, const GroupsInView& groups,
            const std::vector<PartInView>& parts);

        struct Counts
        {
            RecordPlan::Counts plan; // of the last step()
            // of the last run()
            std::uint32_t ran = 0; // groups
            std::uint32_t draws = 0; // parts in view
            std::uint64_t triangles = 0;
            std::uint32_t missing = 0; // in view and claimed, but without a recording or a shape: a fault of the claiming
            std::uint32_t written = 0; // arguments
            double runMs = 0;
        };
        const Counts& counts() const;
        // Did the last run() draw this group, one of those it was given? False for all of them when counts().ran is 0.
        bool ran(std::uint32_t slot) const;

    private:
        struct Impl;
        std::unique_ptr<Impl> mImpl;
    };
}
