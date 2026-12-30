// OT3-1306 / OT3-1335 / OT3-1315 / OT3-1147 / OT3-1356: the realistic water's numbers (water classes,
// the underwater light, the per-tier switches). Header-only and dependency-free, so a host test
// compiles it (server/test/waterlook.test.ts).
#ifndef OPENMW_MWRENDER_WATERLOOK_H
#define OPENMW_MWRENDER_WATERLOOK_H

#include <algorithm>
#include <cctype>
#include <cmath>
#include <string>
#include <string_view>

namespace MWRender::WaterLook
{
    /// Units per metre (Morrowind: 1 m = about 70 units). The class table is per metre, the shader per unit.
    constexpr float sUnitsPerMetre = 70.f;

    /// One kind of water (A2's table): Beer-Lambert absorption per metre, the deep (in-scattered) colour
    /// in linear 0..1, and how strongly the sun's caustics show through it (0..1).
    struct WaterClass
    {
        float k[3];
        float deep[3];
        float caustics;
    };

    enum ClassId
    {
        Clear = 0, // Azura's Coast, Ascadian Isles, Molag Mar, Grazelands, the Bitter Coast's open sea, the default
        Swamp, // the Bitter Coast's enclosed channels only (blended in by the enclosure)
        Northern, // Sheogorad, the West Gash coast
        Cold, // Solstheim
        Interior, // caves and indoor pools
        ClassCount
    };

    inline const WaterClass& waterClass(int id)
    {
        static const WaterClass table[ClassCount] = {
            { { 0.30f, 0.06f, 0.03f }, { 0.02f, 0.10f, 0.13f }, 1.0f },
            { { 0.45f, 0.30f, 0.42f }, { 0.07f, 0.08f, 0.04f }, 0.3f },
            { { 0.38f, 0.11f, 0.07f }, { 0.02f, 0.06f, 0.09f }, 0.8f },
            { { 0.40f, 0.12f, 0.08f }, { 0.02f, 0.05f, 0.08f }, 0.6f },
            { { 0.50f, 0.35f, 0.40f }, { 0.03f, 0.04f, 0.03f }, 0.0f },
        };
        return table[std::clamp(id, 0, ClassCount - 1)];
    }

    inline std::string lower(std::string_view s)
    {
        std::string out(s);
        for (char& c : out)
            c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
        return out;
    }

    /// The class of a region's water (by its record id, any case). The Bitter Coast is the clear coast:
    /// its harbours (Seyda Neen) are open sea; only its enclosed water turns to swamp (swampiness).
    inline int classForRegion(std::string_view regionId)
    {
        const std::string r = lower(regionId);
        auto has = [&](const char* s) { return r.find(s) != std::string::npos; };
        if (has("sheogorad") || has("west gash"))
            return Northern;
        if (has("hirstaang") || has("felsaad") || has("moesring") || has("isinfier") || has("brodir")
            || has("thirsk") || has("solstheim"))
            return Cold;
        return Clear;
    }

    /// How much of a region's enclosed water is swamp (0..1).
    inline float swampiness(std::string_view regionId)
    {
        return lower(regionId).find("bitter coast") != std::string::npos ? 1.f : 0.f;
    }

    inline float smoothstep(float e0, float e1, float x)
    {
        const float t = std::clamp((x - e0) / (e1 - e0), 0.f, 1.f);
        return t * t * (3.f - 2.f * t);
    }

    /// The swamp's share at the camera: swampiness x smoothstep(0.25, 0.5, enclosure), where the
    /// enclosure is the share of land around (A2: 1.5 cells).
    inline float swampBlend(float swampinessOfRegion, float enclosure)
    {
        return swampinessOfRegion * smoothstep(0.25f, 0.5f, enclosure);
    }

    /// The enclosure sampling pattern: rings at these radii (units), kEnclosureDirs directions each.
    constexpr int kEnclosureRings = 3;
    constexpr int kEnclosureDirs = 8;
    constexpr float kEnclosureRadius[kEnclosureRings] = { 4096.f, 8192.f, 12288.f };

    /// The share of samples that are land.
    inline float enclosureOf(const bool* land, int n)
    {
        if (n <= 0)
            return 0.f;
        int c = 0;
        for (int i = 0; i < n; ++i)
            c += land[i] ? 1 : 0;
        return float(c) / float(n);
    }

    /// How many of the pattern's directions are water on every ring: the way out to the open sea. A harbour
    /// has two or more, whatever land lies behind it (Seyda Neen: 54% land, yet 2 to 3 of 8 open); the
    /// swamp's channels have none or one (Hla Oad: none).
    inline int openDirections(const bool* land, int rings, int dirs)
    {
        int open = 0;
        for (int d = 0; d < dirs; ++d)
        {
            bool water = true;
            for (int r = 0; r < rings; ++r)
                water = water && !land[r * dirs + d];
            open += water ? 1 : 0;
        }
        return open;
    }

    /// The swamp's share where the camera is. OT3-2984: a harbour with the open sea in view keeps it too. Without it
    /// (OT3-2416) the creek of Seyda Neen, the first water a new player meets, was as turquoise as a tropical bay.
    inline float swampAt(float swampinessOfRegion, const bool* land, int rings, int dirs)
    {
        return swampBlend(swampinessOfRegion, enclosureOf(land, rings * dirs));
    }

    /// OT3-2417: the scene's fog as the mirror draws it: complete at the distance the mirror ends at.
    inline void mirrorFog(float& start, float& end, float distance)
    {
        end = std::min(end, distance);
        start = std::min(start, 0.6f * distance);
    }

    /// OT3-1529: how far in front of the eye a picture for the water draws the world: `limit` units (0 = as far as the
    /// scene goes), and further from a height: `perHeight` units for each unit the eye is above the surface. The higher
    /// one stands, the steeper one looks into the far water and the more of its floor shows. From below the surface
    /// everything is drawn. perHeight 0: the limit alone (the mirror).
    constexpr float kRefractionPerHeight = 16.f;
    inline float waterPictureDistance(float limit, float perHeight, float heightAboveWater)
    {
        if (limit <= 0.f)
            return 0.f;
        if (perHeight <= 0.f)
            return limit;
        return heightAboveWater > 0.f ? std::max(limit, perHeight * heightAboveWater) : 0.f;
    }

    /// The water at the camera: its class mixed toward the swamp by `swamp` (0..1).
    struct Mixed
    {
        float k[3]; // per metre
        float deep[3];
        float caustics;
    };

    inline Mixed mixClasses(const WaterClass& a, const WaterClass& b, float t)
    {
        Mixed m{};
        for (int i = 0; i < 3; ++i)
        {
            m.k[i] = a.k[i] + (b.k[i] - a.k[i]) * t;
            m.deep[i] = a.deep[i] + (b.deep[i] - a.deep[i]) * t;
        }
        m.caustics = a.caustics + (b.caustics - a.caustics) * t;
        return m;
    }

    inline Mixed waterAt(int classId, float swamp)
    {
        return mixClasses(waterClass(classId), waterClass(Swamp), std::clamp(swamp, 0.f, 1.f));
    }

    /// OT3-3643: how far the light over the water (sun plus ambient) is from white towards red: 0 while green and blue are
    /// nearly as strong as red (every weather by day but the two below, and every night), 1 in an ash or blight storm from
    /// sunrise to sunset and in a clear or cloudy sunset; a clear sunrise has 0.36 of it, a cloudy one 0.18, one in snow 0.14.
    inline float redLight(float r, float g, float b)
    {
        if (!(r > 0.f))
            return 0.f;
        return 1.f - smoothstep(0.6f, 0.9f, std::max(g, b) / r);
    }

    /// OT3-3643: the water in such a light. Its colour is that of white light: it swallows red within two metres, and red is
    /// nearly all a storm has, so what was left of the shallows was a teal strip in a red picture. By `red` (0..1) it takes all
    /// three colours alike, as much as it takes of their brightness, and its own colour turns grey, as bright as before.
    inline void inRedLight(Mixed& water, float red)
    {
        const auto toGrey = [red](float (&c)[3]) {
            const float grey = 0.2126f * c[0] + 0.7152f * c[1] + 0.0722f * c[2];
            for (float& x : c)
                x += (grey - x) * red;
        };
        toGrey(water.k);
        toGrey(water.deep);
    }

    /// Exponential approach of `cur` to `target` with time constant `tau` seconds (borders blend
    /// over about 3 s instead of recolouring the screen at once).
    inline float approach(float cur, float target, float dt, float tau = 3.f)
    {
        if (!(dt > 0.f))
            return cur;
        return cur + (target - cur) * (1.f - std::exp(-dt / tau));
    }

    /// U2: how much of the original's light under water there is: the hour's daylight (0 by night, 1 from the end of
    /// sunrise to the start of sunset) times the sun's height (0 at the horizon, 1 from 30 degrees up), never under
    /// the night floor, so the midnight sea is about as bright as the night fog above it. Interiors: 1 (no sun).
    /// Finding 2076: the weather has no part in it (the original's colour under water holds the weather's fog
    /// already), and by night the height is Masser's, so the height alone would not do.
    constexpr float kNightFloor = 0.3f;
    inline float underwaterLightScale(float daylight, float sunHeight, bool interior)
    {
        if (interior)
            return 1.f;
        const float lit = std::clamp(daylight, 0.f, 1.f) * smoothstep(-0.05f, 0.5f, sunHeight);
        return std::max(lit, kNightFloor);
    }

    /// OT3-2066: the sea's state from the weather's wind: 0 up to Cloudy's 0.2, 1 from Ashstorm's 0.8.
    /// Enclosed water (the swamp's share) stays nearly calm, water under a roof is calm.
    constexpr float kSeaCalmSpeed = 0.2f; // water.frag WIND_SPEED
    constexpr float kSeaStormSpeed = 0.6f;
    inline float seaStateFor(float wind, float enclosed, bool interior)
    {
        if (interior)
            return 0.f;
        return std::clamp((wind - 0.2f) / 0.6f, 0.f, 1.f) * (1.f - 0.85f * std::clamp(enclosed, 0.f, 1.f));
    }

    /// OT3-2528: the share of the shore foam that shows (0..1). It is surf: none up to Cloudy's wind, all of it from a
    /// thunderstorm's 0.5 on; on water with no way out to the sea a fifth, by the pattern above. None under a roof.
    inline float surfFor(float wind, int openDirs, bool interior)
    {
        const float open = openDirs >= 2 ? 1.f : openDirs == 1 ? 0.6f : 0.2f;
        return smoothstep(0.f, 0.5f, seaStateFor(wind, 0.f, interior)) * open;
    }

    /// The eased state and the wave travel the wind added. The shader's waves move by calm speed x clock
    /// + mExtra, so their speed is always between calm and storm, whatever the clock says.
    struct Sea
    {
        float mState = 0.f;
        double mExtra = 0.0;

        void step(float target, float dt, bool snap)
        {
            mState = snap ? target : approach(mState, target, dt, 4.f);
            if (mState < 0.001f && target <= 0.f)
                mState = 0.f; // calm is exactly the old picture, and the uniform stops changing
            mExtra += static_cast<double>(dt * mState * (kSeaStormSpeed - kSeaCalmSpeed));
        }
    };

    /// U2: the region tint, per channel the water's deep colour over the clear coast's, held in
    /// [0.35, 2] so no channel vanishes or blows out, and red no stronger than green. For a diver only: the
    /// water seen from above is drawn from the deep colour itself.
    inline float regionTint(const Mixed& w, int channel)
    {
        const auto of = [&](int c) { return std::clamp(w.deep[c] / waterClass(Clear).deep[c], 0.35f, 2.f); };
        // Finding 2076: the clear coast's deep has next to no red (0.02), the original's fog a good deal, so a ratio
        // of the two turned the creek of Seyda Neen rust-brown and the northern seas mauve for a diver.
        return channel == 0 ? std::min(of(0), of(1)) : of(channel);
    }

    /// The per-tier defaults of the page's TIER table (play/index.html): [Water] web caustics,
    /// web water colour (0 off, 1 the underwater fog colour only: CPU, zero shader cost, 2 also the
    /// absorption, region colour and the surface from below in the water shader) and web shore foam.
    struct TierDefaults
    {
        bool caustics;
        int colour;
        bool foam;
    };
    inline TierDefaults tierDefaults(std::string_view tier)
    {
        if (tier == "low")
            return { false, 1, false };
        return { true, 2, true }; // mid and high
    }

    /// The water shader's compile switch: any of the shader-side features on.
    inline bool shaderRealism(bool caustics, int colour, bool foam)
    {
        return caustics || colour >= 2 || foam;
    }
}

#endif
