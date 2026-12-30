// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "mappack.hpp"

#include <algorithm>
#include <cstring>
#include <string>

namespace Resource
{
    namespace
    {
        constexpr std::uint32_t kMagic = 0x504d574f; // "OWMP"
        constexpr std::uint32_t kMaxEdge = 256;

        void put32(std::vector<std::uint8_t>& out, std::uint32_t v)
        {
            for (int i = 0; i < 4; ++i)
                out.push_back(static_cast<std::uint8_t>(v >> (8 * i)));
        }

        void putChain(std::vector<std::uint8_t>& out, const std::vector<NormalGen::Level>& levels)
        {
            put32(out, levels.empty() ? 0 : static_cast<std::uint32_t>(levels[0].mWidth));
            put32(out, levels.empty() ? 0 : static_cast<std::uint32_t>(levels[0].mHeight));
            for (const NormalGen::Level& l : levels)
                out.insert(out.end(), l.mData.begin(), l.mData.end());
        }

        struct Reader
        {
            const std::uint8_t* mAt;
            std::size_t mLeft;
            bool mOk = true;

            const std::uint8_t* take(std::size_t n)
            {
                if (!mOk || n > mLeft)
                {
                    mOk = false;
                    return nullptr;
                }
                const std::uint8_t* p = mAt;
                mAt += n;
                mLeft -= n;
                return p;
            }

            std::uint32_t u32()
            {
                const std::uint8_t* p = take(4);
                return p ? p[0] | p[1] << 8 | p[2] << 16 | static_cast<std::uint32_t>(p[3]) << 24 : 0;
            }

            /// A whole mip chain: the sizes follow from level 0.
            void chain(std::vector<NormalGen::Level>& out, std::size_t channels)
            {
                std::uint32_t w = u32(), h = u32();
                if (!mOk || (w == 0 && h == 0))
                    return;
                if (w == 0 || h == 0 || w > kMaxEdge || h > kMaxEdge)
                {
                    mOk = false;
                    return;
                }
                for (;;)
                {
                    const std::size_t size = std::size_t{ w } * h * channels;
                    const std::uint8_t* p = take(size);
                    if (!p)
                        return;
                    out.push_back({ static_cast<int>(w), static_cast<int>(h), { p, p + size } });
                    if (w == 1 && h == 1)
                        return;
                    w = std::max(1u, w / 2);
                    h = std::max(1u, h / 2);
                }
            }
        };
    }

    std::uint32_t hashBytes(const void* data, std::size_t size, std::uint32_t seed)
    {
        const auto* p = static_cast<const std::uint8_t*>(data);
        for (std::size_t i = 0; i < size; ++i)
            seed = (seed ^ p[i]) * 16777619u;
        return seed;
    }

    void writeMap(std::vector<std::uint8_t>& pack, std::uint32_t version, const MapDone& map, int origin)
    {
        if (pack.empty())
        {
            put32(pack, kMagic);
            put32(pack, version);
        }
        put32(pack, static_cast<std::uint32_t>(map.mName.size()));
        pack.insert(pack.end(), map.mName.begin(), map.mName.end());
        put32(pack, static_cast<std::uint32_t>(origin));
        putChain(pack, map.mResult.mNormal);
        putChain(pack, map.mResult.mGloss);
    }

    bool readMaps(const std::uint8_t* pack, std::size_t size, std::uint32_t version, std::vector<StoredMap>& out)
    {
        Reader in{ pack, size };
        if (in.u32() != kMagic || in.u32() != version || !in.mOk)
            return false;
        std::vector<StoredMap> maps;
        while (in.mLeft > 0)
        {
            StoredMap m;
            const std::uint32_t length = in.u32();
            if (length == 0 || length > 1024)
                return false;
            if (const std::uint8_t* name = in.take(length))
                m.mMap.mName.assign(name, name + length);
            m.mOrigin = static_cast<int>(in.u32());
            in.chain(m.mMap.mResult.mNormal, 2);
            in.chain(m.mMap.mResult.mGloss, 4);
            if (!in.mOk || m.mMap.mResult.mNormal.empty() || m.mMap.mName.rfind('.') == std::string::npos)
                return false;
            m.mMap.mMade = true;
            maps.push_back(std::move(m));
        }
        for (StoredMap& m : maps)
            out.push_back(std::move(m));
        return true;
    }
}
