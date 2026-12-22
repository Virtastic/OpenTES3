// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_RESOURCE_S3TCDECODE_HPP
#define OPENMW_COMPONENTS_RESOURCE_S3TCDECODE_HPP

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string_view>

namespace Resource
{
    /// OT3-1070: a block-compressed texture that ships without stored mipmaps cannot get them on
    /// WebGL2 (glGenerateMipmap refuses compressed data, so the OSG patch samples it LINEAR, one
    /// level: shimmer at range), and WebGPU uploads it one level too. ImageManager decodes such a
    /// texture to RGB(A)8 once, at load, from the player's own file; both renderers then give it
    /// a mip chain the way they do for any uncompressed image (WebGL2: glGenerateMipmap on the
    /// GPU; WebGPU: the bridge's CPU box filter). Nothing derived from the data is stored.
    enum class S3tcFormat
    {
        Dxt1Rgb, ///< GL_COMPRESSED_RGB_S3TC_DXT1: 3-colour index 3 reads opaque black
        Dxt1Rgba, ///< GL_COMPRESSED_RGBA_S3TC_DXT1: 3-colour index 3 reads transparent black
        Dxt3,
        Dxt5,
    };

    /// The S3TC format of a GL pixel format enum, or nothing for any other format.
    std::optional<S3tcFormat> s3tcFormatOf(std::uint32_t glPixelFormat);

    /// Bytes per texel of the decoded image: 3 (GL_RGB) for RGB DXT1, else 4 (GL_RGBA).
    int s3tcDecodedChannels(S3tcFormat format);

    /// Bytes of one level of `width` x `height` (partial edge blocks count whole).
    std::size_t s3tcLevelSize(S3tcFormat format, int width, int height);

    /// Bytes before mip `level` in a DDS that stores its chain (level 0 is width x height).
    std::size_t s3tcLevelOffset(S3tcFormat format, int width, int height, int level);

    /// Finding 664: whether WebGL2 gets a compressed level 0 of this size as it is. OSG drops a compressed
    /// image with a side that is no power of two (it would have to rescale it), and WebGL2 itself
    /// refuses a side that is no multiple of 4.
    bool s3tcUploads(int width, int height);

    /// OT3-1151: the stored level to decode where the GPU has no S3TC. RGB(A)8 takes 4 to 8 times the
    /// memory, and those GPUs are phones and small boards, so past 1024 texels a side it is the first
    /// stored level that fits. `levels`: how many the file stores (1: no chain).
    int s3tcDecodeLevel(int width, int height, int levels);

    /// Decodes one level into `out` (width * height * s3tcDecodedChannels bytes, rows in stored
    /// order). False, with `out` untouched, when `size` is short or a dimension is not positive.
    /// Colours follow the EXT_texture_compression_s3tc rules: RGB565 endpoints widened by bit
    /// replication, the 1/3 and 2/3 (or 1/2) interpolants rounded down; DXT3/DXT5 colour blocks
    /// always in 4-colour mode; DXT3 alpha nibbles x 17; DXT5 8- or 6-level alpha.
    bool decodeS3tc(S3tcFormat format, const std::uint8_t* data, std::size_t size, int width, int height,
        std::uint8_t* out);

    /// Whether a texture at this VFS path (normalised: lowercase, forward slashes) gets its
    /// missing mips built. World textures only: under textures/, never the GUI's own textures
    /// there (menu_*, tx_menu*, the crosshair target.dds, tx_scroll_bar.dds), and never icons/,
    /// bookart/ or splash/ (GUI, drawn 1:1, pixel-exact; a decode would also cost memory there).
    bool buildsMissingMips(std::string_view normalizedPath);
}

#endif
