// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_SCRIPTPLACES_H
#define OPENMW_MWMP_SCRIPTPLACES_H

// Finding 932 (OT3-2372): WHOM A SCRIPT PLACES: the first argument of PlaceAtPC, PlaceAtMe, PlaceItem and PlaceItemCell,
// lower case, each once. A name that is no actor's is the caller's to drop. Pure, so the host compiler tests it
// (server/test/idleaheadrules.test.ts).
#include <algorithm>
#include <string>
#include <string_view>
#include <vector>

namespace MWMP
{
    inline std::vector<std::string> placedByScript(std::string_view text)
    {
        std::vector<std::string> out;
        const auto gap = [](char c) { return c == ' ' || c == '\t' || c == '\r' || c == ','; };
        bool next = false; // the word that follows is the name
        for (std::size_t i = 0; i < text.size();)
        {
            const char c = text[i];
            if (c == '\n')
                next = false;
            if (c == ';')
            {
                i = std::min(text.find('\n', i), text.size());
                continue;
            }
            if (gap(c) || c == '\n')
            {
                ++i;
                continue;
            }
            std::string word;
            const bool quoted = c == '"';
            for (i += quoted; i < text.size() && text[i] != '\n'; ++i)
            {
                if (quoted ? text[i] == '"' : gap(text[i]) || text[i] == ';' || text[i] == '"')
                    break;
                word += text[i] >= 'A' && text[i] <= 'Z' ? static_cast<char>(text[i] - 'A' + 'a') : text[i];
            }
            if (quoted && i < text.size() && text[i] == '"')
                ++i;
            if (next)
            {
                if (std::find(out.begin(), out.end(), word) == out.end())
                    out.push_back(word);
                next = false;
                continue;
            }
            if (const std::size_t arrow = word.rfind("->"); arrow != std::string::npos)
                word.erase(0, arrow + 2);
            next = !quoted && (word == "placeatpc" || word == "placeatme" || word == "placeitem" || word == "placeitemcell");
        }
        return out;
    }
}

#endif
