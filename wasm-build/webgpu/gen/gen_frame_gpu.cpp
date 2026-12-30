// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_frame_gpu.hpp.
#include "gen_frame_gpu.hpp"

#include "../wg_device.hpp"

#include <cstdio>

namespace omw::gen
{
    namespace
    {
        constexpr std::uint32_t kFirstGroups = 8192; // 1.5 MB; a doubling voids every bundle, and this is more than any place has parts

        WGPUBuffer make(const char* label, std::uint64_t size, WGPUBufferUsage usage)
        {
            WGPUBufferDescriptor d = {};
            d.label = { label, WGPU_STRLEN };
            d.size = size;
            d.usage = usage | WGPUBufferUsage_CopyDst;
            return wgpuDeviceCreateBuffer(omw::wg::device(), &d);
        }
        template <class T>
        void send(WGPUBuffer to, const T* all, std::uint32_t from, std::uint32_t end)
        {
            if (from < end)
                wgpuQueueWriteBuffer(
                    omw::wg::queue(), to, std::uint64_t(from) * sizeof(T), all + from, std::size_t(end - from) * sizeof(T));
        }
        void release(WGPUBuffer& b)
        {
            if (b)
                wgpuBufferRelease(b); // released, not destroyed: a recorded frame may still name it
            b = nullptr;
        }
    }

    FrameGpu::~FrameGpu()
    {
        for (WGPUBuffer* b : { &frame, &frame2, &matrices, &lightColumns, &lists })
            release(*b);
    }

    void FrameGpu::deviceLost()
    {
        frame = frame2 = matrices = lightColumns = lists = nullptr;
        mGroups = 0;
        mFailed = false;
        ++version;
    }

    bool FrameGpu::ready()
    {
        if (mFailed || !omw::wg::device())
            return false;
        if (!frame)
        {
            frame = make("gen frame", kFrameFloats * sizeof(float), WGPUBufferUsage_Uniform);
            frame2 = make("gen frame 2", sizeof(GpuFrameBlock2), WGPUBufferUsage_Uniform);
            lightColumns = make("gen lights", kMaxLights * sizeof(GpuLight), WGPUBufferUsage_Storage);
            ++version;
            mFailed = !frame || !frame2 || !lightColumns;
            room(kFirstGroups);
        }
        return !mFailed;
    }

    void FrameGpu::room(std::uint32_t groups)
    {
        if (mFailed || !frame || groups <= mGroups)
            return;
        std::uint32_t n = std::max(mGroups, kFirstGroups);
        while (n < groups)
            n *= 2;
        release(matrices);
        release(lists);
        matrices = make("gen groups", std::uint64_t(n) * sizeof(GpuGroupMatrices), WGPUBufferUsage_Storage);
        lists = make("gen group lights", std::uint64_t(n) * sizeof(GpuGroupLights), WGPUBufferUsage_Storage);
        mGroups = n;
        ++version;
        mAllLists = true;
        mFailed = !matrices || !lists;
        if (mFailed)
            std::printf("[gpu] wgen: a frame buffer could not be made: today's path draws everything\n");
    }

    void FrameGpu::blocks(const float (&block)[kFrameFloats], const GpuFrameBlock2& block2)
    {
        if (!ready())
            return;
        wgpuQueueWriteBuffer(omw::wg::queue(), frame, 0, block, sizeof(block));
        wgpuQueueWriteBuffer(omw::wg::queue(), frame2, 0, &block2, sizeof(block2));
    }

    void FrameGpu::lights(const FrameLights& l)
    {
        if (ready())
            send(lightColumns, l.gpu().data(), 0, static_cast<std::uint32_t>(l.gpu().size()));
    }

    void FrameGpu::groups(GroupStore& store, GroupStore::Range inView)
    {
        if (!ready())
            return;
        GroupStore::Range changed = store.takeLists();
        if (std::exchange(mAllLists, false)) // the matrices are written for those in view every frame anyway
        {
            changed.from = 0;
            changed.to = store.size();
        }
        // Whoever has no place yet gets it with the next room(), which sends every list.
        send(lists, store.listData(), changed.from, std::min(changed.to, mGroups));
        send(matrices, store.matrixData(), inView.from, std::min(inView.to, mGroups));
    }
}
