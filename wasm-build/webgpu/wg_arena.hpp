// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1020: geometry arenas for the WebGPU scene (wgpu_scene.cpp). Pure C++17 (no webgpu.h, no
// OSG), compiled on the host by test/wg_arena_test.cpp (server/test/webgpu-logic.test.ts).
//
// Why. After OT3-1017 a draw still issued ~3.0 set* calls on the scene pass (88b3e8a1 balmora-street:
// encoder=4458 issued for 1477 draws), and they were real changes, not redundancy: group 0's dynamic
// offsets, the geometry's own vertex buffer and the primitive set's own index buffer, because every
// cached geometry and every primitive set had a GPUBuffer of its own. With the static geometry
// sub-allocated in a few large buffers, a pass binds the vertex arena and the index arena once and
// each draw says where its data is with drawIndexed's firstIndex/baseVertex (draw's firstVertex):
// setVertexBuffer and setIndexBuffer drop out of the per-draw calls. Measured in Chromium 157 on
// the host (docs/WEBGPU.md "OT3-1020"), the renderer thread paid ~0.85 us a draw for
// setBindGroup + setVertexBuffer + setIndexBuffer + drawIndexed and ~0.30 us for setBindGroup +
// drawIndexed.
//
// The rules the scene keeps with this allocator:
//   - a geometry's vertices start at a multiple of its stride (baseVertex = offset / stride), an
//     index range at a multiple of 4 (writeBuffer offsets and sizes are multiples of 4, and the
//     first index is offset / 2 or / 4); one index arena per format (uint16, uint32);
//   - a freed range is QUARANTINED until the frame's submit (release()): queue.writeBuffer lands
//     before the frame's command buffer runs, so a range reused within the frame would overwrite
//     bytes an earlier draw of that frame still reads;
//   - growth makes a bigger buffer and copies the old one into it on the GPU (a copy submitted at
//     once: every writeBuffer queued before it is copied, every later one goes to the new buffer);
//     draws recorded before the growth keep the old buffer, released after the frame's submit;
//   - dynamic (streamed) geometry stays in the vertex ring and instanced geometry (groundcover's
//     per-instance streams) in a buffer of its own, as before; so does a geometry larger than a
//     quarter of the arena's cap, or one the arena cannot hold at its cap (then the old path).

#pragma once

#include <cstddef>
#include <cstdint>
#include <iterator>
#include <map>
#include <optional>
#include <set>
#include <utility>
#include <vector>

namespace omw::wg::arena
{
    struct Range
    {
        std::uint64_t offset = 0;
        std::uint64_t size = 0; // 0: no range
        bool valid() const { return size != 0; }
    };

    inline std::uint64_t alignUp(std::uint64_t v, std::uint64_t a)
    {
        return a <= 1 ? v : (v + a - 1) / a * a; // any alignment, not only powers of two (strides: 12, 36, 44...)
    }

    // A sub-allocator of one buffer of `capacity` bytes. Best fit by size (ties: lowest offset),
    // free ranges coalesced, frees quarantined until release().
    class ArenaAllocator
    {
    public:
        ArenaAllocator() = default;
        explicit ArenaAllocator(std::uint64_t capacity) { grow(capacity); }

        std::uint64_t capacity() const { return mCapacity; }
        std::uint64_t used() const { return mUsed; } // allocated bytes (alignment pads stay free)
        std::uint64_t quarantined() const { return mQuarantinedBytes; }
        std::size_t allocations() const { return mAllocations; }
        std::size_t freeRanges() const { return mByOffset.size(); }
        std::uint64_t largestFree() const { return mBySize.empty() ? 0 : std::prev(mBySize.end())->first; }

        // `size` bytes at a multiple of `align` (> 0), or nothing when no free range holds them (the
        // caller grows the arena or takes the old path). A size of 0 is refused.
        std::optional<Range> alloc(std::uint64_t size, std::uint64_t align)
        {
            if (size == 0 || align == 0)
                return std::nullopt;
            // The smallest ranges that might hold it: a few by size first (an aligned start inside
            // one may not leave `size`), then the first that holds it whatever its start.
            auto it = mBySize.lower_bound({ size, 0 });
            for (int tries = 0; it != mBySize.end() && tries < 8; ++it, ++tries)
                if (fits(it->second, it->first, size, align))
                    return take(it->second, it->first, size, align);
            it = mBySize.lower_bound({ size + align - 1, 0 });
            if (it != mBySize.end())
                return take(it->second, it->first, size, align);
            return std::nullopt;
        }

        // The range goes back once the frame that may still read it is submitted (release()).
        void free(const Range& r)
        {
            if (!r.valid())
                return;
            mQuarantine.push_back(r);
            mQuarantinedBytes += r.size;
            mUsed -= r.size;
            --mAllocations;
        }

        // After the frame's submit: the quarantined ranges become free (coalesced with neighbours).
        void release()
        {
            for (const Range& r : mQuarantine)
                insertFree(r.offset, r.size);
            mQuarantine.clear();
            mQuarantinedBytes = 0;
        }

        // The buffer is now `capacity` bytes (never smaller): the new tail is free.
        void grow(std::uint64_t capacity)
        {
            if (capacity <= mCapacity)
                return;
            insertFree(mCapacity, capacity - mCapacity);
            mCapacity = capacity;
        }

        // Every range (a lost device: the buffers are gone).
        void clear()
        {
            *this = ArenaAllocator();
        }

    private:
        static bool fits(std::uint64_t offset, std::uint64_t rangeSize, std::uint64_t size, std::uint64_t align)
        {
            const std::uint64_t start = alignUp(offset, align);
            return start - offset <= rangeSize && rangeSize - (start - offset) >= size;
        }

        Range take(std::uint64_t offset, std::uint64_t rangeSize, std::uint64_t size, std::uint64_t align)
        {
            eraseFree(offset, rangeSize);
            const std::uint64_t start = alignUp(offset, align);
            if (start > offset)
                insertFreeRaw(offset, start - offset); // the pad before stays free
            const std::uint64_t end = start + size, rangeEnd = offset + rangeSize;
            if (rangeEnd > end)
                insertFreeRaw(end, rangeEnd - end);
            mUsed += size;
            ++mAllocations;
            return Range{ start, size };
        }

        void insertFreeRaw(std::uint64_t offset, std::uint64_t size)
        {
            mByOffset.emplace(offset, size);
            mBySize.emplace(size, offset);
        }

        void eraseFree(std::uint64_t offset, std::uint64_t size)
        {
            mByOffset.erase(offset);
            mBySize.erase({ size, offset });
        }

        // Inserts [offset, offset + size) merged with a free range ending at offset and one starting
        // at its end.
        void insertFree(std::uint64_t offset, std::uint64_t size)
        {
            if (size == 0)
                return;
            auto next = mByOffset.lower_bound(offset);
            if (next != mByOffset.begin())
            {
                auto prev = std::prev(next);
                if (prev->first + prev->second == offset)
                {
                    offset = prev->first;
                    size += prev->second;
                    eraseFree(prev->first, prev->second);
                }
            }
            next = mByOffset.lower_bound(offset);
            if (next != mByOffset.end() && next->first == offset + size)
            {
                size += next->second;
                eraseFree(next->first, next->second);
            }
            insertFreeRaw(offset, size);
        }

        std::uint64_t mCapacity = 0;
        std::uint64_t mUsed = 0;
        std::uint64_t mQuarantinedBytes = 0;
        std::size_t mAllocations = 0;
        std::map<std::uint64_t, std::uint64_t> mByOffset; // free: offset -> size
        std::set<std::pair<std::uint64_t, std::uint64_t>> mBySize; // free: (size, offset)
        std::vector<Range> mQuarantine;
    };

    // The arena's next capacity for a request of `need` more bytes it could not place: doubling from
    // the current one (or `initial`) until the used bytes plus the request fit with room, at most
    // `max` (arenaCap below: 256 MiB, less on a device with a smaller maxBufferSize). 0 when even `max` cannot hold them: the
    // caller takes the old path (a buffer of the geometry's own) for that geometry.
    inline std::uint64_t grownCapacity(
        std::uint64_t current, std::uint64_t used, std::uint64_t need, std::uint64_t initial, std::uint64_t max)
    {
        std::uint64_t cap = current ? current * 2 : initial;
        if (cap == 0)
            cap = need ? need : 1;
        // Fragmentation can refuse a request the free total would hold: room for twice the request.
        while (cap < used + 2 * need && cap < max)
            cap *= 2;
        if (cap > max)
            cap = max;
        return cap > current && cap >= used + need ? cap : 0;
    }

    // OT3-1821 (W4): how far an arena may grow: 256 MiB, or the device's maxBufferSize when it is
    // smaller (a buffer past it is invalid, and so is every draw that reads the arena), in whole words.
    // 0 (the limits could not be read) and "undefined" (all ones) keep the 256 MiB.
    constexpr std::uint64_t kArenaMaxBytes = std::uint64_t(256) << 20;
    inline std::uint64_t arenaCap(std::uint64_t deviceMaxBufferSize)
    {
        if (deviceMaxBufferSize == 0 || deviceMaxBufferSize >= kArenaMaxBytes)
            return kArenaMaxBytes;
        return deviceMaxBufferSize & ~std::uint64_t(3);
    }

    // Whether a static geometry goes into the vertex arena: not streamed (dynamic geometry is in
    // the per-frame vertex ring), no per-instance streams (instanced groundcover keeps a buffer of
    // its own: its per-instance slot is bound per draw anyway), a stride WebGPU can address it by
    // (a non-zero multiple of 4: baseVertex counts whole vertices from the arena's start), and not
    // larger than a quarter of the cap (one terrain mesh must not take an arena's growth).
    inline bool vertexArenaEligible(bool dynamic, bool hasInstanceStreams, std::uint32_t stride, std::uint64_t bytes,
        std::uint64_t maxCapacity)
    {
        return !dynamic && !hasInstanceStreams && stride != 0 && stride % 4 == 0 && bytes != 0
            && bytes <= maxCapacity / 4;
    }

    // The draw parameters of an arena range: whole vertices from the start of the vertex arena
    // (the offset is a multiple of the stride), whole indices from the start of the index arena.
    inline std::int32_t baseVertexOf(std::uint64_t offset, std::uint32_t stride)
    {
        return stride ? static_cast<std::int32_t>(offset / stride) : 0;
    }
    inline std::uint32_t firstIndexOf(std::uint64_t offset, std::uint32_t indexBytes)
    {
        return indexBytes ? static_cast<std::uint32_t>(offset / indexBytes) : 0;
    }

    // The setting: on unless the page says otherwise. `url` is a `wgarena=0|1` query parameter (-1
    // absent), `flag` globalThis.__omwWgpuArena (1 true, 0 false, -1 unset); the URL wins. Off,
    // every geometry and primitive set has a buffer of its own, as before OT3-1020 (the A/B).
    inline bool arenaWanted(int url, int flag)
    {
        if (url == 0 || url == 1)
            return url == 1;
        if (flag == 0 || flag == 1)
            return flag == 1;
        return true;
    }
}
