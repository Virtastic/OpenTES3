// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef GAME_SCRIPT_SELFSTATE_H
#define GAME_SCRIPT_SELFSTATE_H

#include <functional>
#include <string>
#include <string_view>

namespace Interpreter
{
    struct Program;
}

namespace MWScript
{
    /// OT3-2064: whether an object's own script leaves it shown or hidden, for the player whose globals
    /// and journal are read. The buildings of a stronghold or of Raven Rock stand in the content files
    /// all at once, every stage in the same place, and each one's script hides it while its stage is not
    /// the player's. That script only runs once the cell is loaded, so the distant chunks
    /// (MWRender::ObjectPaging) drew every stage of a cell not visited yet.
    enum class SelfState
    {
        Unsettled, ///< the script leaves the object as it finds it (or could not be judged)
        Shown,
        Hidden
    };

    struct SelfStateFacts
    {
        std::function<float(std::string_view)> mGlobal;
        std::function<int(std::string_view)> mJournalIndex;
    };

    /// Runs \a program twice without touching the world, once with the object shown and once hidden. Both
    /// runs ending alike is the answer; ending as they began is Unsettled (the object keeps what it had).
    /// Only Enable, Disable, GetDisabled, GetJournalIndex, globals and local variables do anything here; an
    /// operation the dry run does not know makes the script Unsettled (\a why says which).
    SelfState judgeSelfState(const Interpreter::Program& program, const SelfStateFacts& facts, std::string* why = nullptr);

    /// A cheap test on the source text: a script without "disable" can not hide its object.
    bool mayHideItself(std::string_view scriptText);
}

#endif
