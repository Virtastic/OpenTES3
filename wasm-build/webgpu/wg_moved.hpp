// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OMW_WG_MOVED_HPP
#define OMW_WG_MOVED_HPP

#include <array>
#include <cstddef>
#include <cstdint>

namespace omw::wg::keep
{
    // Finding 1321: which objects went or became another one, by address, so a record that names none of them holds.
    // The scene's epochs move with ANY object freed, bind group released or texture made, and every kept draw was
    // refused for it: one mesh or texture streamed in or out, and the whole frame was drawn in full. A record notes
    // what it names (seal); when an epoch has moved it asks holds(). Counts per bucket of addresses that only grow:
    // the sum over a record's names is the same only when none of its buckets moved. Two addresses in one bucket
    // refuse a record too many, never one too few; so does an address that comes back (it moved when it went).
    struct Names
    {
        static constexpr std::size_t kMost = 24;
        std::array<std::uint16_t, kMost> at{};
        std::uint8_t count = 0;
        bool over = false; // more than kMost: holds() is false
        std::uint32_t sum = 0;
        void clear() { *this = Names(); }
    };
    class Moved
    {
    public:
        static constexpr std::size_t kBuckets = 4096;
        static std::uint16_t bucket(const void* p)
        {
            return static_cast<std::uint16_t>(
                ((static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(p)) >> 3) * 0x9e3779b97f4a7c15ull >> 40) & (kBuckets - 1));
        }
        void one(const void* p) { ++mCount[bucket(p)]; }
        void all() { ++mAll; }
        static void name(Names& n, const void* p)
        {
            if (!p)
                return;
            if (n.count >= Names::kMost)
            {
                n.over = true;
                return;
            }
            n.at[n.count++] = bucket(p);
        }
        void seal(Names& n) const { n.sum = sum(n); }
        bool holds(const Names& n) const { return !n.over && n.sum == sum(n); }

    private:
        std::uint32_t sum(const Names& n) const
        {
            std::uint32_t s = mAll;
            for (std::size_t i = 0; i < n.count; ++i)
                s += mCount[n.at[i]];
            return s;
        }
        std::array<std::uint32_t, kBuckets> mCount{};
        std::uint32_t mAll = 0;
    };
}

#endif
