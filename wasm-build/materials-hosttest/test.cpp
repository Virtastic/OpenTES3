// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1181/1199/1208/1216/1227/1261/1290/1299: host test of the material table (materials.cpp on the
// shipped materials.yaml) and the PBR-lite maths (pbrmath.hpp, the C++ twin of lib/light/pbrlite*.glsl).
// Built and run by server/test/pbrlite.test.ts: test <materials.yaml>. Prints "ok   <name>" or
// "FAIL <name>: <why>" per check, then "<n> failure(s)".
#include <components/resource/materials.hpp>
#include <components/sceneutil/pbrmath.hpp>

#include <cmath>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <sstream>
#include <stdexcept>
#include <string>

namespace
{
    int failures = 0;

    void check(bool ok, const std::string& name, const std::string& why = "")
    {
        if (ok)
            std::printf("ok   %s\n", name.c_str());
        else
        {
            ++failures;
            std::printf("FAIL %s: %s\n", name.c_str(), why.c_str());
        }
    }

    bool near(float a, float b, float eps = 1e-3f)
    {
        return std::fabs(a - b) <= eps;
    }

    std::string str(float v)
    {
        std::ostringstream o;
        o << v;
        return o.str();
    }
}

int main(int argc, char** argv)
{
    using namespace Resource;
    namespace P = SceneUtil::Pbr;
    if (argc < 2)
    {
        std::printf("usage: test <materials.yaml>\n");
        return 2;
    }
    std::ifstream in(argv[1]);
    const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    MaterialTable t;
    try
    {
        t = MaterialTable::parse(text);
        check(true, "the shipped materials.yaml parses");
    }
    catch (const std::exception& e)
    {
        check(false, "the shipped materials.yaml parses", e.what());
        std::printf("%d failure(s)\n", failures);
        return 1;
    }
    check(t.classCount() >= 20 && t.ruleCount() >= 15, "the table has its classes and rules",
        std::to_string(t.classCount()) + " classes, " + std::to_string(t.ruleCount()) + " rules");

    // Globs and names.
    check(MaterialTable::globMatch("tx_dwrv_*", "tx_dwrv_wall60") && !MaterialTable::globMatch("tx_dwrv_*", "tx_dwe_x")
            && MaterialTable::globMatch("*glass*", "glass") && MaterialTable::globMatch("a*b*c", "axxbyyc")
            && !MaterialTable::globMatch("a*b*c", "axxbyy"),
        "globs: * matches any run");
    check(MaterialTable::baseName("Textures\\Tx_Dwrv_Wall60.DDS") == "tx_dwrv_wall60", "names: folder, case and extension dropped");

    // Classes (the glass-metal note's table; OT3-1290 painted scale; OT3-1299 grit).
    const Material silver = t.lookup("textures/tx_a_silver_cuirass.dds");
    check(silver.mClass == "silver" && near(silver.mPainted, 0.35f) && near(silver.mMetal, 0.5f),
        "tx_a_silver_cuirass is silver gear, painted 0.35", silver.mClass + " " + str(silver.mPainted));
    const Material wall = t.lookup("textures/tx_dwrv_wall60.dds");
    check(wall.mClass == "dwemer" && near(wall.mPainted, 1.f) && wall.mGrit, "tx_dwrv_wall60: Dwemer, not painted, grit",
        wall.mClass + " " + str(wall.mPainted));
    check(near(effectiveRoughness(wall, true), 0.55f), "grit floors the roughness at 0.55", str(effectiveRoughness(wall, true)));
    check(near(effectiveRoughness(silver, true), 0.35f + 0.15f) && near(effectiveRoughness(silver, false), 0.35f)
            && near(effectivePainted(silver, false), 1.f),
        "M2: painted 0.35 adds 0.15 roughness; ?painted=0 drops both", str(effectiveRoughness(silver, true)));
    const Material hair = t.lookup("textures/tx_b_n_nord_f_hair01.dds");
    check(hair.mClass == "none" && !hair.mWet, "hair and bodies are none, and stay dry", hair.mClass);
    check(t.lookup("textures/tx_sewer_waterwell00.dds").mClass == "stone" && t.lookup("textures/tx_waterfall_01.dds").mClass == "none",
        "the wall of a sewer well is stone, water is not");
    check(t.lookup("textures/tx_book_daedric_01.dds").mClass == "paper", "a daedric book is paper, not daedric metal");
    check(t.lookup("textures/tx_a_glass_cuirass.dds").mClass == "glass-armour", "glass armour is its own class");
    check(t.lookup("textures/tx_glass_bottle_green.dds").mGlass, "a bottle is glass (G2)");
    check(t.lookup("textures/tx_item_pot_glass_peach_01.dds").mClass == "glass-pale", "pale vessels before the dark bottles");
    check(t.lookup("textures/tx_glass_amber_02.dds").mClass == "default", "window glass is excluded");
    check(t.lookup("textures/tx_w_arrow01.dds").mPainted == 1.f, "painted-except: an arrow's shine is not painted");
    check(!t.lookup("textures/tx_a_silver_cuirass.dds").mGrit, "grit only where listed");
    // Fallback to the generated normal maps' name heuristic (OT3-1157): one source of truth.
    const Material brick = t.lookup("textures/tx_wall_brick_imp_01.dds");
    check(brick.mClass == "stone" && brick.mWet && brick.mNormal == NormalGen::MaterialClass::Stone,
        "an unlisted stone name falls back to the heuristic's class", brick.mClass);
    const Material unknown = t.lookup("textures/tx_zzz_unknown.dds");
    check(unknown.mClass == "default" && near(unknown.mRoughness, 0.85f) && near(unknown.mF0[0], 0.04f) && unknown.mWet,
        "an unknown name is the default: f0 0.04, roughness 0.85, wets", unknown.mClass);
    check(t.lookup("textures/tx_dwrv_wall60.dds").mNormal == NormalGen::MaterialClass::Dwemer,
        "the table's normal: field names the generated map's class");

    // OT3-2510: names the word lists got wrong, each looked at on the retail file. A painted picture, figure
    // or plant card has no depth; ground, walls, wood, rope, leather and rings are what they are painted as.
    {
        using N = NormalGen::MaterialClass;
        const struct
        {
            const char* mName;
            const char* mClass;
            N mNormal;
        } looked[] = {
            { "tx_grass_01", "terrain", N::Terrain }, { "tx_gl_grass_07", "terrain", N::Terrain },
            { "tx_land_darkstone_grass", "terrain", N::Terrain }, { "tx_bm_grass_snow_02a", "terrain", N::Terrain },
            { "tx_ma_lavarock", "stone", N::Stone }, { "tx_imp_firebrick", "stone", N::Stone },
            { "tx_imp_floor_01", "stone", N::Stone }, { "tx_mh_trim_03", "stone", N::Stone },
            { "tx_dwe_brick00", "stone", N::Stone }, { "tx_ex_stronghold_plaster00", "stone", N::Stone },
            { "tx_wall_adobe_brown_02", "plaster", N::Plaster }, { "tx_hlaalu_wall2_01", "plaster", N::Plaster },
            { "tx_border_adobe_brown_01", "plaster", N::Plaster }, { "tx_redoran_hut_00", "plaster", N::Plaster },
            { "tx_dwe_stucco02", "plaster", N::Plaster }, { "tx_v_strip_01", "plaster", N::Plaster },
            { "tx_natural_cave_beam01", "wood", N::Wood }, { "tx_signpost_wood_01", "wood", N::Wood },
            { "tx_bamboo00", "wood", N::Wood }, { "tx_w_staff_pole", "wood", N::Wood },
            { "tx_rope_heavy", "fibre", N::Wood }, { "tx_wicker_tan", "fibre", N::Wood },
            { "tx_c_ring_common_1", "bronze", N::Metal }, { "tx_c_glove_common_1", "leather", N::Cloth },
            { "tx_a_netch_helm", "leather", N::Cloth }, { "tx_a_strap_leather", "leather", N::Cloth },
            { "tx_a_nordicfur_skirt", "fur", N::Cloth }, { "tx_a_orcish_cloth", "cloth", N::Cloth },
            { "tx_ashl_tent_02", "cloth", N::Cloth }, { "c_wool01_chest", "cloth", N::Cloth },
            { "tx_c_robecommon02_c_lowerbody", "cloth", N::Cloth }, { "tx_wickwheat_04", "none", N::Off },
            { "tx_bc_mushroom_02", "none", N::Off }, { "tx_bm_pine_04a", "none", N::Off },
            { "tx_creature_ashzombie_00", "none", N::Off }, { "tx_bone_skull_01", "none", N::Off },
            { "tx_labels_01", "none", N::Off }, { "tx_dwe_weat_clear", "none", N::Off },
            // and what must stay: the cards beside the ground, the gear beside its leather
            { "tx_ash_grass_01", "none", N::Off }, { "tx_grass_blade_01", "none", N::Off },
            { "tx_a_ebony_cuirass01", "ebony", N::Metal }, { "tx_w_iron_shortsword_blade", "steel", N::Metal },
            { "tx_bm_pine_needles_01", "terrain", N::Terrain },
        };
        for (const auto& l : looked)
        {
            const Material m = t.lookup(std::string("textures/") + l.mName + ".dds");
            const N n = m.mNormal.value_or(NormalGen::classify(std::string("textures/") + l.mName + ".dds"));
            check(m.mClass == l.mClass && n == l.mNormal, std::string("looked at: ") + l.mName + " is " + l.mClass, m.mClass);
        }
        check(t.lookup("tx_a_netch_helm").mMetal == 0.f && t.lookup("tx_a_netch_helm").mRoughness > 0.6f,
            "leather gear is no metal and does not shine like it");
    }

    bool threw = false;
    try
    {
        MaterialTable::parse("version: 1\nclasses:\n  a: {roughness: 2}\n");
    }
    catch (const std::exception&)
    {
        threw = true;
    }
    check(threw, "a roughness outside 0..1 is refused");
    threw = false;
    try
    {
        MaterialTable::parse("version: 1\nrules:\n  - {class: nope, match: [x]}\n");
    }
    catch (const std::exception&)
    {
        threw = true;
    }
    check(threw, "a rule naming an unknown class is refused");
    check(MaterialTable::parse("").lookup("textures/anything.dds").mClass == "default", "no file: everything is the default");

    // OT3-3645: old black iron, with the switch alone.
    {
        const MaterialTable aged = MaterialTable::parse(text, true);
        const auto same = [&](const char* name) { return aged.lookup(name).mClass == t.lookup(name).mClass; };
        const Material was = t.lookup("textures/tx_metal_strip_01.dds"), now = aged.lookup("textures/tx_metal_strip_01.dds");
        check(was.mClass == "arch-metal" && now.mClass == "old-iron", "aged iron: the bands of doors, with the switch alone",
            was.mClass + " " + now.mClass);
        bool rest = same("tx_wood_brown_posts_02") && same("tx_dwrv_wall60") && same("tx_a_steel_helmet") && same("tx_w_iron_dagger");
        for (const char* name : { "tx_metal_silver", "tx_metal_silver_strip_01", "tx_metal_pewter_01", "tx_metal_brass_01",
                 "tx_metal_6th_strip", "tx_daed_metal_01", "tx_mh_metal_01", "tx_metal_key_01" })
            rest = rest && same(name);
        rest = rest && same("tx_metal ring_01"); // brass by its colour
        check(rest && aged.lookup("tx_s_metal_strip").mClass == "old-iron" && aged.lookup("tx_s_metal_lock").mClass == "old-iron",
            "aged iron: silver, pewter, brass and the metal of ruins and gear stay");
        check(now.mNormal == was.mNormal && now.mWet == was.mWet, "aged iron: the same relief");
        check(aged.hash() != t.hash() && t.hash() == MaterialTable::parse(text, false).hash(), "aged iron: another table, another number");
        // Seen from the front, what it mirrors of the horizon (0.89 on a clear day), against its paint (0.16) in the shade of a clear morning (0.7).
        const auto mirrored = [](const Material& m) { return P::envBRDF(m.mF0[0], m.mRoughness, 1.f) * (1.f - m.mRoughness) * 0.89f; };
        const float paint = 0.16f * 0.7f;
        check(mirrored(was) > 1.2f * paint && mirrored(now) < 0.35f * paint, "aged iron: its own paint is what one sees",
            str(mirrored(was)) + " " + str(mirrored(now)) + " " + str(paint));
    }

    // PBR-lite maths (OT3-1199): GGX is normalised -- the projected lobe integrates to 1.
    for (float rough : { 0.2f, 0.5f, 0.85f })
    {
        const float a = rough * rough;
        double sum = 0.0;
        const int n = 4000;
        for (int i = 0; i < n; ++i)
        {
            const double theta = (i + 0.5) * (P::kPi / 2.0) / n;
            sum += P::ggxD(static_cast<float>(std::cos(theta)), a) * std::cos(theta) * std::sin(theta) * 2.0 * P::kPi
                * (P::kPi / 2.0) / n;
        }
        check(std::fabs(sum - 1.0) < 0.02, "GGX D is normalised at roughness " + str(rough), str(static_cast<float>(sum)));
    }
    // Energy: a white dielectric never reflects more than comes in (directional albedo <= 1).
    for (float rough : { 0.1f, 0.5f, 1.f })
    {
        const float a = rough * rough;
        for (float NdotV : { 1.f, 0.5f, 0.1f })
        {
            // Integrate the BRDF * cos over the hemisphere for a view at NdotV (2D slice in the plane,
            // the full sphere by phi sampling).
            const float vx = std::sqrt(1.f - NdotV * NdotV), vz = NdotV;
            double e = 0.0;
            const int nt = 200, np = 200;
            for (int i = 0; i < nt; ++i)
                for (int j = 0; j < np; ++j)
                {
                    const double th = (i + 0.5) * (P::kPi / 2.0) / nt, ph = (j + 0.5) * 2.0 * P::kPi / np;
                    const float lx = static_cast<float>(std::sin(th) * std::cos(ph)),
                                ly = static_cast<float>(std::sin(th) * std::sin(ph)), lz = static_cast<float>(std::cos(th));
                    float hx = lx + vx, hy = ly, hz = lz + vz;
                    const float hl = std::sqrt(hx * hx + hy * hy + hz * hz);
                    hx /= hl, hy /= hl, hz /= hl;
                    const float VdotH = vx * hx + vz * hz;
                    // specular() is pi * BRDF * NdotL; the light integral of BRDF * NdotL dw is the albedo.
                    e += P::specular(hz, lz, NdotV, VdotH, a, 1.f) / P::kPi * std::sin(th) * (P::kPi / 2.0 / nt)
                        * (2.0 * P::kPi / np);
                }
            check(e <= 1.02, "energy: f0 1, roughness " + str(rough) + ", NdotV " + str(NdotV) + " reflects at most 1",
                str(static_cast<float>(e)));
        }
    }
    check(near(P::schlick(0.04f, 1.f), 0.04f) && near(P::schlick(0.04f, 0.f), 1.f), "Schlick: f0 head-on, 1 at grazing");
    {
        // OT3-2885: a mossy rock (the default class, roughness 0.85) against a low sun, seen at a flat angle.
        const float rock = 0.85f * 0.85f, metal = 0.35f * 0.35f;
        const auto grazing = [](float alpha, float f0, bool dull) { return P::specular(0.99f, 0.15f, 0.15f, 0.1f, alpha, f0, dull); };
        check(near(P::grazing(0.04f, rock), 0.15f) && near(P::grazing(0.9f, metal), 0.9f), "dull edges: 1 - roughness, never under f0");
        check(grazing(rock, 0.04f, true) < 0.25f * grazing(rock, 0.04f, false), "dull edges: rough stone keeps its colour against a low sun",
            str(grazing(rock, 0.04f, true)) + " of " + str(grazing(rock, 0.04f, false)));
        check(P::specular(1.f, 1.f, 1.f, 1.f, rock, 0.04f, true) == P::specular(1.f, 1.f, 1.f, 1.f, rock, 0.04f), "dull edges: head-on nothing changes");
        check(grazing(0.15f * 0.15f, 0.04f, true) > 0.8f * grazing(0.15f * 0.15f, 0.04f, false), "dull edges: soaked ground still shines");
    }
    // OT3-2213: whole names only, any path and case; what shows a small copy of itself is not in it.
    check(t.grainCount() > 150 && t.hasGrain("Textures\\Tx_AI_Grass_01.dds") && t.hasGrain("textures/tx_stucco_old00.tga"),
        "grain: even ground and plaster", std::to_string(t.grainCount()));
    check(t.hasGrain("textures/tx_wood_wethered.dds") && !t.hasGrain("textures/tx_mh_floor_02.dds"),
        "grain: the posts of the docks, no floor with letters in it");
    check(!t.hasGrain("textures/tx_wall_brick_imp_01.dds") && !t.hasGrain("textures/tx_wall_stone_01.dds")
            && !t.hasGrain("textures/tx_ai_grass_01_new.dds") && !t.hasGrain(""),
        "grain: no bricks, no rough stone walls, no atlas (it has no name)");
    // The default material is today's look: its highlight under a head-on lamp is under 3% of the light.
    check(P::specular(1.f, 1.f, 1.f, 1.f, 0.85f * 0.85f, 0.04f) < 0.03f, "the default class (0.04, 0.85) adds almost nothing",
        str(P::specular(1.f, 1.f, 1.f, 1.f, 0.85f * 0.85f, 0.04f)));
    // A polished metal catches the lamp: far brighter at the peak than the default.
    check(P::specular(1.f, 1.f, 1.f, 1.f, 0.35f * 0.35f, 0.9f) > 5.f, "silver shows a highlight");
    // G1: the sphere light widens a needle near a lamp; specular AA widens a lobe under a fast-turning normal.
    check(P::sphereAlpha(0.01f, 40.f) > 0.1f && near(P::sphereAlpha(0.5f, 1e6f), 0.5f), "sphere lights widen near, not far");
    check(near(P::specAAAlpha(0.2f, 0.f), 0.2f) && P::specAAAlpha(0.01f, 10.f) > 0.4f
            && P::specAAAlpha(0.01f, 10.f) <= std::sqrt(0.0001f + P::kSpecAAMax) + 1e-4f,
        "specular AA widens by at most 0.18 in alpha^2");
    // OT3-1208: the env BRDF stays in 0..1 and is f0 head-on for a mirror.
    check(P::envBRDF(1.f, 0.f, 1.f) <= 1.01f && P::envBRDF(0.04f, 0.f, 1.f) < 0.06f && P::envBRDF(0.04f, 0.f, 0.05f) > 0.3f,
        "env BRDF: f0 head-on, Fresnel at grazing");
    check(near(P::hemisphere(1.f, 3.f, 2.f, 1.f), 3.f) && near(P::hemisphere(0.f, 3.f, 2.f, 1.f), 2.f)
            && near(P::hemisphere(-1.f, 3.f, 2.f, 1.f), 1.f),
        "hemisphere: sky above, horizon level, ground below");
    // OT3-1216: soaks in 30 s, dries in 3 minutes, follows a half rain.
    float w = 0.f;
    for (int i = 0; i < 300; ++i)
        w = P::wetnessStep(w, 1.f, 0.1f);
    check(near(w, 1.f), "30 s of rain soaks", str(w));
    float w2 = 0.f;
    for (int i = 0; i < 150; ++i)
        w2 = P::wetnessStep(w2, 1.f, 0.1f);
    check(near(w2, 0.5f, 0.01f), "15 s of rain is half wet", str(w2));
    for (int i = 0; i < 900; ++i)
        w = P::wetnessStep(w, 0.f, 0.1f);
    check(near(w, 0.5f, 0.01f), "90 s after the rain it is half dry", str(w));
    for (int i = 0; i < 900; ++i)
        w = P::wetnessStep(w, 0.f, 0.1f);
    check(near(w, 0.f), "3 minutes after the rain it is dry", str(w));
    check(near(P::wetnessStep(0.9f, 0.5f, 1.f), 0.9f - 1.f / 180.f), "a lighter rain dries slowly towards its level");
    // OT3-2850: the place changes. (wetness, rain before, rain now, outdoors before, outdoors now, dt)
    check(P::wetnessAt(0.f, 0.f, 1.f, false, true, 0.016f) == 1.f, "out of a door into the rain: wet at once");
    check(P::wetnessAt(0.f, 0.f, 1.f, true, true, 0.016f) == 1.f, "a journey into the rain: wet at once");
    check(P::wetnessAt(1.f, 1.f, 0.f, true, true, 0.016f) == 0.f, "a journey out of the rain: dry at once");
    check(P::wetnessAt(1.f, 1.f, 0.f, true, false, 0.016f) > 0.99f, "in through a door: the street stays wet behind it");
    w = 1.f;
    for (int i = 0; i < 90; ++i)
        w = P::wetnessAt(w, 0.f, 0.f, false, false, 1.f);
    check(near(P::wetnessAt(w, 0.f, 0.f, false, true, 0.f), 0.5f, 0.01f), "90 s indoors after the rain: the street is half dry");
    // A shower as the weather brings it: 60 s up, 60 s down, 30 frames a second: the plain ramp to the last digit.
    float a = 0.f, b = 0.f, last = 0.f;
    bool same = true;
    for (int i = 0; i <= 3600; ++i)
    {
        const float r = i < 1800 ? i / 1800.f : (3600 - i) / 1800.f;
        a = P::wetnessStep(a, r, 1.f / 30.f);
        b = P::wetnessAt(b, last, r, true, true, 1.f / 30.f);
        last = r;
        same = same && a == b;
    }
    check(same && a > 0.5f, "a shower that begins and ends is the plain ramp", str(a));
    check(P::surfaceWet(1.f, false, 1.f, 1.f) == 0.f, "covered (no sky): dry");
    check(P::surfaceWet(1.f, true, 1.f, 0.f) == 0.f && near(P::surfaceWet(1.f, true, 1.f, 1.f), 1.f)
            && P::surfaceWet(1.f, true, 0.f, 1.f) == 0.f,
        "walls and dry classes stay dry, floors soak");

    std::printf("%d failure(s)\n", failures);
    return failures == 0 ? 0 : 1;
}
