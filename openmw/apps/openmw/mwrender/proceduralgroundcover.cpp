#include "proceduralgroundcover.hpp"

#include <cmath>
#include <cstddef>

namespace MWRender::ProceduralGroundcover
{
    namespace
    {
        struct TextureBiome
        {
            std::string_view mStem;
            Biome mBiome;
        };

        // Derived from the LTEX records of the retail Morrowind.esm (texture filename, lower case, no
        // extension). Matching on the filename, not the LTEX id, keeps a mod's replacement LTEX with the
        // same texture working.
        constexpr TextureBiome sTextures[] = {
            // Ascadian Isles (LTEX AI_Grass, AI_Grass_02, AI_Clover, AI_Grass_Dirt, AI_Grass_Rocky)
            { "tx_grass_01", Biome::Grass },
            { "tx_ai_grass_01", Biome::Grass },
            { "tx_ai_clover_02", Biome::Grass },
            { "tx_ai_grass_dirt_01", Biome::Scrub },
            { "tx_grass_rocky_01", Biome::Scrub },
            // Grazelands (GL_Grass_01..05, GL_Dirt_Grass_01/02)
            { "tx_gl_grass_01", Biome::Grass },
            { "tx_gl_grass_02", Biome::Grass },
            { "tx_gl_grass_07", Biome::Grass },
            { "tx_gl_grass_10", Biome::Grass },
            { "tx_gl_grass_12", Biome::Grass },
            { "tx_gl_dirt_grass_01", Biome::Scrub },
            { "tx_gl_dirt_grass_02", Biome::Scrub },
            // West Gash (WG_Scrub Plain, WG_dirtscrub, WG_rockyscrub)
            { "tx_scrubplain_01", Biome::Scrub },
            { "tx_wg_dirtscrub_01", Biome::Scrub },
            { "tx_rockyscrub_01", Biome::Scrub },
            // Bitter Coast
            { "tx_bc_grass", Biome::Swamp },
            { "tx_bc_moss", Biome::Swamp },
            { "tx_bc_undergrowth", Biome::Swamp },
            { "tx_bc_scrub", Biome::Swamp },
            // Blacklist: roads and paving. Grass is kept off these and off the texels blended into them.
            { "tx_cobblestone_01", Biome::Blocked },
            { "tx_wg_road_01", Biome::Blocked },
            { "tx_wg_dirtroad_01", Biome::Blocked },
            { "tx_wg_cobblestones_01", Biome::Blocked },
            { "tx_wg_mainroad_01", Biome::Blocked },
            { "tx_ai_dirtroad_01", Biome::Blocked },
            { "tx_ai_mainroad_01", Biome::Blocked },
            { "tx_ai_tilled_dirt_01", Biome::Blocked },
            { "tx_ac_dirtroad_01", Biome::Blocked },
            { "tx_bc_mainroad_01", Biome::Blocked },
        };

        // Indices into meshes().
        enum Mesh : std::uint32_t
        {
            Grass02 = 0,
            Grass03 = 1,
            Grass04 = 2,
            Fern03 = 3,
            Fern04 = 4,
        };

        float unit(std::uint32_t h)
        {
            return static_cast<float>(h >> 8) * (1.f / 16777216.f);
        }

        Biome biomeAt(const CellInput& input, int tx, int ty)
        {
            if (tx < 0 || ty < 0 || tx >= sTexelsPerCell || ty >= sTexelsPerCell)
                return Biome::None;
            return input.mBiomes[static_cast<std::size_t>(ty * sTexelsPerCell + tx)];
        }

        float biomeAcceptance(Biome biome)
        {
            switch (biome)
            {
                case Biome::Grass:
                    return 1.f;
                case Biome::Swamp:
                    return 0.7f;
                case Biome::Scrub:
                    return 0.45f;
                default:
                    return 0.f;
            }
        }

        std::uint32_t pickMesh(Biome biome, float u)
        {
            if (biome == Biome::Swamp)
                return u < 0.6f ? Grass03 : (u < 0.85f ? Fern04 : Fern03);
            if (biome == Biome::Scrub)
                return u < 0.5f ? Grass03 : Grass04;
            return u < 0.4f ? Grass02 : (u < 0.7f ? Grass03 : Grass04);
        }
    }

    Biome classifyTexture(std::string_view stem)
    {
        for (const TextureBiome& t : sTextures)
            if (t.mStem == stem)
                return t.mBiome;
        return Biome::None;
    }

    std::string_view textureStem(std::string_view path, std::array<char, 64>& buffer)
    {
        const std::size_t slash = path.find_last_of("/\\");
        if (slash != std::string_view::npos)
            path.remove_prefix(slash + 1);
        const std::size_t dot = path.find_last_of('.');
        if (dot != std::string_view::npos)
            path = path.substr(0, dot);
        if (path.size() > buffer.size())
            return {};
        for (std::size_t i = 0; i < path.size(); ++i)
        {
            const char c = path[i];
            buffer[i] = (c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c;
        }
        return std::string_view(buffer.data(), path.size());
    }

    const std::vector<std::string_view>& meshes()
    {
        // Vanilla Morrowind.bsa, the small ones only (2.9-5 KB grass, 16.7 KB ferns; verified present in
        // the retail BSA). The heavier flora_grass_01 / flora_bc_grass_* / flora_bc_fern_01/02 are left out.
        static const std::vector<std::string_view> sMeshes = {
            "meshes/f/flora_grass_02.nif",
            "meshes/f/flora_grass_03.nif",
            "meshes/f/flora_grass_04.nif",
            "meshes/f/flora_bc_fern_03.nif",
            "meshes/f/flora_bc_fern_04.nif",
        };
        return sMeshes;
    }

    std::uint32_t hash(std::uint32_t a, std::uint32_t b, std::uint32_t c, std::uint32_t d)
    {
        std::uint32_t h = sSeed;
        for (std::uint32_t v : { a, b, c, d })
        {
            h ^= v + 0x9e3779b9u + (h << 6) + (h >> 2);
            h ^= h >> 16;
            h *= 0x7feb352du;
            h ^= h >> 15;
            h *= 0x846ca68bu;
            h ^= h >> 16;
        }
        return h;
    }

    std::vector<Placement> place(
        const CellInput& input, float density, const std::function<float(float, float)>& heightAt)
    {
        std::vector<Placement> out;
        if (!(density > 0.f))
            return out;
        const float step = sCellSize / sGridPerCell;
        const float texel = sCellSize / sTexelsPerCell;
        const float originX = static_cast<float>(input.mCellX) * sCellSize;
        const float originY = static_cast<float>(input.mCellY) * sCellSize;
        const auto cx = static_cast<std::uint32_t>(input.mCellX);
        const auto cy = static_cast<std::uint32_t>(input.mCellY);

        for (int gy = 0; gy < sGridPerCell; ++gy)
        {
            for (int gx = 0; gx < sGridPerCell; ++gx)
            {
                const auto idx = static_cast<std::uint32_t>(gy * sGridPerCell + gx);
                const std::uint32_t h0 = hash(cx, cy, idx, 0);
                const std::uint32_t h1 = hash(cx, cy, idx, 1);
                const std::uint32_t h2 = hash(cx, cy, idx, 2);
                const float lx = (static_cast<float>(gx) + unit(h1)) * step;
                const float ly = (static_cast<float>(gy) + unit(h2)) * step;

                const int tx = static_cast<int>(lx / texel);
                const int ty = static_cast<int>(ly / texel);
                const Biome biome = biomeAt(input, tx, ty);
                const float accept = biomeAcceptance(biome);
                if (accept <= 0.f)
                    continue;

                // Clumps: a fixed factor per 1024-unit patch, so the field is not an even carpet.
                const auto px = static_cast<std::uint32_t>(lx / 1024.f);
                const auto py = static_cast<std::uint32_t>(ly / 1024.f);
                const float clump = 0.35f + 0.65f * unit(hash(cx, cy, px * 8u + py, 3));
                if (unit(h0) >= density * accept * clump)
                    continue;

                // Keep off roads: the texel and its neighbours toward the point (the terrain blends there).
                const int nx = (lx - static_cast<float>(tx) * texel) < texel * 0.5f ? tx - 1 : tx + 1;
                const int ny = (ly - static_cast<float>(ty) * texel) < texel * 0.5f ? ty - 1 : ty + 1;
                if (biomeAt(input, nx, ty) == Biome::Blocked || biomeAt(input, tx, ny) == Biome::Blocked
                    || biomeAt(input, nx, ny) == Biome::Blocked)
                    continue;

                const float wx = originX + lx;
                const float wy = originY + ly;
                bool excluded = false;
                for (const Exclusion& e : input.mExclusions)
                {
                    const float dx = wx - e.mX, dy = wy - e.mY;
                    if (dx * dx + dy * dy < e.mRadius * e.mRadius)
                    {
                        excluded = true;
                        break;
                    }
                }
                if (excluded)
                    continue;

                const float z = heightAt(wx, wy);
                if (!(z > sMinHeight))
                    continue;
                const float probe = 32.f;
                const float sx = (heightAt(wx + probe, wy) - z) / probe;
                const float sy = (heightAt(wx, wy + probe) - z) / probe;
                if (sx * sx + sy * sy > sMaxSlope * sMaxSlope)
                    continue;

                const std::uint32_t h3 = hash(cx, cy, idx, 4);
                Placement p;
                p.mMesh = pickMesh(biome, unit(h3));
                p.mX = wx;
                p.mY = wy;
                p.mZ = z;
                p.mRotZ = unit(hash(cx, cy, idx, 5)) * 6.2831853f;
                p.mScale = 0.7f + 0.5f * unit(hash(cx, cy, idx, 6));
                out.push_back(p);
            }
        }
        return out;
    }
}
