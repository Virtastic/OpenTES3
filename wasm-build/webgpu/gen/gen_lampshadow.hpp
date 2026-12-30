// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, part shadow: shadows of the lamps in rooms that hold still (docs/webgpu-engine/LIGHT.md, "Lamp shadows").
// Off by default. Everything that needs no graphics card is here:
//
//   LampPicker      which lamps have a shadow, and how much of it shows
//   LampCasters     what stands round a lamp, and when its map has to be drawn again
//   lampWorldToClip from the world into a lamp's map (drawn by gen_depth_gpu.hpp)
//   lampShadowWgsl  a shader copy that takes the shadow from that lamp's light, and from nothing else
//
// A map looks straight down from the lamp's own place, 150 degrees wide. Nothing about the player or the camera is in it, so walking
// and turning move no shadow, and it is drawn only when something in the lamp's reach came, went or moved.
//
// Pure: no OSG, no webgpu.h, C++17. Host test: test/gen_lampshadow_test.cpp.
#pragma once

#include "gen_frame.hpp"
#include "gen_types.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace omw::gen
{
    constexpr std::uint32_t kMaxShadowLamps = 4; // high; mid has 2, low none
    constexpr std::uint32_t kLampMapSize = 1024;
    constexpr double kLampHalfWidth = 3.7320508075688772; // the tangent of 75 degrees
    constexpr double kLampNear = 4;

    // What the shaders read, each frame.
    struct GpuLampShadows
    {
        float toWorld[3][4]; // a direction in view space . row = its x, y, z in the world
        float lamp[kMaxShadowLamps][4]; // by GpuLight::shadowSlot: how much of it shows; depth in the map = [1] + [2] / units below the lamp; 0
    };
    static_assert(sizeof(GpuLampShadows) == 112 && offsetof(GpuLampShadows, lamp) == 48);

    struct LampDepth
    {
        double a, b;
    };
    inline LampDepth lampDepth(double reach)
    {
        const double far = std::max(reach, kLampNear * 2);
        return { far / (far - kLampNear), -far * kLampNear / (far - kLampNear) };
    }

    // World to the lamp's map, as DepthViews::add() takes it (gen_depth.hpp): rows on the left, depth from 0 to 1. Right in the map is
    // the world's x, up in it the world's y.
    inline void lampWorldToClip(const double (&lamp)[3], double reach, double (&out)[16])
    {
        const LampDepth d = lampDepth(reach);
        std::fill(std::begin(out), std::end(out), 0.0);
        out[0] = out[5] = 1 / kLampHalfWidth;
        out[12] = -lamp[0] / kLampHalfWidth;
        out[13] = -lamp[1] / kLampHalfWidth;
        out[10] = -d.a;
        out[14] = d.a * lamp[2] + d.b;
        out[11] = -1;
        out[15] = lamp[2];
    }

    // ---- which lamps ------------------------------------------------------------------------------------------------------------------
    struct ShadowLamp
    {
        std::int32_t id = -1; // LightSource::getId(); -1: the place is free
        double position[3] = {};
        double reach = 0;
        float weight = 0; // how much of the shadow shows
        bool leaving = false;
        bool drawn = false; // its map holds its shadow
        bool stale = false; // and something has changed since
        bool free() const { return id == -1; }
    };

    class LampPicker
    {
    public:
        static constexpr double kFade = 0.6; // seconds from nothing to all
        static constexpr double kPatience = 1.0; // a better lamp has to be better for so long
        static constexpr double kBetter = 1.25; // and by this much
        static constexpr double kStill = 0.5; // a lamp that moved so lately has no shadow: the torch in a hand never has one
        static constexpr double kFar = 1024; // beyond the end of its light

        explicit LampPicker(std::uint32_t count)
            : mLamps(std::min(count, kMaxShadowLamps))
        {
        }

        // Each frame. `eye`: where the player looks from; not where to. `wanted` false: let them fade (outdoors).
        void update(const std::vector<LightNow>& now, const double (&eye)[3], double seconds, bool wanted)
        {
            const double dt = std::min(std::max(seconds, 0.0), 0.1); // a loading screen is no time
            mNext.clear();
            mOffers.clear();
            for (const LightNow& l : now)
            {
                Known k;
                if (const auto it = mKnown.find(l.id); it != mKnown.end())
                    k = it->second;
                const float bright = 0.2126f * l.diffuse[0] + 0.7152f * l.diffuse[1] + 0.0722f * l.diffuse[2];
                const bool same = k.reach > 0 && std::equal(l.position, l.position + 3, k.position) && k.reach == l.radius;
                k.still = same ? k.still + dt : 0;
                k.brightest = std::max(k.brightest, bright); // so that flicker chooses nobody
                std::copy(l.position, l.position + 3, k.position);
                k.reach = l.radius;
                mNext[l.id] = k;
                if (!wanted || k.still < kStill || !(k.brightest > 0) || !(l.radius > kLampNear * 4) || (l.flags & (Light_Negative | Light_NoModel)))
                    continue;
                const double dx = l.position[0] - eye[0], dy = l.position[1] - eye[1], dz = l.position[2] - eye[2];
                const double d = std::sqrt(dx * dx + dy * dy + dz * dz);
                if (d < l.radius + kFar)
                    mOffers.push_back({ k.brightest * l.radius / std::max(d, 100.0), l.id });
            }
            mKnown.swap(mNext);
            std::sort(mOffers.begin(), mOffers.end(),
                [](const Offer& a, const Offer& b) { return a.worth != b.worth ? a.worth > b.worth : a.id < b.id; });

            for (ShadowLamp& s : mLamps)
            {
                if (s.free())
                    continue;
                const auto it = mKnown.find(s.id);
                // Gone, and its light with it; or it is being carried: a map of where it was would be wrong at once.
                if (it == mKnown.end() || it->second.still == 0)
                {
                    s = ShadowLamp();
                    continue;
                }
                if (!wanted || worth(s.id) <= 0)
                    s.leaving = true;
                const float step = static_cast<float>(dt / kFade);
                s.weight = s.leaving ? std::max(0.f, s.weight - step) : s.drawn ? std::min(1.f, s.weight + step) : 0.f;
                if (s.leaving && s.weight == 0)
                    s = ShadowLamp();
            }
            // Free places first, then the one that would give way.
            std::size_t next = 0;
            const auto nextOffer = [&]() -> const Offer* {
                while (next < mOffers.size() && find(mOffers[next].id) != -1)
                    ++next;
                return next < mOffers.size() ? &mOffers[next] : nullptr;
            };
            for (ShadowLamp& s : mLamps)
                if (const Offer* o = s.free() ? nextOffer() : nullptr)
                {
                    const Known& k = mKnown.at(o->id);
                    s.id = o->id;
                    std::copy(k.position, k.position + 3, s.position);
                    s.reach = k.reach;
                    s.stale = true;
                }
            ShadowLamp* worst = nullptr;
            for (ShadowLamp& s : mLamps)
                if (!s.free() && (s.leaving || !worst || (!worst->leaving && worth(s.id) < worth(worst->id))))
                    worst = &s;
            const Offer* o = nextOffer();
            // One at a time: while one leaves, nobody else has to.
            if (!o || !worst || worst->leaving || !(o->worth > kBetter * worth(worst->id)))
                mWaited = 0;
            else if (o->id != mChallenger || worst->id != mAgainst)
                mWaited = dt;
            else if ((mWaited += dt) >= kPatience)
            {
                worst->leaving = true;
                mWaited = 0;
            }
            mChallenger = o ? o->id : -1;
            mAgainst = worst ? worst->id : -1;
        }

        std::vector<ShadowLamp>& lamps() { return mLamps; }
        const std::vector<ShadowLamp>& lamps() const { return mLamps; }
        // The number of the map that this light has, or -1.
        std::int32_t find(std::int32_t id) const
        {
            for (std::size_t i = 0; i < mLamps.size(); ++i)
                if (!mLamps[i].free() && mLamps[i].id == id)
                    return static_cast<std::int32_t>(i);
            return -1;
        }
        bool any() const
        {
            return std::any_of(mLamps.begin(), mLamps.end(), [](const ShadowLamp& s) { return !s.free(); });
        }
        void clear() { std::fill(mLamps.begin(), mLamps.end(), ShadowLamp()); }

    private:
        struct Known
        {
            float position[3] = {};
            float reach = 0, brightest = 0;
            double still = 0; // seconds
        };
        struct Offer
        {
            double worth;
            std::int32_t id;
        };
        double worth(std::int32_t id) const
        {
            for (const Offer& o : mOffers)
                if (o.id == id)
                    return o.worth;
            return 0;
        }
        std::vector<ShadowLamp> mLamps;
        std::unordered_map<std::int32_t, Known> mKnown, mNext;
        std::vector<Offer> mOffers;
        std::int32_t mChallenger = -1, mAgainst = -1;
        double mWaited = 0;
    };

    // ---- what stands round them -----------------------------------------------------------------------------------------------------------
    class LampCasters
    {
    public:
        struct Caster
        {
            std::uint32_t serial = 0;
            bool in = false;
            double origin[3] = {};
            float axes[9] = {};
            Sphere sphere; // the group's
            Box bounds;
            double centre[3] = {}, radius = 0; // in the world
            std::vector<std::uint32_t> parts; // which of Group::parts cast
        };

        // Once a frame, whether there are lamps or not. `solid(material)`: every pixel of the shape is there. One with holes is left out.
        template <class Solid>
        void apply(const WorldChanges& c, Solid&& solid)
        {
            if (c.everythingLeft)
            {
                mCasters.clear();
                mAll = true;
            }
            for (const GroupHandle& h : c.left)
                if (Caster* o = find(h))
                {
                    touched(*o);
                    *o = Caster();
                }
            for (const WorldChanges::Enter& e : c.entered)
            {
                if (!(e.group.flags & Group_CastsLamp) || e.handle.slot == kNone || e.group.sphere.r < 0)
                    continue;
                Caster n;
                for (std::uint32_t p = 0; p < e.group.parts.size(); ++p)
                    if (solid(e.group.parts[p].material))
                        n.parts.push_back(p);
                if (n.parts.empty())
                    continue;
                n.serial = e.handle.serial;
                n.in = true;
                n.sphere = e.group.sphere;
                n.bounds = e.group.bounds;
                put(n, e.group.origin, e.group.rotationScale);
                if (e.handle.slot >= mCasters.size())
                    mCasters.resize(e.handle.slot + 1);
                mCasters[e.handle.slot] = std::move(n);
                touched(mCasters[e.handle.slot]);
            }
            for (const Move& m : c.moved)
                if (Caster* o = find(m.group))
                {
                    touched(*o);
                    put(*o, m.origin, m.rotationScale);
                    touched(*o);
                }
        }

        // After apply(), each time, whether there are lamps or not: the lamps whose map shows something that has changed.
        void mark(std::vector<ShadowLamp>& lamps)
        {
            for (ShadowLamp& s : lamps)
                if (!s.free())
                    s.stale = s.stale || mAll
                        || std::any_of(mTouched.begin(), mTouched.end(), [&](const Round& r) { return reaches(s, r.centre, r.radius); });
            mTouched.clear();
            mAll = false;
        }

        // Slots, the nearest first: what may throw a shadow in this lamp's light.
        void round(const ShadowLamp& lamp, std::vector<std::uint32_t>& out)
        {
            mFound.clear();
            for (std::uint32_t slot = 0; slot < mCasters.size(); ++slot)
            {
                const Caster& c = mCasters[slot];
                if (c.in && reaches(lamp, c.centre, c.radius) && !holds(c, lamp.position))
                    mFound.push_back({ gap(lamp, c.centre), slot });
            }
            std::sort(mFound.begin(), mFound.end());
            out.clear();
            for (const auto& [far, slot] : mFound)
                out.push_back(slot);
        }

        const Caster& at(std::uint32_t slot) const { return mCasters[slot]; }

    private:
        struct Round
        {
            double centre[3], radius;
        };
        Caster* find(const GroupHandle& h)
        {
            return h.slot < mCasters.size() && mCasters[h.slot].in && mCasters[h.slot].serial == h.serial ? &mCasters[h.slot] : nullptr;
        }
        static void put(Caster& c, const double (&origin)[3], const float (&axes)[9])
        {
            std::copy(std::begin(origin), std::end(origin), c.origin);
            std::copy(std::begin(axes), std::end(axes), c.axes);
            double most = 0;
            for (int i = 0; i < 3; ++i)
            {
                c.centre[i] = origin[i] + double(axes[i]) * c.sphere.x + double(axes[3 + i]) * c.sphere.y + double(axes[6 + i]) * c.sphere.z;
                most = std::max(most, double(axes[i * 3]) * axes[i * 3] + double(axes[i * 3 + 1]) * axes[i * 3 + 1] + double(axes[i * 3 + 2]) * axes[i * 3 + 2]);
            }
            c.radius = c.sphere.r * std::sqrt(most);
        }
        void touched(const Caster& c) { mTouched.push_back({ { c.centre[0], c.centre[1], c.centre[2] }, c.radius }); }
        static double gap(const ShadowLamp& s, const double (&p)[3])
        {
            const double x = p[0] - s.position[0], y = p[1] - s.position[1], z = p[2] - s.position[2];
            return std::sqrt(x * x + y * y + z * z);
        }
        // Within its light, and not wholly above it.
        static bool reaches(const ShadowLamp& s, const double (&centre)[3], double radius)
        {
            return gap(s, centre) < s.reach + radius && centre[2] - radius < s.position[2] - kLampNear;
        }
        // The lamp's own body: the light is inside its box. A table with a candle on it is not: the flame is above its top.
        static bool holds(const Caster& c, const double (&lamp)[3])
        {
            for (int i = 0; i < 3; ++i)
            {
                double along = 0, size = 0;
                for (int k = 0; k < 3; ++k)
                {
                    along += (lamp[k] - c.origin[k]) * c.axes[i * 3 + k];
                    size += double(c.axes[i * 3 + k]) * c.axes[i * 3 + k];
                }
                if (size <= 0 || along / size < c.bounds.min[i] - 1 || along / size > c.bounds.max[i] + 1)
                    return false;
            }
            return true;
        }

        std::vector<Caster> mCasters; // by slot
        std::vector<Round> mTouched;
        std::vector<std::pair<double, std::uint32_t>> mFound;
        bool mAll = false;
    };

    // The block of this frame. Which light has which map stands in the lights themselves (FrameLights::shadowSlots).
    inline void lampShadowBlock(const double (&worldToView)[16], const LampPicker& picker, GpuLampShadows& out)
    {
        out = GpuLampShadows{};
        for (int r = 0; r < 3; ++r)
            for (int c = 0; c < 3; ++c)
                out.toWorld[r][c] = static_cast<float>(worldToView[r * 4 + c]); // a turn's inverse is its transpose
        for (std::size_t i = 0; i < picker.lamps().size(); ++i)
            if (const ShadowLamp& s = picker.lamps()[i]; !s.free() && s.drawn)
            {
                const LampDepth d = lampDepth(s.reach);
                out.lamp[i][0] = s.weight;
                out.lamp[i][1] = static_cast<float>(d.a);
                out.lamp[i][2] = static_cast<float>(d.b);
            }
    }

    // ---- the shader -----------------------------------------------------------------------------------------------------------------------
    // Bind group 3 (Bind_Later). 3 to 5 are for the light that bounces off walls.
    enum LampShadowBinding : std::uint32_t
    {
        LampShadow_Block = 0,
        LampShadow_Maps = 1, // texture_depth_2d_array, a layer a lamp
        LampShadow_Compare = 2,
    };

    // Uses gen_lights, gen_lamp. Nine reads, and only where a lamp with a shadow reaches. The point is taken half a unit and a step of the
    // map nearer to the lamp, or a flat floor would lie in its own shadow; sloping sides are the business of the maps' own bias.
    constexpr std::string_view kLampShadowWgsl = R"(struct GenLampShadows {
toWorld: array<vec4<f32>, 3>,
lamp: array<vec4<f32>, 4>,
}
@group(3) @binding(0) 
var<uniform> gen_lampShadows: GenLampShadows;
@group(3) @binding(1) 
var gen_lampMaps: texture_depth_2d_array;
@group(3) @binding(2) 
var gen_lampCompare: sampler_comparison;
fn gen_lampShadow(viewPos: vec3<f32>) -> f32 {
let slot = gen_lights[gen_lamp].shadowSlot;
if (slot < 0i) {
return 1f;
}
let lamp = gen_lampShadows.lamp[slot];
let away = viewPos - gen_lights[gen_lamp].column[0].xyz;
let below = -dot(gen_lampShadows.toWorld[2].xyz, away);
if (lamp.x <= 0f || below <= 5f) {
return 1f;
}
let at = vec2<f32>(dot(gen_lampShadows.toWorld[0].xyz, away), dot(gen_lampShadows.toWorld[1].xyz, away)) / (below * 3.7320508f);
let shown = lamp.x * (1f - smoothstep(0.8f, 0.98f, length(at)));
if (shown <= 0f) {
return 1f;
}
let depth = lamp.y + lamp.z / max(below * 0.99f - 0.5f, 4f);
let uv = vec2<f32>(at.x * 0.5f + 0.5f, 0.5f - at.y * 0.5f);
var lit = 0f;
for (var y = -1i; y <= 1i; y++) {
for (var x = -1i; x <= 1i; x++) {
lit += textureSampleCompareLevel(gen_lampMaps, gen_lampCompare, uv + vec2<f32>(f32(x), f32(y)) * 0.00122f, slot, depth);
}
}
return 1f - shown * (1f - lit / 9f);
}
)";

    // A copy that gen-wgsl.mjs made, after lampCellsWgsl() if the lamps are looked up by cell. Today's shader multiplies each lamp's own
    // light, and nothing else, with clusterFade(), which is 1 in this build: the shadow goes there. A module without lamps comes back as
    // it is. False: not in the shape this knows, `error` says what.
    inline bool lampShadowWgsl(std::string_view source, std::string& out, std::string& error)
    {
        constexpr std::string_view kFade = "fn clusterFade_", kOne = "return 1f;\n}\n", kPoint = ": ptr<function, vec3<f32>>";
        constexpr std::string_view kList = "fn gen_light(i: i32) -> u32 {\nlet pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\n"
                                           "return (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\n}\n";
        constexpr std::string_view kCell = "fn gen_light(i: i32) -> u32 {\nreturn gen_lamp;\n}\n";
        out.assign(source);
        if (source.find("gen_groupLights") == std::string_view::npos)
            return true;
        const auto fail = [&](const char* why) {
            error = why;
            out.clear();
            return false;
        };
        const std::size_t fade = source.find(kFade);
        if (fade == std::string_view::npos || source.find(kFade, fade + 1) != std::string_view::npos)
            return fail("no one place where a lamp's light is made");
        const std::size_t open = source.find('(', fade), line = source.find('\n', fade);
        const std::size_t colon = open == std::string_view::npos ? open : source.find(kPoint, open);
        if (line == std::string_view::npos || colon == std::string_view::npos || colon > line || source.substr(line + 1, kOne.size()) != kOne
            || source.substr(open + 1, colon - open - 1).find_first_of(" ,:") != std::string_view::npos)
            return fail("a lamp's light already fades with something");
        const std::size_t list = source.find(kList), cell = source.find(kCell);
        if ((list == std::string_view::npos) == (cell == std::string_view::npos))
            return fail("lamps read in a way not known");
        const std::string shade = "return gen_lampShadow((*" + std::string(source.substr(open + 1, colon - open - 1)) + "));\n}\n";
        const auto first = [&] { out.replace(line + 1, kOne.size(), shade); };
        const auto second = [&] {
            if (list == std::string_view::npos)
                out.insert(cell, kLampShadowWgsl);
            else
                out.replace(list, kList.size(),
                    "var<private> gen_lamp: u32;\n" + std::string(kLampShadowWgsl)
                        + "fn gen_light(i: i32) -> u32 {\nlet pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\n"
                          "gen_lamp = (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\nreturn gen_lamp;\n}\n");
        };
        // From the back, so that the places before stay right.
        if (line > (list == std::string_view::npos ? cell : list))
            first(), second();
        else
            second(), first();
        return true;
    }
}
