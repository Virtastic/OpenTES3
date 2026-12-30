// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_lights_cluster_gpu.hpp.
#include "gen_lights_cluster_gpu.hpp"

#include "../wg_device.hpp"

#include <cstdio>

namespace omw::gen
{
    ManyLamps::~ManyLamps()
    {
        for (Table& t : mTables)
            if (t.buffer)
                wgpuBufferRelease(t.buffer); // released, not destroyed: a recorded frame may still name it
    }

    void ManyLamps::deviceLost()
    {
        for (Table& t : mTables)
            t.buffer = nullptr;
        mFailed = false;
    }

    bool ManyLamps::ready(ViewKind view)
    {
        WGPUBuffer& buffer = mTables[index(view)].buffer;
        if (buffer)
            return true;
        if (mFailed || !omw::wg::device())
            return false;
        WGPUBufferDescriptor d = {};
        d.label = { "gen lamp cells", WGPU_STRLEN };
        d.size = kCellBufferSize; // the most it can be: another buffer would void every bundle
        d.usage = WGPUBufferUsage_Storage | WGPUBufferUsage_CopyDst;
        buffer = wgpuDeviceCreateBuffer(omw::wg::device(), &d);
        mFailed = !buffer;
        return !mFailed;
    }

    void ManyLamps::write(const View& view, const FrameLights& lights)
    {
        if (!ready(view.kind))
            return;
        Table& t = mTables[index(view.kind)];
        t.cells.build(view.projection, lights.gpu(), lights.reach(), mGrid);
        wgpuQueueWriteBuffer(omw::wg::queue(), t.buffer, 0, t.cells.words().data(), t.cells.words().size() * sizeof(std::uint32_t));
        if (t.cells.isWhole() && !mSaid)
        {
            mSaid = true;
            std::printf("[gpu] wgen: the lamps do not fit the cells: every pixel goes through all %zu (the same light, slower)\n",
                lights.reach().size());
        }
    }
}
