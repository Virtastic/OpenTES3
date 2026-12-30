#ifndef GAME_MWWORLD_LOGINARRIVAL_H
#define GAME_MWWORLD_LOGINARRIVAL_H

// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3

#include <algorithm>
#include <cctype>
#include <string>
#include <string_view>

namespace MWWorld
{
    // MP (OT3-1063 finding 2788): A LOGIN IS NOT A VISIT.
    //
    // MWScript's CellChanged is 1 in the frame after the player came to another place. A save loaded in the original is no
    // such arrival: it is 0. Here a login takes the player home from the boot room, and that is a change of cell. Most of
    // the 200 scripts that ask lose nothing by it (somebody whose part is over is hidden now and not at the next visit).
    // Fifteen innkeepers do: with the night over they lock the rented room, and whoever had signed out in it stood behind
    // the lock. So does the Ring of Azura, which hides itself from whoever leaves without it.
    //
    // For those, and no others, a login answers 0. They have their arrival when the player next comes in.
    class LoginArrival
    {
    public:
        /// The page is about to take the player home. The move is made at the end of this frame.
        void announced() { mDue = 2; }

        /// The player is in another cell now.
        void arrived()
        {
            mHere = mDue > 0;
            mDue = 0;
        }

        bool here() const { return mHere; }

        /// Every script has had its turn in this frame.
        void scriptsRan()
        {
            mHere = false;
            if (mDue > 0)
                --mDue; // a move that was not made is not owed to the next door
        }

        /// Does the script shut or take away something for good when it hears of an arrival? \a thing: its object is one
        /// that can be carried.
        static bool costs(std::string_view text, bool thing) { return says(text, "lock") || (thing && says(text, "disable")); }

    private:
        /// \a command stands in the script as a word of its own, outside the comments.
        static bool says(std::string_view text, std::string_view command)
        {
            const auto lower = [](char c) { return static_cast<char>(std::tolower(static_cast<unsigned char>(c))); };
            const auto ofWord = [](char c) { return std::isalnum(static_cast<unsigned char>(c)) || c == '_'; };
            bool comment = false, quoted = false;
            for (std::size_t i = 0; i < text.size(); ++i)
            {
                const char c = text[i];
                if (c == '\n' || c == '\r')
                    comment = quoted = false;
                else if (comment)
                    continue;
                else if (c == '"')
                    quoted = !quoted;
                else if (quoted)
                    continue;
                else if (c == ';')
                    comment = true;
                else if (ofWord(c))
                {
                    std::size_t end = i;
                    while (end < text.size() && ofWord(text[end]))
                        ++end;
                    const std::string_view word = text.substr(i, end - i);
                    if (word.size() == command.size()
                        && std::equal(word.begin(), word.end(), command.begin(), [&](char a, char b) { return lower(a) == b; }))
                        return true;
                    i = end - 1;
                }
            }
            return false;
        }

        int mDue = 0; ///< frames in which the move home may still come
        bool mHere = false;
    };
}

#endif
