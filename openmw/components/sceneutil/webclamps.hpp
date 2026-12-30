// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_COMPONENTS_SCENEUTIL_WEBCLAMPS_H
#define OPENMW_COMPONENTS_SCENEUTIL_WEBCLAMPS_H

// OT3-1065 rank 6: the original game's clamps and distances, back on the web build. Pure
// functions (no OSG, no settings) so the host test (server/test/webclamps.test.ts) compiles and
// runs them as they are. Each caller reads its own on/off setting; off keeps upstream's value.

#include <algorithm>
#include <cmath>
#include <iterator>
#include <string_view>

namespace SceneUtil::WebClamps
{
    struct Range
    {
        float mStart;
        float mEnd;
    };

    // OT3-1194 F2: the factor configureAmbient raised a dark interior's ambient by (minimum interior
    // brightness / luminance), applied to the cell's fog colour too, at most 3x, so the far wall fades
    // to a colour as bright as the room around it. A black ambient (set to the floor outright) and a
    // room already above the floor keep the fog as authored (1).
    inline float interiorFogBoost(float luminance, float minimumLuminance)
    {
        if (!(luminance > 0.f) || luminance >= minimumLuminance)
            return 1.f;
        return std::min(minimumLuminance / luminance, 3.f);
    }

    // OT3-3771 (?roomcolour=1): the lift of a dark room to the minimum interior brightness. Multiplied by it, a light keeps its
    // colour and not its faintness: a blue nobody saw at 19 of 255 is one at 175. Here the colour is multiplied by the root of
    // the factor and the rest is added in grey: the same brightness, and what was made grey stays exactly as it is.
    struct AmbientLift
    {
        float mColour = 1.f; ///< the ambient light times this...
        float mGrey = 0.f; ///< ...and this on every channel
    };
    /// \param luminance of the room's ambient light, below \p minimum
    inline AmbientLift ambientLift(float luminance, float minimum, bool colourStaysFaint)
    {
        if (luminance <= 0.f)
            return { 0.f, minimum };
        const float factor = minimum / luminance;
        if (!colourStaysFaint)
            return { factor, 0.f };
        const float colour = std::sqrt(factor);
        return { colour, minimum - luminance * colour };
    }

    // OT3-2791: what the lift to the minimum interior brightness leaves of a dark room's shape. The lift raises only the
    // ambient light, so a cave recorded at ambient 0.06 and directional 0.10 had a third of its light without a direction
    // and now has two thirds: evenly grey. This hands part of the lifted ambient to the directional light. A wall takes a
    // quarter of the directional light on average over all directions, so that mean stays where the lift put it.
    // In: the recorded ambient's luminance, the directional light's luminance and its strongest channel, the minimum.
    // Out: a factor for each, the ambient's for the lifted one. 1, 1 for a room that was not lifted or has no such light.
    struct RoomLight
    {
        float mAmbient;
        float mDirectional;
    };
    constexpr float sRoomKeep = 0.7f; // the ambient never falls below this share: what faces away stays readable
    constexpr float sRoomBeam = 0.5f; // the directional light is not raised above this, nor any channel above 1
    inline RoomLight roomShape(float ambient, float directional, float strongest, float minimum)
    {
        if (!(directional > 0.f) || !(minimum > 0.f) || ambient >= minimum)
            return RoomLight{ 1.f, 1.f };
        const float mean = directional / 4.f;
        // The ambient's share of the light, recorded over lifted: the lifted ambient times this has the recorded share.
        const float recorded = std::max(ambient, 0.f) / (std::max(ambient, 0.f) + mean);
        const float keep = std::max(recorded * (minimum + mean) / minimum, sRoomKeep);
        const float most = std::max(directional, std::min(sRoomBeam, directional / std::max(strongest, directional)));
        const float beam = std::min(directional + 4.f * minimum * (1.f - keep), most);
        return RoomLight{ 1.f - (beam - directional) / (4.f * minimum), beam / directional };
    }

    // OT3-1326 U1: Morrowind's underwater visibility, the formula upstream keeps for "use distant
    // fog = false": the view distance capped at 7168, starting at (1 - underwaterFog) of it.
    // underwaterFog is the weather's hourly value outdoors, Water_UnderwaterIndoorFog indoors.
    inline Range classicUnderwaterFog(float viewDistance, float underwaterFog)
    {
        const float end = std::min(viewDistance, 7168.f);
        return Range{ end * (1.f - underwaterFog), end };
    }

    // OT3-1171 SG1+SG2+MD4: a light with no model (a glow fill light: sea glow, mushrooms, the
    // Ghostfence) gets constant attenuation 1, so it is never brighter than its own colour, and the
    // record's reach: the light manager multiplies every radius by "light radius multiplier", so
    // divide it back out here.
    inline float modellessReach(float radius, float radiusMultiplier)
    {
        return radius / std::max(radiusMultiplier, 1.f);
    }
    constexpr float sModellessConstantAttenuation = 1.f;

    // OT3-1263 (?calmflash=1): lightning for eyes that cannot bear flashes. The game adds a strike, 0.25 to 1, to the fog, the
    // ambient light and the sun, and it is gone within a quarter of a second. At night that is the whole picture from
    // nearly black to white, and strikes that follow each other add up. Here the brightest strike is as bright as the
    // game's faintest, and the picture rises at most once a second; who strikes when, and the thunder, stay as they are.
    struct CalmFlash
    {
        static constexpr float sPeak = 0.25f;
        static constexpr float sLasts = 0.25f; ///< seconds the brightest one takes to fade, as in the game
        static constexpr float sApart = 1.f; ///< seconds from one rise to the next

        float mShown = 0.f;
        float mGame = 0.f; ///< the game's own flash when last asked
        float mSince = sApart;

        /// \param game the game's own flash now \param dt seconds since the last call, 0 while paused
        float next(float game, float dt)
        {
            mSince += dt;
            mShown = std::max(0.f, mShown - dt * sPeak / sLasts);
            if (game > mGame && mSince >= sApart)
            {
                mShown = std::max(mShown, sPeak * std::min(game, 1.f));
                mSince = 0.f;
            }
            mGame = game;
            return mShown;
        }
    };

    // OT3-1249: how much of the room's own light one of the game's lights that darken (all white) takes at its middle. 15
    // percent stay, so no corner is black.
    inline float darkLightStrength(float red, float green, float blue)
    {
        return 0.85f * std::clamp(std::max({ red, green, blue }), 0.f, 1.f);
    }

    // OT3-2792: the game's lights for molten rock indoors, which are model-less too. With the constant 1 above, a third of
    // the way out they give half of what the original does (its light was 1 there, the sum's stop). This constant gives
    // 0.77 there and 0.9 of the original's at the radius. They keep a lamp's reach.
    constexpr float sLavaConstantAttenuation = 0.3f;

    // OT3-1269 MD3+LE1: the exterior point-light day cap, the scalar twin of dayCapPoint in
    // files/shaders/lib/light/clamp.glsl. Headroom is what the sun and ambient leave below 1; the
    // point lights' sum rolls off into it (soft knee) instead of adding on top of full daylight.
    inline float dayCapPoint(float point, float sunBase)
    {
        const float head = std::max(0.f, 1.f - sunBase);
        const float h = std::max(head, 1e-3f);
        return head * (1.f - std::exp(-std::max(point, 0.f) / h));
    }

    // OT3-2456: the webDayCap uniform outdoors: 0 neither, 1 the lamps' roll-off, 2 that and the whole light sum
    // stopped at 1 as in the original. A float scene has a display curve for what goes above 1.
    inline float dayCapLevel(bool lamps, bool sum, bool floatScene)
    {
        return sum && !floatScene ? 2.f : lamps ? 1.f : 0.f;
    }

    // OT3-2871: the webDayCap uniform on people and creatures. Indoors the scene's is 0 (a wall beside a sconce may be lit
    // above 1), but a torch is held 17 to 30 units from its holder's face, where its light is about 2 to 3 times full light: the
    // face, the hand and the torch burnt out. The original stops the sum at 1. Theirs is at least 1 (dayCapPoint) everywhere.
    inline float actorCapLevel(float scene)
    {
        return scene > 1.5f ? scene : 1.f; // snowCapLevel's 1.25 is for snow, not for people in white
    }

    // OT3-1317: Solstheim and the sea round it: every land cell of Bloodmoon lies at x -28..-16, y 14..28, and of Vvardenfell only
    // open sea. The place decides, so that nothing pale on Vvardenfell changes.
    inline bool onSolstheim(float x, float y)
    {
        return x < -15.f * 8192.f && y > 14.f * 8192.f;
    }

    // OT3-1317: the webDayCap uniform outdoors with [Shaders] web snow soft: 1.25 = the lamps' roll-off and clamp.glsl's snowLight.
    // Only where the light sum may pass 1, under a float scene's display curve; elsewhere it stops at 1 and snow keeps its paint.
    inline float snowCapLevel(float level, bool soft, bool floatScene, float x, float y)
    {
        return soft && floatScene && level == 1.f && onSolstheim(x, y) ? 1.25f : level;
    }

    // OT3-1317: the scalar twin of snowLight in files/shaders/lib/light/clamp.glsl: the light left of `most` (the strongest channel)
    // on paint whose darkest channel is `darkest`.
    constexpr float sSnowRoom = 0.25f;
    inline float snowLight(float darkest, float most)
    {
        if (most <= 1.f)
            return most;
        const float t = std::clamp((darkest - 0.4f) / 0.35f, 0.f, 1.f), pale = t * t * (3.f - 2.f * t);
        const float held = 1.f + sSnowRoom * (1.f - std::exp((1.f - most) / sSnowRoom));
        return most + (held - most) * pale;
    }

    // OT3-1213, OT3-1262: webDayCap on what glows brighter than white ([Shaders] web flame glow; glowPaint in objects.frag): a spell
    // effect (all it adds to the picture, sprites and flat meshes), or a flame, 3 plus its gain. From 4 on dayCapPoint leaves the
    // light alone. A candle's nine sprites lie on one another and reach four times white by themselves, so it gets the stronger hue
    // alone. A torch and a campfire reach 1.6: with more than 1.4 their hottest spot would be paler than it was.
    constexpr float sSpellGlow = 3.f;
    inline float flameGlow(bool added, float size)
    {
        return added && size <= 5.f ? 4.f : 4.3f;
    }

    // OT3-1240: how far a flame is from its mean while its lamp moves between 0.25 and 1 (LightController): a tenth from the darkest to
    // the brightest. Around the mean, so that no flame is darker for it on the whole.
    inline float flameBreath(float lamp)
    {
        return std::clamp((lamp - 0.625f) * (0.1f / 0.75f), -0.05f, 0.05f);
    }

    // OT3-1213: is this the picture of a flame or its sparks? By the name, for most candles do not say in their file that they shine.
    // Any path, any case. Smoke, steam and ash (tx_fireash00) are not.
    inline bool isFlame(std::string_view path)
    {
        path.remove_prefix(std::min(path.find_last_of("/\\") + 1, path.size()));
        constexpr std::string_view names[] = { "tx_firealpha", "tx_firespark", "tx_lavaspark", "tx_bm_karstaag_fire", "vfx_firealpha" };
        const auto lower = [](char c) { return c >= 'A' && c <= 'Z' ? static_cast<char>(c + 32) : c; };
        return std::any_of(std::begin(names), std::end(names), [&](std::string_view name) {
            return path.size() >= name.size()
                && std::equal(name.begin(), name.end(), path.begin(), [&](char a, char b) { return a == lower(b); });
        });
    }

    // OT3-1312 GL1: particle systems that are light sources in the fiction (fire, frost and storm
    // atronachs, ancestor ghosts, bonelords, Sleepers, specters, Dagoth Ur, the Heart, the portals,
    // Karstaag's fire, the Ghostfence sparkle, summon glows). Every particle system in these NIFs is
    // drawn as an emitter at level g (ambient and diffuse 0, emission g) whatever the room's light.
    // 0 = not on the list. Takes a VFS-normalised path ("meshes/r/atronach_fire.nif").
    inline float selfLitParticleLevel(std::string_view path)
    {
        struct Entry
        {
            std::string_view mName;
            float mLevel;
        };
        static constexpr Entry sList[] = {
            { "r/atronach_fire.nif", 1.f },
            { "r/atronach_frost.nif", 1.f },
            { "r/atronach_storm.nif", 1.f },
            { "r/ancestorghost.nif", 0.7f },
            { "r/bonelord.nif", 0.7f },
            { "r/bonewalker.nif", 0.7f },
            { "r/ascendedsleeper.nif", 0.7f },
            { "r/dwarvenspecter.nif", 0.7f },
            { "r/dagothr.nif", 0.8f },
            { "r/heart_akulakhan.nif", 1.f },
            { "i/active_dag_port10.nif", 1.f },
            { "i/in_strong_portal_chamber.nif", 1.f },
            { "i/bm_ka_bluefire.nif", 1.f },
            { "x/ex_gg_particles_01.nif", 1.f },
            { "amalexia_summon.nif", 1.f },
            { "spriggan_summon.nif", 1.f },
            { "xspriggan_summon.nif", 1.f },
            { "smoke_green.nif", 1.f },
            { "f/active_blight_small.nif", 1.f },
            { "f/active_blight_medium.nif", 1.f },
        };
        constexpr std::string_view prefix = "meshes/";
        if (path.substr(0, prefix.size()) != prefix)
            return 0.f;
        path.remove_prefix(prefix.size());
        for (const Entry& e : sList)
            if (path == e.mName)
                return e.mLevel;
        return 0.f;
    }

    // OT3-1296: chimney smoke and the steam of the fumaroles. Their puffs are born black and an emission of 0.65 to
    // 0.95 is added to hide that, so they shine at midnight and keep no sunset. Outdoors that much goes into the
    // colour the light falls on instead (NifOsg::lightPlume). Steam over lava keeps its emission, lava does light it;
    // so does the red cloud over Red Mountain. A path as the VFS has it, like above.
    inline bool isPlume(std::string_view path)
    {
        return path == "meshes/chimney_smoke02.nif" || path == "meshes/chimney_smoke_small.nif"
            || path == "meshes/chimney_smoke_green.nif" || path == "meshes/x/ex_volcano_steam.nif";
    }

    // One channel of a plume's colour key with the emission it had. Not whiter than 0.8: sun and sky together are well
    // over 1, so by day the smoke is white all the same, and at night it does not stand out like chalk.
    inline float plumeColour(float key, float emission)
    {
        return std::min(0.8f, key + emission);
    }

    // OT3-1320: which particle systems are lit as if they lay open to the sky (a normal that points up in the world) instead of along
    // (1, 1, 1) of their model, which is lit by how the object was turned: blood, dust, smoke, the exhaust of centurions, the puffs of
    // storms and snow. Not what shines: what is added to the picture, but for the steam over the pools of caves. Not spells, which
    // have a white light of their own, and not the smoke of a lamp, whose light is beside or below it. A path as above.
    inline bool isEvenlyLit(std::string_view path, bool additive)
    {
        for (std::string_view own : { "meshes/e/", "meshes/w/", "meshes/l/" })
            if (path.substr(0, own.size()) == own)
                return false;
        if (!additive)
            return true;
        for (std::string_view pool : { "mold", "mud", "lava", "bone", "py" })
            if (path.substr(0, 14) == "meshes/f/furn_" && path.substr(14, pool.size()) == pool
                && path.substr(14 + pool.size()) == "cave_pool00.nif")
                return true;
        return false;
    }

    // OT3-1284: the glow of the ash puffs (an emission of 0.22, 0.14, 0 in ashcloud.nif) is the daylight inside a cloud of
    // dust: of one channel, how much of the day's light (sun and sky) there is at this hour. Never more than by day.
    inline float shareOfDay(float now, float day)
    {
        return day > 0.f ? std::clamp(now / day, 0.f, 1.f) : 1.f;
    }

    // Finding 1679: how many lights fit in the uniforms of a shader. A light is a mat4, four vectors. The Options menu
    // goes to 64 of them, 256 vectors, and WebGL2 promises 224 for a fragment shader and 256 for a vertex shader: past
    // that nothing that is lit links, and the world is gone. What the largest shaders hold besides the lights was
    // counted at 57 (objects.frag) and 51 (objects.vert), docs/webgpu-engine/limits.md. Whole steps of the menu.
    constexpr int sUniformVectorsBesideLights = 60;
    inline int lightsThatFit(int vertexVectors, int fragmentVectors)
    {
        const int vectors = std::min(vertexVectors, fragmentVectors);
        if (vectors <= 0) // not known
            return 64;
        return std::clamp((vectors - sUniformVectorsBesideLights) / 4 / 8 * 8, 8, 64);
    }
}

#endif
