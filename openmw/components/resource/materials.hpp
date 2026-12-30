// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_RESOURCE_MATERIALS_H
#define OPENMW_COMPONENTS_RESOURCE_MATERIALS_H

#include <cstddef>
#include <cstdint>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <vector>

#include "normalgen.hpp"

namespace VFS
{
    class Manager;
}

namespace Resource
{
    /// OT3-1181: the material class of a texture, from its name. Retail data has no usable specular
    /// (every Morrowind NIF's is zeroed by the loader, the expansions' is one exporter default), so
    /// PBR-lite (OT3-1199), its ambient specular (OT3-1208), wetness (OT3-1216), the glass and metal
    /// classes (OT3-1227/1243/1261/1313), the painted-highlight scale and grit floor (OT3-1290/1299)
    /// and the generated normal maps' class (OT3-1157, the `normal:` field) all read this one table:
    /// files/data/materials/materials.yaml (VFS materials/materials.yaml). Names and numbers only.
    struct Material
    {
        std::string mClass = "default";
        float mF0[3] = { 0.04f, 0.04f, 0.04f }; ///< linear reflectance at normal incidence
        float mRoughness = 0.85f; ///< perceptual roughness of the class (before grit and painted)
        float mMetal = 0.f; ///< 0 dielectric .. 1 metal (M1: the diffuse keeps 1 - 0.5 * metal)
        float mPainted = 1.f; ///< P1/M2: the computed highlight's scale (1 = no painted shine)
        bool mWet = false; ///< wetness darkens and smooths it when it faces up in rain (OT3-1216)
        bool mGlass = false; ///< G2: light through it (OT3-1243)
        bool mGrit = false; ///< P3: speck-dense metal, roughness floor kGritRoughness
        bool mLightJoints = false; ///< its joints are painted lighter than the stones: light is low
        std::optional<NormalGen::MaterialClass> mNormal; ///< OT3-1157's class, when the table says
        bool mMatched = false; ///< a rule of the table matched (not the name heuristic's fallback)
    };

    /// P3: the roughness floor of a grit texture.
    constexpr float kGritRoughness = 0.55f;

    /// The roughness the shader gets: the class's, at least kGritRoughness for grit, plus M2's
    /// painted bump 0.15 * (1 - painted) / 0.65 (at 0.35: +0.15) when `painted` is on. In [0.02, 1].
    float effectiveRoughness(const Material& m, bool painted);

    /// The specular scale the shader gets (M2): the class's painted scale, or 1 when `painted` is off.
    inline float effectivePainted(const Material& m, bool painted)
    {
        return painted ? m.mPainted : 1.f;
    }

    class MaterialTable
    {
    public:
        /// Throws std::runtime_error on malformed input (the message names the entry). "" parses to
        /// a table whose every lookup is the built-in default. `agedIron`: the rule `aged-iron` counts, before the others.
        static MaterialTable parse(std::string_view yaml, bool agedIron = false);

        /// The material of a texture by its VFS path (any case, either slash; "textures/" and the
        /// extension are dropped, so "Textures\\Tx_Dwrv_Wall60.dds" and "tx_dwrv_wall60" agree).
        /// Rules in file order, first match wins; then `painted-except` and `grit`; a name no rule
        /// matches takes the class `fallback` maps NormalGen::classify's class to.
        Material lookup(std::string_view path) const;

        /// The class a name maps to before painted/grit (for tests and the log).
        const Material& defaultMaterial() const { return mDefault; }
        std::size_t classCount() const { return mClasses.size(); }
        std::size_t ruleCount() const { return mRules.size(); }
        /// A number of the text it was parsed from: another table, another number.
        std::uint32_t hash() const { return mHash; }

        /// OT3-2213: may this texture repeat itself as grain up close? (`grain`: whole names, no globs)
        bool hasGrain(std::string_view path) const { return mGrain.contains(baseName(path)); }
        std::size_t grainCount() const { return mGrain.size(); }

        /// '*' matches any run (also empty); everything else literally. Both sides lower case.
        static bool globMatch(std::string_view glob, std::string_view name);

        /// "textures/tx_a_b.dds" -> "tx_a_b" (lower case, last path part, no extension).
        static std::string baseName(std::string_view path);

    private:
        struct Rule
        {
            std::string mClass;
            std::vector<std::string> mGlobs;
        };
        std::uint32_t mHash = 0;
        Material mDefault;
        std::map<std::string, Material, std::less<>> mClasses;
        std::vector<Rule> mRules;
        std::vector<std::string> mPaintedExcept;
        std::vector<std::string> mGrit;
        std::set<std::string, std::less<>> mGrain;
        std::vector<std::string> mLightJoints;
        std::map<NormalGen::MaterialClass, std::string> mFallback;
    };

    /// The table the engine loaded once from the VFS (materials/materials.yaml); an absent or
    /// malformed file logs and gives the built-in default (everything shades as today).
    /// `file` and `agedIron` count on the first call only (engine.cpp, before any other thread runs).
    const MaterialTable& sharedMaterials(
        const VFS::Manager* vfs, const char* file = "materials/materials.yaml", bool agedIron = false);
}

#endif
