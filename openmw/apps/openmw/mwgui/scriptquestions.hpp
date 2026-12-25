// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef MWGUI_SCRIPTQUESTIONS_H
#define MWGUI_SCRIPTQUESTIONS_H

#include <algorithm>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace MWGui
{
    /// Finding 2111: whose question is on the screen, and the answers their scripts have not read yet.
    ///
    /// There is one box and one "last button". That is enough while the world stands still behind a box. Online it does
    /// not: a player is killed or moved with the wolf door's riddle open, answers it somewhere else, where the door's
    /// script does not run, and the next box of anybody wiped the answer out. The door then waited for it for good.
    ///
    /// An asker is a script that reads its answer (GetButtonPressed), as "<script>" or "<script>\n<content ref>".
    /// Empty: a box whose answer no script reads (an "Ok", the game's own questions).
    class ScriptQuestions
    {
    public:
        struct Question
        {
            std::string mAsker;
            std::string mText;
            std::vector<std::string> mButtons;
        };

        /// A new box goes up. \a open: the one before it still waits for its answer. \a unread: else the button that was
        /// pressed in it and that nobody has read, or -1.
        void asked(Question question, bool open, int unread)
        {
            if (!mOn.mAsker.empty() && !same(mOn.mAsker, question.mAsker))
            {
                forget(mOn.mAsker);
                if (open)
                    mPutOff.push_back(std::move(mOn));
                else if (unread != -1)
                    mKept.emplace_back(mOn.mAsker, unread);
            }
            if (!question.mAsker.empty())
                forget(question.mAsker);
            mOn = std::move(question);
            mServed.clear();
            mFrames = 0;
        }

        /// What \a asker reads. Nothing: the last button pressed, as ever.
        std::optional<int> answer(std::string_view asker)
        {
            if (asker.empty())
                return std::nullopt;
            const auto kept = std::find_if(
                mKept.begin(), mKept.end(), [&](const auto& one) { return same(one.first, asker); });
            if (kept != mKept.end())
            {
                const int button = kept->second;
                mKept.erase(kept);
                mServed.emplace_back(asker);
                return button;
            }
            const bool putOff = std::any_of(
                mPutOff.begin(), mPutOff.end(), [&](const Question& one) { return same(one.mAsker, asker); });
            const bool served = std::any_of(
                mServed.begin(), mServed.end(), [&](const std::string& one) { return same(one, asker); });
            if (putOff || served || (!mOn.mAsker.empty() && !same(mOn.mAsker, asker)))
                return -1; // the button was pressed in somebody else's box
            return std::nullopt;
        }

        /// Once a frame while no box is up: a question another box had pushed aside, to be put again. Some frames later, so
        /// that whoever asked in between has read their answer.
        std::optional<Question> due()
        {
            if (mPutOff.empty() || ++mFrames < 5)
                return std::nullopt;
            Question question = std::move(mPutOff.back());
            mPutOff.pop_back();
            return question;
        }

        void clear()
        {
            mOn = {};
            mPutOff.clear();
            mKept.clear();
            mServed.clear();
            mFrames = 0;
        }

    private:
        /// The same script on the same object. An item has no number of its own that lasts: there the script is enough.
        static bool same(std::string_view a, std::string_view b)
        {
            if (a == b)
                return true;
            const auto cut = [](std::string_view s) { return s.substr(0, s.find('\n')); };
            const bool both = a.find('\n') != std::string_view::npos && b.find('\n') != std::string_view::npos;
            return !both && cut(a) == cut(b);
        }

        void forget(const std::string& asker)
        {
            std::erase_if(mPutOff, [&](const Question& one) { return same(one.mAsker, asker); });
            std::erase_if(mKept, [&](const auto& one) { return same(one.first, asker); });
        }

        Question mOn;
        std::vector<Question> mPutOff;
        std::vector<std::pair<std::string, int>> mKept;
        std::vector<std::string> mServed; ///< have read a kept answer since the last box went up: that box is not theirs
        int mFrames = 0;
    };
}

#endif
