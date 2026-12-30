// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1865: the baked WGSL modules and their .reflect sidecars in one file, each different line kept once.
//
// About 3,000 files, 49 MB, that are nearly all the same lines: 116,000 different ones of 1.4 million. The pack
// (wgsl-pack.mjs writes it, wgsl/pack/modules.pack) is about 7 MB, and it is all that stays in memory: a module's
// text is put together when it is asked for and belongs to who asked.
//
// Layout, numbers little endian:
//   "omw-wgsl-pack 1\n"
//   u32 modules, lines, bytes of names, bytes of text, bytes of records
//   names    "\n", then every module's name and "\n", in byte order
//   text     every different line and "\n"
//   records  per module, in the order of the names: varint size of the text, u32 u32 sums (over the name, a zero
//            byte and the text), varint bytes of line numbers, the line numbers (varints: the step from the line
//            after the last one, zigzag)
// A text is its lines joined by "\n", so a file with no last newline comes back without one.
//
// Never a wrong text: a pack whose parts do not add up is refused whole, and a module whose size or sums do not
// come out is refused alone. The sums hold the name too, so a damaged name cannot hand out another module.
//
// Plain C++17, no webgpu.h, no emscripten: the host tests are test/wg_shaderpack_test.cpp and
// server/test/wgsl-pack1865.test.ts (against the packer).

#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace omw::wg::shaderpack
{
    constexpr std::string_view kMagic = "omw-wgsl-pack 1\n";
    constexpr std::size_t kHeaderBytes = 16 + 5 * 4;
    constexpr std::uint64_t kMaxText = 16u << 20; // no module is near it; a damaged size must not ask for gigabytes

    // Two sums of 32 bits. Every step can be undone, so one changed byte always changes both.
    struct Sums
    {
        std::uint32_t a = 0x811c9dc5u, b = 0x9e3779b9u;
        void add(std::string_view s)
        {
            for (const char c : s)
            {
                const std::uint32_t v = static_cast<unsigned char>(c);
                a = (a ^ v) * 0x01000193u;
                b = (b + v) * 0x85ebca6bu;
                b ^= b >> 15;
            }
        }
    };

    enum class Read
    {
        Ok,
        Absent, // the pack has no such module
        Damaged, // it has, and what comes out is not what went in
    };

    class ShaderPack
    {
    public:
        // Takes the file's bytes. "" when the pack is whole enough to use, else what is wrong with it; then it
        // is empty and has no modules. Only offsets are worked out here, no text.
        std::string load(std::string bytes)
        {
            *this = ShaderPack();
            if (bytes.size() < kHeaderBytes || std::string_view(bytes).substr(0, kMagic.size()) != kMagic)
                return "not a shader pack of this format";
            std::uint32_t head[5];
            for (int i = 0; i < 5; ++i)
                head[i] = u32(bytes, kMagic.size() + 4 * static_cast<std::size_t>(i));
            const auto [modules, lines, nameBytes, textBytes, recordBytes] = head;
            const std::uint64_t want = std::uint64_t(kHeaderBytes) + nameBytes + textBytes + recordBytes;
            if (want != bytes.size() || want > 0xffffffffu)
                return "it has " + std::to_string(bytes.size()) + " bytes, not " + std::to_string(want);
            if (modules >= nameBytes || lines > textBytes)
                return "its counts do not add up";

            const std::uint32_t names = kHeaderBytes, text = names + nameBytes, records = text + textBytes;
            if (bytes[names] != '\n' || bytes[text - 1] != '\n' || (textBytes && bytes[records - 1] != '\n'))
                return "its parts do not add up";
            std::vector<std::uint32_t> nameAt, lineAt, recordAt;
            starts(bytes, names + 1, text, modules, nameAt);
            starts(bytes, text, records, lines, lineAt);
            if (nameAt.size() != std::size_t(modules) + 1 || lineAt.size() != std::size_t(lines) + 1)
                return "its lists do not add up";
            const std::string_view all = bytes;
            for (std::uint32_t i = 1; i < modules; ++i)
                if (!(entry(all, nameAt, i - 1) < entry(all, nameAt, i)))
                    return "its names are out of order";
            recordAt.reserve(modules);
            std::size_t at = records;
            for (std::uint32_t i = 0; i < modules; ++i)
            {
                recordAt.push_back(static_cast<std::uint32_t>(at));
                std::uint64_t size = 0, refs = 0;
                if (!varint(all, at, size) || (at += 8) > all.size() || !varint(all, at, refs) || refs > all.size() - at)
                    return "its records do not add up";
                at += static_cast<std::size_t>(refs);
            }
            if (at != all.size())
                return "its records do not add up";
            mBytes = std::move(bytes);
            mNameAt = std::move(nameAt);
            mLineAt = std::move(lineAt);
            mRecordAt = std::move(recordAt);
            return {};
        }

        std::size_t modules() const { return mRecordAt.size(); }
        std::size_t bytes() const { return mBytes.size(); }

        // The text of `name` as it was packed, in `out` (empty unless Ok).
        Read read(std::string_view name, std::string& out) const
        {
            out.clear();
            const std::string_view all = mBytes;
            std::size_t lo = 0, hi = modules();
            while (lo < hi)
            {
                const std::size_t mid = (lo + hi) / 2;
                if (entry(all, mNameAt, mid) < name)
                    lo = mid + 1;
                else
                    hi = mid;
            }
            if (lo == modules() || entry(all, mNameAt, lo) != name)
                return Read::Absent;
            if (rebuild(all, lo, name, out))
                return Read::Ok;
            out.clear();
            return Read::Damaged;
        }

    private:
        static std::uint32_t u32(std::string_view s, std::size_t at)
        {
            std::uint32_t v = 0;
            for (int i = 3; i >= 0; --i)
                v = v << 8 | static_cast<unsigned char>(s[at + static_cast<std::size_t>(i)]);
            return v;
        }

        static bool varint(std::string_view s, std::size_t& at, std::uint64_t& v)
        {
            v = 0;
            for (int shift = 0; shift < 35; shift += 7)
            {
                if (at >= s.size())
                    return false;
                const auto c = static_cast<unsigned char>(s[at++]);
                v |= std::uint64_t(c & 127) << shift;
                if (!(c & 128))
                    return true;
            }
            return false;
        }

        // Where each "\n"-ended entry of [from, to) starts, and `to`. Stops when there are more than `count`.
        static void starts(const std::string& s, std::uint32_t from, std::uint32_t to, std::uint32_t count,
            std::vector<std::uint32_t>& out)
        {
            out.reserve(std::size_t(count) + 1);
            out.push_back(from);
            while (from < to && out.size() <= std::size_t(count) + 1)
            {
                from = static_cast<std::uint32_t>(s.find('\n', from)) + 1; // the part ends with one
                out.push_back(from);
            }
        }

        static std::string_view entry(std::string_view s, const std::vector<std::uint32_t>& at, std::size_t i)
        {
            return s.substr(at[i], at[i + 1] - at[i] - 1);
        }

        bool rebuild(std::string_view all, std::size_t module, std::string_view name, std::string& out) const
        {
            std::size_t at = mRecordAt[module];
            std::uint64_t size = 0, refs = 0;
            if (!varint(all, at, size) || size > kMaxText)
                return false;
            const std::uint32_t a = u32(all, at), b = u32(all, at + 4);
            at += 8;
            if (!varint(all, at, refs))
                return false;
            const std::size_t end = at + static_cast<std::size_t>(refs);
            const std::int64_t lines = static_cast<std::int64_t>(mLineAt.size()) - 1;
            out.reserve(static_cast<std::size_t>(size));
            std::int64_t next = 0;
            for (bool first = true; at < end; first = false)
            {
                std::uint64_t z = 0;
                if (!varint(all, at, z) || at > end)
                    return false;
                const std::int64_t line = next + (z & 1 ? -static_cast<std::int64_t>((z + 1) / 2) : static_cast<std::int64_t>(z / 2));
                if (line < 0 || line >= lines)
                    return false;
                const std::string_view l = entry(all, mLineAt, static_cast<std::size_t>(line));
                if (out.size() + l.size() + (first ? 0 : 1) > size)
                    return false;
                if (!first)
                    out += '\n';
                out += l;
                next = line + 1;
            }
            Sums s;
            s.add(name);
            s.add(std::string_view("\0", 1));
            s.add(out);
            return out.size() == size && s.a == a && s.b == b;
        }

        std::string mBytes;
        std::vector<std::uint32_t> mNameAt, mLineAt; // one more than there are entries
        std::vector<std::uint32_t> mRecordAt;
    };
}
