// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part cull: which claimed groups and parts a view sees, on the CPU (docs/webgpu-engine/cull.md).
// It is the cull of step 1 and the reference that a compute cull must equal later.
//
// The rules are OSG's, so that a claimed group is drawn in exactly the views the old path would draw it in:
//   - the planes test boxes: a part is out when its box lies wholly behind one plane;
//   - small features are tested on the group's sphere, never on boxes (CullingSet::isCulled, computePixelSizeVector);
//   - a box wholly behind the eye is out and feeds no range (CullVisitor::updateCalculatedNearFar). Not in a shadow view:
//     what stands behind the sun's camera casts too;
//   - an empty box is never tested and feeds no range.
// OSG works partly in float, this in double: a box within float rounding of a plane may come out differently.
//
// Pure: no OSG, no webgpu.h. Host test: wasm-build/webgpu/test/gen_cull_test.cpp.
#pragma once

#include "gen_types.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>

namespace omw::gen
{
    // One draw in view. `part` is the index in Group::parts.
    struct PartInView
    {
        std::uint32_t slot = kNone;
        std::uint32_t part = 0;
        bool operator==(const PartInView& o) const { return slot == o.slot && part == o.part; }
    };

    // More planes than View::planes holds: a sun view has the four sides and the far end of its map, and those of the part of the
    // world whose shadows can be seen at all. As View::planes: world space, inward.
    using Plane = std::array<double, 4>;

    inline bool emptyBox(const Box& b)
    {
        return b.max[0] < b.min[0] || b.max[1] < b.min[1] || b.max[2] < b.min[2];
    }

    class ViewTest
    {
    public:
        // Once a frame, before the first test. What left goes first: its slot may enter again in the same changes.
        void apply(const WorldChanges& changes)
        {
            if (changes.everythingLeft)
                mEntries.clear();
            for (const GroupHandle& h : changes.left)
                if (Entry* e = find(h))
                    *e = Entry();
            for (const WorldChanges::Enter& in : changes.entered)
                enter(in.handle, in.group);
            for (const Move& m : changes.moved)
                if (Entry* e = find(m.group))
                    place(*e, m.origin, m.rotationScale);
            for (const Refine& r : changes.refined)
                if (Entry* e = find(r.group); e && r.part < e->boxes.size())
                {
                    e->bounds = r.groupBounds;
                    e->boxes[r.part] = e->originals[r.part];
                    for (const Mesh& mesh : r.finer)
                        grow(e->boxes[r.part], mesh.bounds);
                }
        }

        // Only groups for which `takes(slot)` is true: World::takes, which alone knows what the new path draws in this frame.
        // A group is in view when at least one of its parts is. `parts` may be null; its order is by slot, then by part, so the
        // same view always gives the same list. `more`: planes beside those of the view.
        template <class Takes>
        void test(const View& view, Takes&& takes, GroupsInView& out, std::vector<PartInView>* parts = nullptr,
            const std::vector<Plane>* more = nullptr) const
        {
            out.slots.clear();
            if (parts)
                parts->clear();
            double nearest = std::numeric_limits<double>::infinity(), farthest = -nearest;
            for (std::uint32_t slot = 0; slot < mEntries.size(); ++slot)
            {
                const Entry& e = mEntries[slot];
                if (!e.in || (e.flags & view.wantedFlags) != view.wantedFlags || (e.flags & view.excludedFlags) != 0
                    || !takes(slot))
                    continue;
                const Local local(view, e, more);
                if (local.small(e.sphere) || (!e.anyEmpty && local.outside(e.bounds)))
                    continue;
                bool any = false;
                for (std::uint32_t part = 0; part < e.boxes.size(); ++part)
                {
                    const Box& box = e.boxes[part];
                    if (!emptyBox(box))
                    {
                        if (local.outside(box))
                            continue;
                        double from, to;
                        local.depths(box, from, to);
                        if (to < 0 && view.kind != ViewKind::Shadow)
                            continue;
                        nearest = std::min(nearest, from);
                        farthest = std::max(farthest, to);
                    }
                    any = true;
                    if (parts)
                        parts->push_back({ slot, part });
                }
                if (any)
                    out.slots.push_back(slot);
            }
            const bool none = farthest < nearest;
            out.nearDepth = none ? 1 : nearest;
            out.farDepth = none ? 0 : farthest;
        }

        // Where a group stands, as the test sees it: the picture and every map draw it at the same place. False: it is not in.
        bool place(std::uint32_t slot, const double*& origin, const double*& axes) const
        {
            if (slot >= mEntries.size() || !mEntries[slot].in)
                return false;
            origin = mEntries[slot].origin;
            axes = mEntries[slot].axes;
            return true;
        }

    private:
        struct Entry
        {
            std::uint32_t serial = 0;
            bool in = false, anyEmpty = false;
            std::uint32_t flags = 0;
            double origin[3] = {};
            double axes[9] = {}; // columns
            Box bounds;
            Sphere sphere;
            std::vector<Box> boxes; // one per part, round every level of it
            std::vector<Box> originals; // the same without the finer levels
        };

        // The view as the group's own space sees it.
        struct Local
        {
            static constexpr std::size_t kMostPlanes = 32; // OSG's own limit for a polytope; one more only draws more
            double planes[kMostPlanes][4];
            std::size_t planeCount = 6;
            double depth[4]; // distance in front of the eye = depth.xyz * p + depth.w
            double pixels[4]; // OSG's pixel size vector
            double smallPixels;

            Local(const View& view, const Entry& e, const std::vector<Plane>* more)
                : smallPixels(view.smallFeaturePixels)
            {
                for (int i = 0; i < 6; ++i)
                    toLocal(view.planes[i], e, planes[i]);
                for (std::size_t i = 0; more && i < more->size() && planeCount < kMostPlanes; ++i)
                    toLocal((*more)[i].data(), e, planes[planeCount++]);
                // OSG's matrices take rows on the left: element (row, column) is [row * 4 + column].
                const double* v = view.worldToView;
                const double* p = view.projection;
                double rows[3][4]; // x, y and z in view space, as functions of the local place
                for (int c = 0; c < 3; ++c)
                {
                    const double world[4] = { v[c], v[4 + c], v[8 + c], v[12 + c] };
                    toLocal(world, e, rows[c]);
                }
                for (int i = 0; i < 4; ++i)
                    depth[i] = -rows[2][i];
                const double halfW = view.width * 0.5, halfH = view.height * 0.5;
                const double p00 = p[0] * halfW, p20 = (p[8] + p[11]) * halfW;
                const double p11 = p[5] * halfH, p21 = (p[9] + p[11]) * halfH;
                double sum = 0;
                for (int i = 0; i < 3; ++i)
                {
                    const double across = rows[0][i] * p00 + rows[2][i] * p20;
                    const double up = rows[1][i] * p11 + rows[2][i] * p21;
                    sum += across * across + up * up;
                }
                const double ratio = sum > 0 ? 0.7071067811 / std::sqrt(sum) : 0;
                for (int i = 0; i < 4; ++i)
                    pixels[i] = (rows[2][i] * p[11] + (i == 3 ? p[15] : 0)) * ratio;
            }

            bool outside(const Box& b) const
            {
                for (std::size_t n = 0; n < planeCount; ++n)
                {
                    const double* plane = planes[n];
                    double most = plane[3];
                    for (int i = 0; i < 3; ++i)
                        most += plane[i] * (plane[i] >= 0 ? b.max[i] : b.min[i]);
                    if (most < 0)
                        return true;
                }
                return false;
            }

            bool small(const Sphere& s) const
            {
                if (smallPixels <= 0 || s.r < 0)
                    return false;
                return (s.x * pixels[0] + s.y * pixels[1] + s.z * pixels[2] + pixels[3]) * smallPixels > s.r;
            }

            void depths(const Box& b, double& from, double& to) const
            {
                from = to = depth[3];
                for (int i = 0; i < 3; ++i)
                {
                    from += depth[i] * (depth[i] >= 0 ? b.min[i] : b.max[i]);
                    to += depth[i] * (depth[i] >= 0 ? b.max[i] : b.min[i]);
                }
            }

            static void toLocal(const double* world, const Entry& e, double* local)
            {
                for (int i = 0; i < 3; ++i)
                    local[i] = world[0] * e.axes[i * 3] + world[1] * e.axes[i * 3 + 1] + world[2] * e.axes[i * 3 + 2];
                local[3] = world[0] * e.origin[0] + world[1] * e.origin[1] + world[2] * e.origin[2] + world[3];
            }
        };

        Entry* find(const GroupHandle& h)
        {
            if (h.slot >= mEntries.size() || !mEntries[h.slot].in || mEntries[h.slot].serial != h.serial)
                return nullptr;
            return &mEntries[h.slot];
        }

        static void grow(Box& box, const Box& by)
        {
            if (emptyBox(box) || emptyBox(by))
                return; // an empty original stays untested, as in OSG
            for (int i = 0; i < 3; ++i)
            {
                box.min[i] = std::min(box.min[i], by.min[i]);
                box.max[i] = std::max(box.max[i], by.max[i]);
            }
        }

        static void place(Entry& e, const double* origin, const float* axes)
        {
            std::copy(origin, origin + 3, e.origin);
            std::copy(axes, axes + 9, e.axes);
        }

        void enter(const GroupHandle& h, const Group& group)
        {
            if (h.slot == kNone)
                return;
            if (h.slot >= mEntries.size())
                mEntries.resize(h.slot + 1);
            Entry& e = mEntries[h.slot];
            e = Entry();
            e.serial = h.serial;
            e.in = true;
            e.flags = group.flags;
            e.bounds = group.bounds;
            e.sphere = group.sphere;
            place(e, group.origin, group.rotationScale);
            for (const Part& part : group.parts)
            {
                e.originals.push_back(part.mesh.bounds);
                e.boxes.push_back(part.mesh.bounds);
                for (const Mesh& mesh : part.finer)
                    grow(e.boxes.back(), mesh.bounds);
                e.anyEmpty = e.anyEmpty || emptyBox(part.mesh.bounds);
            }
            e.anyEmpty = e.anyEmpty || emptyBox(group.bounds);
        }

        std::vector<Entry> mEntries; // by slot
    };
}
