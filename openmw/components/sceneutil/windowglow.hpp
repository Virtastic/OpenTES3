// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_WINDOWGLOW_H
#define OPENMW_COMPONENTS_SCENEUTIL_WINDOWGLOW_H

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

/// OT3-1245: whose house a street window belongs to and when the lamp behind it burns. No renderer in here (that is
/// apps/openmw/mwrender/windowlights.cpp). The same rules as server/tools/window-glow.mjs, which checks them against the
/// game's data; server/test/windowglow.test.ts compares the two. All of it follows from the house's name, the window's
/// place and the hour, so every player sees the same at the same hour and nothing is sent.
namespace SceneUtil::WindowGlow
{
    /// In hours of the evening it begins in: 25.5 is half past one.
    struct Lit
    {
        double mFrom, mTo;
    };

    /// 0 to 1 from a text.
    inline double chance(std::string_view text)
    {
        std::uint32_t h = 0x811c9dc5u;
        for (const char c : text)
            h = (h ^ static_cast<unsigned char>(c)) * 0x01000193u;
        h ^= h >> 15;
        h *= 0x2c1b3c6du;
        h ^= h >> 12;
        h *= 0x297a2d39u;
        h ^= h >> 15;
        return h / 4294967296.0;
    }

    /// The window's own name: where it stands, in whole units.
    inline std::string keyOf(float x, float y, float z)
    {
        const auto whole = [](float v) { return std::to_string(static_cast<long>(std::floor(static_cast<double>(v) + 0.5))); };
        return whole(x) + ',' + whole(y) + ',' + whole(z);
    }

    /// Inns, guilds, temples and the like, by the house's name in lower case. Not the shacks of a manor.
    inline bool openLate(std::string_view house)
    {
        constexpr std::array<std::string_view, 12> late{ "inn", "tavern", "tradehouse", "cornerclub", "club", "guild",
            "temple", "hall", "palace", "tower", "manor", "waistworks" };
        constexpr std::array<std::string_view, 3> early{ "shack", "farmhouse", "hut" };
        bool found = false;
        std::string_view last;
        const auto letter = [](char c) { return c >= 'a' && c <= 'z'; };
        for (std::size_t i = 0; i < house.size();)
        {
            if (!letter(house[i]))
            {
                ++i;
                continue;
            }
            const std::size_t begin = i;
            while (i < house.size() && letter(house[i]))
                ++i;
            last = house.substr(begin, i - begin);
            found = found || std::find(late.begin(), late.end(), last) != late.end();
        }
        return found && std::find(early.begin(), early.end(), last) == early.end();
    }

    /// Windows this near their door are always in use: they are the room one steps into.
    constexpr float sFront = 300.f;

    /// Nothing for a room nobody uses. late: openLate() or in the list's late:. farFromDoor: the height counts half.
    inline std::optional<Lit> hours(const std::string& house, const std::string& key, float farFromDoor, bool late)
    {
        const std::string window = house + '|' + key;
        if (farFromDoor > sFront && !house.ends_with("waistworks") && chance(window + "|used") < 0.25)
            return std::nullopt;
        const double from = 18.2 + 1.3 * chance(house + "|on") + 0.5 * chance(window + "|on");
        const double off = chance(house + "|off");
        return Lit{ from, (late ? 24 + 2.5 * off : 21.5 + 2 * off) + 0.8 * chance(window + "|off") };
    }

    /// A part of a picture, in texture coordinates.
    struct Area
    {
        float mU0, mV0, mU1, mV1;

        bool holds(float u, float v) const { return u >= mU0 && u <= mU1 && v >= mV0 && v <= mV1; }
    };

    /// A door on the street and the room it leads into.
    struct Door
    {
        float mX, mY, mZ;
        std::string mTo;
    };

    /// Doors further than this from a window belong to another house.
    constexpr float sNear = 2200.f;

    inline std::string lower(std::string_view text)
    {
        std::string out(text);
        for (char& c : out)
            if (c >= 'A' && c <= 'Z')
                c = static_cast<char>(c + 32);
        return out;
    }

    /// A house by its rooms: "Balmora, Hlaalu Council Manor: Upstairs" -> "balmora, hlaalu council manor".
    inline std::string houseOf(std::string_view room)
    {
        room = room.substr(0, room.find(':'));
        while (!room.empty() && room.back() == ' ')
            room.remove_suffix(1);
        while (!room.empty() && room.front() == ' ')
            room.remove_prefix(1);
        return lower(room);
    }

    /// Doors that lead down, not into the house above.
    inline bool leadsBelow(std::string_view room)
    {
        const std::string name = lower(room);
        return name.find("sewers") != std::string::npos || name.find("underground") != std::string::npos
            || name.starts_with("old mournhold") || name.starts_with("bamz-amschend");
    }

    /// The height counts half: a window above its door is still that house's.
    inline float farFrom(const Door& door, float x, float y, float z)
    {
        return static_cast<float>(std::hypot(static_cast<double>(door.mX) - x, static_cast<double>(door.mY) - y,
            (static_cast<double>(door.mZ) - z) * 0.5));
    }

    /// The door of the window's house, or null when no house is near.
    inline const Door* nearestDoor(const std::vector<Door>& doors, float x, float y, float z)
    {
        const Door* found = nullptr;
        float least = sNear;
        for (const Door& door : doors)
        {
            const float far = farFrom(door, x, y, z);
            if (leadsBelow(door.mTo) || (found != nullptr ? far >= least : far > least))
                continue;
            found = &door;
            least = far;
        }
        return found;
    }

    /// 0 to 1 at an hour of the day: a lamp is lit and put out within three minutes of the game.
    inline float litAt(const Lit& lit, double hour)
    {
        const double evening = hour < 12 ? hour + 24 : hour;
        const auto ramp = [](double x) { return std::clamp(x / 0.05, 0.0, 1.0); };
        return static_cast<float>(ramp(evening - lit.mFrom) * ramp(lit.mTo - evening));
    }
}

#endif
