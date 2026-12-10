#ifndef OPENMW_MWRENDER_PROCEDURALGROUNDCOVER_H
#define OPENMW_MWRENDER_PROCEDURALGROUNDCOVER_H

// OT3-1065 round 4 row 45: procedural groundcover from the player's own vanilla flora.
//
// No asset ships: the instances are vanilla Morrowind.bsa flora meshes, placed on exterior land whose
// terrain texture (LTEX filename) is in a per-region grass list. Placement depends only on the cell
// coordinates, the land's texture/height data and a fixed seed, so every client sees the same field.
//
// This file is pure C++ (std only, no OSG/ESM) so the placement can be unit-tested on the host
// (server/test/proceduralgroundcover.test.ts compiles it with g++).

#include <array>
#include <cstdint>
#include <functional>
#include <string_view>
#include <vector>

namespace MWRender::ProceduralGroundcover
{
    // Biome of one VTEX texel. None = no grass there.
    enum class Biome : std::int8_t
    {
        None = -1,
        Grass = 0, // Ascadian Isles / Grazelands lush grass
        Scrub = 1, // West Gash scrub, rocky/dirt grass: sparser
        Swamp = 2, // Bitter Coast grass/moss/undergrowth: grass plus a few ferns
        Blocked = 3, // road / cobble / tilled: never grass here or on the texels blended into it
    };

    constexpr int sTexelsPerCell = 16; // ESM::Land::LAND_TEXTURE_SIZE
    constexpr float sCellSize = 8192.f; // ESM::Land::REAL_SIZE
    constexpr std::uint32_t sSeed = 0x4D57u; // fixed: "MW". Changing it changes every player's field.
    constexpr int sGridPerCell = 64; // candidate grid at density 1.0: one per 128 units, jittered
    constexpr float sMaxSlope = 0.75f; // rise over run; steeper ground gets nothing
    constexpr float sMinHeight = 8.f; // world z; at or below sea level (0) gets nothing

    struct Placement
    {
        std::uint32_t mMesh; // index into meshes()
        float mX, mY, mZ; // world position
        float mRotZ; // radians
        float mScale;
    };

    struct Exclusion
    {
        float mX, mY, mRadius; // world units
    };

    struct CellInput
    {
        int mCellX = 0;
        int mCellY = 0;
        // Row-major [y * 16 + x], x east, y north (ESM::LandData::getTextures order).
        std::array<Biome, sTexelsPerCell * sTexelsPerCell> mBiomes{};
        std::vector<Exclusion> mExclusions;
    };

    // Lower-case texture stem ("tx_grass_01", no directory, no extension) -> biome.
    Biome classifyTexture(std::string_view textureStem);

    // "Textures\\Tx_Grass_01.tga" -> "tx_grass_01".
    std::string_view textureStem(std::string_view path, std::array<char, 64>& buffer);

    // The short list of vanilla Morrowind.bsa flora meshes used (VFS-normalized paths).
    const std::vector<std::string_view>& meshes();

    std::uint32_t hash(std::uint32_t a, std::uint32_t b, std::uint32_t c, std::uint32_t d);

    // Deterministic: the same input, density and height function give the same placements in the same
    // order. A higher density gives a superset of a lower one (each candidate has a fixed threshold).
    std::vector<Placement> place(
        const CellInput& input, float density, const std::function<float(float, float)>& heightAt);
}

#endif
