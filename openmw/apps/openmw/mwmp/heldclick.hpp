// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_HELDCLICK_H
#define OPENMW_MWMP_HELDCLICK_H

#include <algorithm>
#include <cstddef>
#include <string>
#include <string_view>
#include <vector>

// OT3-1063 finding 785: WHOSE CLICK A STAGE FROM SOMEBODY ELSE MAY HAVE LEFT HELD, pure (no engine headers), so the
// host compiler tests it (server/test/heldclick784.test.ts). A script that asks OnActivate takes the clicks on its
// object until it calls Activate. SadriDoor asks only while MS_Thief is 40 and writes 50 as it opens: the friend who
// is given 50 stands before a trapdoor nobody opens any more. Only a script that reads the quest that moved can have
// stopped asking because of it, so a door that is kept shut for another reason stays shut.
namespace MWMP
{
    /// Does the script name one of `quests` (lower case) as a whole word?
    inline bool namesQuest(std::string_view script, const std::vector<std::string>& quests)
    {
        const auto lower = [](char c) { return c >= 'A' && c <= 'Z' ? static_cast<char>(c - 'A' + 'a') : c; };
        const auto inWord = [&](char c) { return (lower(c) >= 'a' && lower(c) <= 'z') || (c >= '0' && c <= '9') || c == '_'; };
        for (const std::string& quest : quests)
        {
            if (quest.empty())
                continue;
            auto from = script.begin();
            while (true)
            {
                const auto at = std::search(from, script.end(), quest.begin(), quest.end(),
                    [&](char a, char b) { return lower(a) == b; });
                if (at == script.end())
                    break;
                const auto end = at + static_cast<std::ptrdiff_t>(quest.size());
                if ((at == script.begin() || !inWord(*(at - 1))) && (end == script.end() || !inWord(*end)))
                    return true;
                from = at + 1;
            }
        }
        return false;
    }
}

#endif
