// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "s3tcdecode.hpp"

#include <algorithm>
#include <array>

namespace Resource
{
    namespace
    {
        // GL enums (EXT_texture_compression_s3tc), spelled out so this file needs no GL header.
        constexpr std::uint32_t glRgbDxt1 = 0x83F0;
        constexpr std::uint32_t glRgbaDxt1 = 0x83F1;
        constexpr std::uint32_t glRgbaDxt3 = 0x83F2;
        constexpr std::uint32_t glRgbaDxt5 = 0x83F3;

        std::size_t blockBytes(S3tcFormat format)
        {
            return format == S3tcFormat::Dxt1Rgb || format == S3tcFormat::Dxt1Rgba ? 8 : 16;
        }

        std::uint16_t u16(const std::uint8_t* p)
        {
            return static_cast<std::uint16_t>(p[0] | (p[1] << 8));
        }

        std::array<std::uint8_t, 3> rgb565(std::uint16_t c)
        {
            const unsigned r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
            return { static_cast<std::uint8_t>((r << 3) | (r >> 2)), static_cast<std::uint8_t>((g << 2) | (g >> 4)),
                static_cast<std::uint8_t>((b << 3) | (b >> 2)) };
        }

        // The four RGBA colours of a colour block. `fourAlways`: DXT3/DXT5, where the block is
        // always read in 4-colour mode. `blackOpaque`: RGB DXT1 (index 3 of a 3-colour block is
        // opaque black, as GL samples an RGB format), else transparent black.
        void colourPalette(const std::uint8_t* block, bool fourAlways, bool blackOpaque, std::uint8_t (&pal)[4][4])
        {
            const std::uint16_t c0 = u16(block), c1 = u16(block + 2);
            const auto a = rgb565(c0), b = rgb565(c1);
            for (int i = 0; i < 3; ++i)
            {
                pal[0][i] = a[i];
                pal[1][i] = b[i];
                if (fourAlways || c0 > c1)
                {
                    pal[2][i] = static_cast<std::uint8_t>((2 * a[i] + b[i]) / 3);
                    pal[3][i] = static_cast<std::uint8_t>((a[i] + 2 * b[i]) / 3);
                }
                else
                {
                    pal[2][i] = static_cast<std::uint8_t>((a[i] + b[i]) / 2);
                    pal[3][i] = 0;
                }
            }
            pal[0][3] = pal[1][3] = pal[2][3] = 255;
            pal[3][3] = (fourAlways || c0 > c1 || blackOpaque) ? 255 : 0;
        }
    }

    std::optional<S3tcFormat> s3tcFormatOf(std::uint32_t glPixelFormat)
    {
        switch (glPixelFormat)
        {
            case glRgbDxt1:
                return S3tcFormat::Dxt1Rgb;
            case glRgbaDxt1:
                return S3tcFormat::Dxt1Rgba;
            case glRgbaDxt3:
                return S3tcFormat::Dxt3;
            case glRgbaDxt5:
                return S3tcFormat::Dxt5;
            default:
                return std::nullopt;
        }
    }

    int s3tcDecodedChannels(S3tcFormat format)
    {
        return format == S3tcFormat::Dxt1Rgb ? 3 : 4;
    }

    std::size_t s3tcLevelSize(S3tcFormat format, int width, int height)
    {
        if (width <= 0 || height <= 0)
            return 0;
        return static_cast<std::size_t>((width + 3) / 4) * static_cast<std::size_t>((height + 3) / 4)
            * blockBytes(format);
    }

    bool decodeS3tc(S3tcFormat format, const std::uint8_t* data, std::size_t size, int width, int height,
        std::uint8_t* out)
    {
        const std::size_t need = s3tcLevelSize(format, width, height);
        if (need == 0 || data == nullptr || size < need)
            return false;
        const bool dxt1 = format == S3tcFormat::Dxt1Rgb || format == S3tcFormat::Dxt1Rgba;
        const int channels = s3tcDecodedChannels(format);
        const std::size_t bytes = blockBytes(format);
        const int blocksX = (width + 3) / 4, blocksY = (height + 3) / 4;
        std::uint8_t pal[4][4];
        std::uint8_t alpha[16];
        for (int by = 0; by < blocksY; ++by)
            for (int bx = 0; bx < blocksX; ++bx)
            {
                const std::uint8_t* block = data + (static_cast<std::size_t>(by) * blocksX + bx) * bytes;
                const std::uint8_t* colour = dxt1 ? block : block + 8;
                colourPalette(colour, !dxt1, format == S3tcFormat::Dxt1Rgb, pal);
                if (format == S3tcFormat::Dxt3)
                    for (int t = 0; t < 16; ++t)
                        alpha[t] = static_cast<std::uint8_t>(((block[t / 2] >> ((t % 2) * 4)) & 15) * 17);
                else if (format == S3tcFormat::Dxt5)
                {
                    const unsigned a0 = block[0], a1 = block[1];
                    std::uint8_t level[8] = { static_cast<std::uint8_t>(a0), static_cast<std::uint8_t>(a1) };
                    if (a0 > a1)
                        for (unsigned i = 1; i < 7; ++i)
                            level[i + 1] = static_cast<std::uint8_t>(((7 - i) * a0 + i * a1) / 7);
                    else
                    {
                        for (unsigned i = 1; i < 5; ++i)
                            level[i + 1] = static_cast<std::uint8_t>(((5 - i) * a0 + i * a1) / 5);
                        level[6] = 0;
                        level[7] = 255;
                    }
                    std::uint64_t bits = 0;
                    for (int i = 0; i < 6; ++i)
                        bits |= static_cast<std::uint64_t>(block[2 + i]) << (8 * i);
                    for (int t = 0; t < 16; ++t)
                        alpha[t] = level[(bits >> (3 * t)) & 7];
                }
                const std::uint32_t indices = static_cast<std::uint32_t>(colour[4]) | (colour[5] << 8)
                    | (colour[6] << 16) | (static_cast<std::uint32_t>(colour[7]) << 24);
                for (int ty = 0; ty < 4; ++ty)
                {
                    const int y = by * 4 + ty;
                    if (y >= height)
                        break;
                    for (int tx = 0; tx < 4; ++tx)
                    {
                        const int x = bx * 4 + tx;
                        if (x >= width)
                            break;
                        const int t = ty * 4 + tx;
                        const std::uint8_t* c = pal[(indices >> (2 * t)) & 3];
                        std::uint8_t* o = out + (static_cast<std::size_t>(y) * width + x) * channels;
                        o[0] = c[0];
                        o[1] = c[1];
                        o[2] = c[2];
                        if (channels == 4)
                            o[3] = dxt1 ? c[3] : alpha[t];
                    }
                }
            }
        return true;
    }

    std::size_t s3tcLevelOffset(S3tcFormat format, int width, int height, int level)
    {
        std::size_t offset = 0;
        for (int i = 0; i < level; ++i)
            offset += s3tcLevelSize(format, std::max(1, width >> i), std::max(1, height >> i));
        return offset;
    }

    bool s3tcUploads(int width, int height)
    {
        return width > 0 && height > 0 && (width & (width - 1)) == 0 && (height & (height - 1)) == 0;
    }

    int s3tcDecodeLevel(int width, int height, int levels)
    {
        constexpr int maxSide = 1024;
        int level = 0;
        while (level + 1 < levels && std::max(width, height) >> level > maxSide)
            ++level;
        return level;
    }

    bool buildsMissingMips(std::string_view path)
    {
        constexpr std::string_view textures = "textures/";
        if (!path.starts_with(textures))
            return false;
        const std::string_view name = path.substr(path.rfind('/') + 1);
        if (path.find('/', textures.size()) == std::string_view::npos)
        {
            // The GUI's own textures that live in textures/ itself.
            if (name.starts_with("menu_") || name.starts_with("tx_menu"))
                return false;
            constexpr std::array<std::string_view, 2> gui = { "target.dds", "tx_scroll_bar.dds" };
            if (std::find(gui.begin(), gui.end(), name) != gui.end())
                return false;
        }
        return true;
    }
}
