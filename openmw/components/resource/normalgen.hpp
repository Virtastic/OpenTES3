// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_RESOURCE_NORMALGEN_HPP
#define OPENMW_COMPONENTS_RESOURCE_NORMALGEN_HPP

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string_view>
#include <vector>

namespace Resource::NormalGen
{
    /// OT3-1157: tangent-space normal maps (and, on the high tier, specular/gloss maps) generated
    /// in the browser from the player's own diffuse textures. Nothing is shipped or uploaded: the
    /// maps live in memory and are made from the decoded diffuse. Pure C++ (no OSG), so the host
    /// tests compile and run it as it is (server/test/normalgen.test.ts).
    ///
    /// The rules are the G1-G5 of the OT3-1065 note normals-generated-quality.md:
    ///  G1 wrap per axis: the Sobel wraps only on an axis whose edges are continuous.
    ///  G2 clean height: the logarithm of the luminance (so shade counts alike on dark and light
    ///     paint) blurred 0.7 px (kills the DXT block grid), minus a broad blur
    ///     (radius w/24: painted shading is not height), cutout texels take their neighbours'.
    ///     A slope where the hue changes as well is paint, not shade: it is taken back (OT3-2511).
    ///  G3 the small slopes (grain, compression) shrink against the large ones (joints, cracks); then
    ///     the gain brings the strong slopes to the class target, at most kMaxGain, and no slope
    ///     passes the class's steepest.
    ///  G4 mips from the mean slope, x0.8 per level (relief fades with range).
    ///  G5 gloss (high tier), half the normal map's size: rgb = the class's f0, alpha = shininess / 255 from the class roughness,
    ///     rougher in crevices, Toksvig per mip.
    enum class MaterialClass
    {
        Off, ///< no map: skin, bodies, heads, hair, sky, water, effects, GUI, signs, foliage cards
        Stone, ///< stone, brick, rock: 12 deg
        Wood, ///< 9 deg
        Terrain, ///< ground: 6 deg
        Plaster, ///< plaster, marble: 4 deg
        Metal, ///< 3 deg (its look comes from specular)
        Dwemer, ///< Dwemer metal: 3 deg, copper f0
        Cloth, ///< 3 deg
        Default, ///< 5 deg
    };

    /// The class of a texture by its normalised VFS path (lowercase, forward slashes), e.g.
    /// "textures/tx_wall_brick_imp_01.dds". Anything not under textures/ is Off.
    MaterialClass classify(std::string_view normalizedPath);

    /// Target median tilt in degrees (0 for Off).
    float targetTiltDegrees(MaterialClass cls);

    /// The steepest slope of a class in degrees: no painted line becomes a cliff.
    float maxTiltDegrees(MaterialClass cls);

    /// Blinn-Phong terms of the class for G5: specular colour (f0, grey unless metal) and roughness.
    struct ClassSpecular
    {
        float mF0[3];
        float mRoughness;
    };
    ClassSpecular classSpecular(MaterialClass cls);

    /// Blinn-Phong shininess of a roughness: 2 / r^4 - 2, clamped to [1, 255] (the _spec map's
    /// alpha is read as shininess / 255 by objects.frag).
    float shininessOf(float roughness);

    struct Wrap
    {
        bool mU = false; ///< left and right edges continuous: the texture tiles along U
        bool mV = false; ///< top and bottom rows continuous
    };

    /// G1: an axis tiles when the mean luminance step across its edge is below 1.6x the mean step
    /// between interior neighbours along it (plus a small floor for flat images).
    Wrap detectWrap(const std::uint8_t* rgba, int width, int height);

    struct Options
    {
        MaterialClass mClass = MaterialClass::Default;
        /// 1 = full size, 2 = half size (the mid tier), 4 = quarter.
        int mDownscale = 2;
        /// Largest output edge; a larger texture is downscaled further (keeps one map's cost bounded).
        int mMaxSize = 256;
        /// G5: also build the specular/gloss map.
        bool mGloss = false;
        /// The joints are painted lighter than the stones: light is low (materials.yaml light-joints).
        bool mLightIsLow = false;
        /// OT3-1181: the material table's roughness for G5, when a rule of materials.yaml matched.
        std::optional<float> mRoughness;
    };

    struct Level
    {
        int mWidth = 0;
        int mHeight = 0;
        /// RG8 (normal x, y as unorm; z is reconstructed by the shader) or RGBA8 (gloss map).
        std::vector<std::uint8_t> mData;
    };

    struct Result
    {
        std::vector<Level> mNormal; ///< RG8, level 0 first, down to 1x1
        std::vector<Level> mGloss; ///< RGBA8, from half the size down; empty unless Options::mGloss
        Wrap mWrap;
        float mGain = 0.f; ///< the G3 gain applied to the unit-strength slopes
        float mMedianTiltDegrees = 0.f; ///< of level 0
    };

    /// Generates the maps from an RGBA8 image (rows in stored order, the order the diffuse is
    /// uploaded in, so the normal's +x follows +s and +y follows +t). False when the class is Off,
    /// the image is under 32 px on an edge, or it is flat (no relief to show).
    bool generate(const std::uint8_t* rgba, int width, int height, const Options& options, Result& out);

    namespace Old
    {
        /// The relief before OT3-2511 (normalgenold.cpp): only for ?relief=old. mLightIsLow is not read.
        bool generate(const std::uint8_t* rgba, int width, int height, const Options& options, Result& out);
    }

    /// Bytes held by a result (all levels of both maps).
    std::size_t byteSize(const Result& result);

    /// Encodes a unit-length tangent-space normal's x and y as RG8 (0.5, 0.5 is flat).
    inline std::uint8_t encodeUnorm(float v)
    {
        const float f = (v * 0.5f + 0.5f) * 255.f + 0.5f;
        return static_cast<std::uint8_t>(f < 0.f ? 0.f : (f > 255.f ? 255.f : f));
    }
}

#endif
