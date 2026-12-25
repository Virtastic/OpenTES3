// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_OPENMENU_H
#define OPENMW_MWMP_OPENMENU_H

// OT3-1849 (finding 436): THE CHOICE MENUS THIS CHARACTER HAS NOT ANSWERED, by speaker record id.
//
// A line that writes a journal stage (or takes an item) and opens a menu is said once. When the window went away with
// the menu open, or party credit gave the character the stage without the menu, the speaker had
// nothing more to say. scripts/mp/cutmenu.lua keeps this list (the server stores it), and
// DialogueManager::startDialogue opens the menu again in place of the greeting.
//
// Pure: compiled with the host c++ by server/test/openmenu436.test.ts.

#include <cctype>
#include <map>
#include <string>
#include <string_view>
#include <vector>

namespace MWMP
{
    struct OpenMenu
    {
        std::string mTopic; ///< the topic (or "greeting n") the menu was opened under
        std::string mInfo; ///< the INFO whose result offers it
        std::string mQuest; ///< empty: the line took an item instead of writing a stage
        int mStage = 0; ///< with mQuest: the menu is dead once the journal is anywhere else
    };

    inline std::string openMenuKey(std::string_view id)
    {
        std::string out(id);
        for (char& c : out)
            c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
        return out;
    }

    inline std::map<std::string, OpenMenu, std::less<>>& openMenus()
    {
        static std::map<std::string, OpenMenu, std::less<>> menus;
        return menus;
    }

    inline const OpenMenu* openMenuOf(std::string_view speaker)
    {
        const auto it = openMenus().find(openMenuKey(speaker));
        return it == openMenus().end() ? nullptr : &it->second;
    }

    /** Only the Choice lines of a result script. The rest (the journal stage, items, gold) ran when
     *  the line was first said and must not run again. No retail script puts a Choice inside an if. */
    inline std::string choiceLinesOf(std::string_view script)
    {
        std::string out;
        while (!script.empty())
        {
            const std::size_t end = script.find_first_of("\r\n");
            const std::string_view line = script.substr(0, end);
            script = end == std::string_view::npos ? std::string_view{} : script.substr(end + 1);
            const std::size_t at = line.find_first_not_of(" \t");
            if (at == std::string_view::npos || openMenuKey(line.substr(at, 6)) != "choice")
                continue;
            const std::string_view rest = line.substr(at + 6);
            if (rest.empty() || (rest[0] != ' ' && rest[0] != '\t' && rest[0] != ',' && rest[0] != '"'))
                continue;
            out.append(line).push_back('\n');
        }
        return out;
    }

    /** The answer numbers in Choice lines: every number outside the quoted texts. */
    inline std::vector<int> choiceValuesOf(std::string_view lines)
    {
        std::vector<int> out;
        bool quoted = false, inNumber = false;
        for (const char c : lines)
        {
            if (c == '"')
                quoted = !quoted;
            const bool digit = !quoted && c >= '0' && c <= '9';
            if (digit && !inNumber)
                out.push_back(0);
            if (digit)
                out.back() = out.back() * 10 + (c - '0');
            inNumber = digit;
        }
        return out;
    }
}

#endif
