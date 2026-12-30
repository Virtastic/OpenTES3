// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 1: the buffers of bind group 0 and their contents (docs/webgpu-engine/PLAN.md). Main thread.
#pragma once

#include "gen_frame.hpp"

#include <webgpu/webgpu.h>

namespace omw::gen
{
    class FrameGpu
    {
    public:
        FrameGpu() = default;
        ~FrameGpu();
        FrameGpu(const FrameGpu&) = delete;
        FrameGpu& operator=(const FrameGpu&) = delete;

        // Between two frames, before the bundles are recorded: places for so many groups. More of them come into view only in a
        // later frame, so a buffer never changes under a frame that has begun.
        void room(std::uint32_t groups);

        // Every write goes to the queue, so it is there before the frame's draws, whenever in the frame it is made.
        void blocks(const float (&frame)[kFrameFloats], const GpuFrameBlock2& frame2);
        void lights(const FrameLights&);
        void groups(GroupStore&, GroupStore::Range matrices);

        // The device is there and every buffer could be made.
        bool ready();
        // The device is lost: its buffers are not released, and made again on demand.
        void deviceLost();

        WGPUBuffer frame = nullptr, frame2 = nullptr, matrices = nullptr, lightColumns = nullptr, lists = nullptr;
        // Another number: another buffer than before stands in one of the five, and what names the old one is void. Two
        // buffers grow with the number of groups, by doubling; the others never change.
        std::uint32_t version = 0;

    private:
        std::uint32_t mGroups = 0;
        bool mAllLists = true; // the buffer is new
        bool mFailed = false;
    };
}
