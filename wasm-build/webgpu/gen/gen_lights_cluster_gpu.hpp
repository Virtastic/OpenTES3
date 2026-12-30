// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, part light: the lamps by cell (gen_lights_cluster.hpp) in the frame. One object, made only with the
// switch on; without it nothing of this exists and step 1 is as it was. Main thread.
//
//   apply()  with the world's changes, beside GroupStore's
//   lists()  in place of World::lights()
//   write()  after FrameLights::set(), before the bundles run
// The records of the groups are the same for every view; the cells are a view's own, so each has its table. buffer(view) goes to bind
// group 0, binding kCellBinding, fragment stage, read-only storage, at least sizeof(GpuCellHead) bytes. Every shader copy that is used
// goes through lampCellsWgsl() first.
#pragma once

#include "gen_frame.hpp"
#include "gen_lights_cluster.hpp"
#include "world.hpp"

#include <webgpu/webgpu.h>

namespace omw::gen
{
    enum class LampMode : std::uint8_t
    {
        Lists, // step 1: one list a group
        ByCell, // the same light, looked up by cell
        All, // and no group loses a lamp any more
    };

    class ManyLamps
    {
    public:
        explicit ManyLamps(LampMode mode, CellGrid grid = {})
            : mMode(mode)
            , mGrid(grid)
        {
        }
        ~ManyLamps();
        ManyLamps(const ManyLamps&) = delete;
        ManyLamps& operator=(const ManyLamps&) = delete;

        bool ready(ViewKind view = ViewKind::Main); // the device is there and the view's buffer could be made
        void deviceLost(); // it is not released, and made again on demand

        void apply(const WorldChanges& changes)
        {
            if (mMode == LampMode::All)
                mAll.apply(changes);
        }
        void lists(World& world, const std::vector<LightReach>& reach, std::vector<GroupLightsWrite>& out)
        {
            if (mMode == LampMode::All)
                return mAll.lists(reach, out);
            world.lights(reach, out);
            for (GroupLightsWrite& w : out)
                byCell(w.list);
        }
        // Into the queue, so it is there before the frame's passes.
        void write(const View& view, const FrameLights& lights);

        const LampCells& cells(ViewKind view = ViewKind::Main) const { return mTables[index(view)].cells; }
        // Null before ready(). The same as long as the device lives.
        WGPUBuffer buffer(ViewKind view = ViewKind::Main) const { return mTables[index(view)].buffer; }

    private:
        struct Table
        {
            LampCells cells;
            WGPUBuffer buffer = nullptr;
        };
        static constexpr std::size_t kViews = std::size_t(ViewKind::WaterRefraction) + 1;
        static std::size_t index(ViewKind view) { return static_cast<std::size_t>(view); }

        const LampMode mMode;
        const CellGrid mGrid;
        Table mTables[kViews];
        AllLamps mAll;
        bool mFailed = false, mSaid = false;
    };
}
