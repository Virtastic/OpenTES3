// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_STEADYROLL_H
#define OPENMW_MWMP_STEADYROLL_H

#include <cstdint>
#include <string>
#include <string_view>

// Finding 1131: ONE ROLL FOR TWO ENGINES, pure (no engine headers), so the host compiler tests it
// (server/test/diseaseroll1131.test.ts).
//
// Most diseases drain a rolled amount (Dampworm 10 to 30 Speed). A player's disease is on the owner's engine and on the
// sim peer, which rolled apart: the sheet showed 12, the body that walks and fights had 28, and a login rolled both
// again. The amount is taken from the character's id, the spell's and the effect's place in it instead: the same on
// both engines and at every login, as spread over the range as a die, and different from one character to the next.

namespace MWMP
{
    /// A whole number from `min` to `max`, both included. The case of the spell's id does not matter.
    inline float steadyRoll(std::string_view character, std::string_view spell, int effect, float min, float max)
    {
        const int span = static_cast<int>(max - min + 1);
        if (span <= 1)
            return min;
        std::uint64_t hash = 14695981039346656037ull; // FNV-1a
        const auto take = [&hash](unsigned char c) {
            hash ^= c;
            hash *= 1099511628211ull;
        };
        for (const char c : character)
            take(static_cast<unsigned char>(c));
        take(0);
        for (const char c : spell)
            take(static_cast<unsigned char>(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));
        take(0);
        take(static_cast<unsigned char>(effect));
        // The last characters of a key move only some bits of the sum: mix them over all of it.
        hash ^= hash >> 33;
        hash *= 0xff51afd7ed558ccdull;
        hash ^= hash >> 33;
        hash *= 0xc4ceb9fe1a85ec53ull;
        hash ^= hash >> 33;
        return min + static_cast<float>(hash % static_cast<std::uint64_t>(span));
    }

    /// Finding 1520: Damage Attribute and its like add up over the frames, each with a new roll. A player's other engine
    /// is told one of those rolls (the effect relay) and adds that up, so the two sums differed. On a player the first
    /// roll stands for the whole effect. `last` is the effect's size in the frame before; 0 is a frame of no length.
    inline bool keepsRoll(bool player, bool applied, float last)
    {
        return player && applied && last > 0.f;
    }

    /// Finding 1525: whether somebody notices a sneaking player hangs on a roll they keep for five seconds. The page rolled
    /// for its sneak sign, the sim peer for the blow and for who attacks: the sign said hidden and the blow from behind was
    /// an ordinary one. The roll (0 to 99) is taken from who looks and the server's clock instead, the same on every engine;
    /// the five seconds begin at another moment for each kind of observer.
    inline int awarenessRoll(std::string_view observer, std::int64_t serverMs)
    {
        const auto phase = static_cast<std::int64_t>(steadyRoll("phase", observer, 0, 0.f, 4999.f));
        return static_cast<int>(steadyRoll(std::to_string((serverMs + phase) / 5000), observer, 1, 0.f, 99.f));
    }
}

#endif
