// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1070: the S3TC decoder ImageManager uses (web) to give a compressed world texture that ships
// without mipmaps a mip chain, and the rule that picks those textures. Runs natively with
// `ci/capped.sh 4 -- bash wasm-build/nif-hosttest/run.sh`.
#include <components/resource/s3tcdecode.hpp>

#include <gtest/gtest.h>

#include <array>
#include <chrono>
#include <cstdint>
#include <iostream>
#include <string_view>
#include <vector>

namespace Resource
{
    namespace
    {
        using Px = std::array<int, 4>;

        // RGB565 endpoints: pure red and pure blue.
        constexpr std::uint16_t red = 0xF800, blue = 0x001F;

        void putColour(std::vector<std::uint8_t>& b, std::size_t at, std::uint16_t c0, std::uint16_t c1,
            std::uint32_t indices)
        {
            b[at + 0] = c0 & 0xFF;
            b[at + 1] = c0 >> 8;
            b[at + 2] = c1 & 0xFF;
            b[at + 3] = c1 >> 8;
            for (int i = 0; i < 4; ++i)
                b[at + 4 + i] = static_cast<std::uint8_t>(indices >> (8 * i));
        }

        // Texel t of a 4x4 block uses index (t % 4): every row reads indices 0, 1, 2, 3.
        constexpr std::uint32_t rowsOf0123 = 0xE4E4E4E4;

        Px at(const std::vector<std::uint8_t>& out, int channels, int width, int x, int y)
        {
            const std::uint8_t* p = out.data() + (static_cast<std::size_t>(y) * width + x) * channels;
            return { p[0], p[1], p[2], channels == 4 ? p[3] : -1 };
        }

        TEST(ResourceS3tcDecode, mapsTheGlEnums)
        {
            EXPECT_EQ(s3tcFormatOf(0x83F0), S3tcFormat::Dxt1Rgb);
            EXPECT_EQ(s3tcFormatOf(0x83F1), S3tcFormat::Dxt1Rgba);
            EXPECT_EQ(s3tcFormatOf(0x83F2), S3tcFormat::Dxt3);
            EXPECT_EQ(s3tcFormatOf(0x83F3), S3tcFormat::Dxt5);
            EXPECT_FALSE(s3tcFormatOf(0x1908)); // GL_RGBA
            EXPECT_EQ(s3tcDecodedChannels(S3tcFormat::Dxt1Rgb), 3);
            EXPECT_EQ(s3tcDecodedChannels(S3tcFormat::Dxt1Rgba), 4);
            EXPECT_EQ(s3tcLevelSize(S3tcFormat::Dxt1Rgb, 8, 64), 2u * 16 * 8);
            EXPECT_EQ(s3tcLevelSize(S3tcFormat::Dxt3, 6, 5), 2u * 2 * 16);
            EXPECT_EQ(s3tcLevelSize(S3tcFormat::Dxt3, 0, 5), 0u);
        }

        TEST(ResourceS3tcDecode, dxt1FourColourBlock)
        {
            std::vector<std::uint8_t> block(8);
            putColour(block, 0, red, blue, rowsOf0123); // c0 > c1: 4 colours, all opaque
            std::vector<std::uint8_t> out(4 * 4 * 4);
            ASSERT_TRUE(decodeS3tc(S3tcFormat::Dxt1Rgba, block.data(), block.size(), 4, 4, out.data()));
            for (int y = 0; y < 4; ++y)
            {
                EXPECT_EQ(at(out, 4, 4, 0, y), (Px{ 255, 0, 0, 255 }));
                EXPECT_EQ(at(out, 4, 4, 1, y), (Px{ 0, 0, 255, 255 }));
                EXPECT_EQ(at(out, 4, 4, 2, y), (Px{ 170, 0, 85, 255 })); // (2a + b) / 3
                EXPECT_EQ(at(out, 4, 4, 3, y), (Px{ 85, 0, 170, 255 })); // (a + 2b) / 3
            }
        }

        TEST(ResourceS3tcDecode, dxt1ThreeColourBlockIndexThreeIsTransparentOrOpaqueBlack)
        {
            std::vector<std::uint8_t> block(8);
            putColour(block, 0, blue, red, rowsOf0123); // c0 <= c1: 3 colours + black
            std::vector<std::uint8_t> rgba(4 * 4 * 4), rgb(4 * 4 * 3);
            ASSERT_TRUE(decodeS3tc(S3tcFormat::Dxt1Rgba, block.data(), block.size(), 4, 4, rgba.data()));
            ASSERT_TRUE(decodeS3tc(S3tcFormat::Dxt1Rgb, block.data(), block.size(), 4, 4, rgb.data()));
            EXPECT_EQ(at(rgba, 4, 4, 2, 0), (Px{ 127, 0, 127, 255 })); // (a + b) / 2
            EXPECT_EQ(at(rgba, 4, 4, 3, 0), (Px{ 0, 0, 0, 0 })); // GL_RGBA_DXT1: transparent black
            EXPECT_EQ(at(rgb, 3, 4, 3, 0), (Px{ 0, 0, 0, -1 })); // GL_RGB_DXT1: black, no alpha
            EXPECT_EQ(at(rgb, 3, 4, 0, 0), (Px{ 0, 0, 255, -1 }));
        }

        TEST(ResourceS3tcDecode, dxt3AlphaNibblesAndAlwaysFourColours)
        {
            std::vector<std::uint8_t> block(16);
            for (int i = 0; i < 8; ++i)
                block[i] = static_cast<std::uint8_t>((2 * i) | ((2 * i + 1) << 4)); // texel t: alpha t
            putColour(block, 8, blue, red, rowsOf0123); // c0 <= c1, still 4-colour mode
            std::vector<std::uint8_t> out(4 * 4 * 4);
            ASSERT_TRUE(decodeS3tc(S3tcFormat::Dxt3, block.data(), block.size(), 4, 4, out.data()));
            for (int t = 0; t < 16; ++t)
                EXPECT_EQ(at(out, 4, 4, t % 4, t / 4)[3], t * 17) << t;
            EXPECT_EQ(at(out, 4, 4, 2, 0), (Px{ 85, 0, 170, 2 * 17 })); // (2a + b) / 3 with a = blue
            EXPECT_EQ(at(out, 4, 4, 3, 1), (Px{ 170, 0, 85, 7 * 17 }));
        }

        TEST(ResourceS3tcDecode, dxt5EightAndSixLevelAlpha)
        {
            std::vector<std::uint8_t> block(16);
            block[0] = 255;
            block[1] = 0; // a0 > a1: eight levels
            std::uint64_t bits = 0;
            for (int t = 0; t < 16; ++t)
                bits |= static_cast<std::uint64_t>(t % 8) << (3 * t);
            for (int i = 0; i < 6; ++i)
                block[2 + i] = static_cast<std::uint8_t>(bits >> (8 * i));
            putColour(block, 8, red, red, 0);
            std::vector<std::uint8_t> out(4 * 4 * 4);
            ASSERT_TRUE(decodeS3tc(S3tcFormat::Dxt5, block.data(), block.size(), 4, 4, out.data()));
            const int eight[8] = { 255, 0, 218, 182, 145, 109, 72, 36 };
            for (int t = 0; t < 8; ++t)
                EXPECT_EQ(at(out, 4, 4, t % 4, t / 4)[3], eight[t]) << t;
            block[0] = 0;
            block[1] = 255; // a0 <= a1: six levels, then 0 and 255
            ASSERT_TRUE(decodeS3tc(S3tcFormat::Dxt5, block.data(), block.size(), 4, 4, out.data()));
            const int six[8] = { 0, 255, 51, 102, 153, 204, 0, 255 };
            for (int t = 0; t < 8; ++t)
                EXPECT_EQ(at(out, 4, 4, t % 4, t / 4)[3], six[t]) << t;
        }

        TEST(ResourceS3tcDecode, partialEdgeBlocksAndShortData)
        {
            // 6 x 5: 2 x 2 blocks, the right and bottom ones only partly inside the image.
            std::vector<std::uint8_t> blocks(4 * 8);
            putColour(blocks, 0, red, red, 0);
            putColour(blocks, 8, blue, blue, 0);
            putColour(blocks, 16, blue, blue, 0);
            putColour(blocks, 24, red, red, 0);
            std::vector<std::uint8_t> out(6 * 5 * 3, 7);
            ASSERT_TRUE(decodeS3tc(S3tcFormat::Dxt1Rgb, blocks.data(), blocks.size(), 6, 5, out.data()));
            EXPECT_EQ(at(out, 3, 6, 3, 3), (Px{ 255, 0, 0, -1 }));
            EXPECT_EQ(at(out, 3, 6, 4, 3), (Px{ 0, 0, 255, -1 }));
            EXPECT_EQ(at(out, 3, 6, 0, 4), (Px{ 0, 0, 255, -1 }));
            EXPECT_EQ(at(out, 3, 6, 5, 4), (Px{ 255, 0, 0, -1 }));
            std::vector<std::uint8_t> untouched(out);
            EXPECT_FALSE(decodeS3tc(S3tcFormat::Dxt1Rgb, blocks.data(), blocks.size() - 1, 6, 5, out.data()));
            EXPECT_FALSE(decodeS3tc(S3tcFormat::Dxt1Rgb, blocks.data(), blocks.size(), 0, 5, out.data()));
            EXPECT_EQ(out, untouched);
        }

        // The 31 retail world textures stored compressed without mips (a read-only scan of the
        // three BSAs' DDS headers, 2026-12-01; server/test/texmipsplan.test.ts pins the list on
        // the data), and GUI textures that must stay as they are.
        TEST(ResourceS3tcDecode, buildsMipsForWorldTexturesOnly)
        {
            for (std::string_view world : { "textures/a_bear_helm.dds", "textures/a_bear_boot1.dds",
                     "textures/a_bear_pauldron.dds", "textures/tx_sewer_wall_01.dds", "textures/tx_waterfall_01.dds",
                     "textures/tx_w_nordic_claymore_edge.dds", "textures/tx_blade00.dds",
                     "textures/tx_mh_door_burnt.dds", "textures/tx_bm_holly_03.dds", "textures/tx_masser_new.dds",
                     "textures/nvwater/menu_lookalike.dds" })
                EXPECT_TRUE(buildsMissingMips(world)) << world;
            for (std::string_view gui : { "textures/menu_head_block_top.dds", "textures/tx_menubook.dds",
                     "textures/tx_menu_8x8black.dds", "textures/target.dds", "textures/tx_scroll_bar.dds",
                     "icons/a/tx_bear_helmet.dds", "icons/map_marker_red.dds", "bookart/magicstonemap4.dds",
                     "splash/splash_bonelord.tga", "meshes/x/whatever.dds", "" })
                EXPECT_FALSE(buildsMissingMips(gui)) << gui;
        }

        // The load-time cost: every retail texture the rule takes, decoded once (0.85 M texels:
        // the five bear armour pieces, waterfalls, sewer walls, ...). The engine pays this only
        // for the ones a scene actually loads, once each; the GPU builds the chain on WebGL2.
        TEST(ResourceS3tcDecode, decodingEveryRetailTextureTheRuleTakesIsCheap)
        {
            struct Size
            {
                S3tcFormat f;
                int w, h, n;
            };
            const Size sizes[] = { { S3tcFormat::Dxt3, 256, 256, 7 }, { S3tcFormat::Dxt3, 256, 512, 1 },
                { S3tcFormat::Dxt1Rgb, 256, 256, 2 }, { S3tcFormat::Dxt1Rgb, 128, 256, 1 },
                { S3tcFormat::Dxt1Rgb, 128, 128, 2 }, { S3tcFormat::Dxt3, 128, 128, 2 }, { S3tcFormat::Dxt3, 64, 64, 5 },
                { S3tcFormat::Dxt1Rgb, 64, 64, 2 }, { S3tcFormat::Dxt3, 32, 32, 2 }, { S3tcFormat::Dxt3, 8, 32, 1 },
                { S3tcFormat::Dxt1Rgb, 8, 64, 2 }, { S3tcFormat::Dxt1Rgb, 8, 8, 4 } };
            std::size_t texels = 0;
            int textures = 0;
            for (const Size& s : sizes)
            {
                texels += static_cast<std::size_t>(s.w) * s.h * s.n;
                textures += s.n;
            }
            EXPECT_EQ(textures, 31);
            EXPECT_EQ(texels, 851456u);
            constexpr int runs = 10;
            std::vector<std::uint8_t> in(s3tcLevelSize(S3tcFormat::Dxt3, 256, 512), 0x5A);
            std::vector<std::uint8_t> out(256 * 512 * 4);
            const auto start = std::chrono::steady_clock::now();
            for (int r = 0; r < runs; ++r)
                for (const Size& s : sizes)
                    for (int i = 0; i < s.n; ++i)
                        ASSERT_TRUE(decodeS3tc(s.f, in.data(), in.size(), s.w, s.h, out.data()));
            const double ms
                = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count() / runs;
            std::cout << "[ decode   ] " << textures << " textures, " << texels << " texels, all decoded in " << ms
                      << " ms (host build; wasm is ~1.5-2x)\n";
            EXPECT_LT(ms, 100.0);
        }
    }
}
