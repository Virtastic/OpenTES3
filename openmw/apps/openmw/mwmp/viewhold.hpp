// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_VIEWHOLD_H
#define OPENMW_MWMP_VIEWHOLD_H

#include <map>
#include <optional>

// OT3-1063 finding 812: SOMEBODY ELSE'S WORLD HOLDS AGAINST THIS CHARACTER'S OWN SCRIPTS, pure (no engine
// headers), so the host compiler tests it (server/test/viewhold812.test.ts). A party sees the leader's world
// (OT3-273), a stronghold guest the owner's. Some 320 scripts show or hide their own object from the
// character's own journal or globals, every frame: beside a leader at another stage the follower's script
// undid what the server had just put right, the server put it right again, and so on at the speed of the line
// (Raven Rock's houses, the strongholds, the Ghostfence after the main quest).
//
// A ref the server holds stands as the server says. What the character's own scripts make of it is kept
// here instead: GetDisabled answers them with it, and a change of it is reported once, for their own world.
namespace MWMP
{
    template <class Ref>
    class ViewHolds
    {
    public:
        enum class Toggle
        {
            Free, // not held: the script's Enable / Disable goes through
            Same, // held, and the script asks for what it already has
            Changed, // held, and it is news for the character's own world: report it
        };

        /// `own`: how the ref stands in the character's own world. A ref already held keeps the value it has:
        /// their scripts may have changed it since the server last heard.
        void hold(const Ref& ref, bool own) { mOwn.emplace(ref, own); }
        /// What it was held against (nothing = it was not held): the ref goes back to that.
        std::optional<bool> release(const Ref& ref)
        {
            const auto it = mOwn.find(ref);
            if (it == mOwn.end())
                return std::nullopt;
            const bool own = it->second;
            mOwn.erase(it);
            return own;
        }
        bool any() const { return !mOwn.empty(); }

        /// The value a script reads, or nullptr when the ref is not held.
        const bool* own(const Ref& ref) const
        {
            const auto it = mOwn.find(ref);
            return it == mOwn.end() ? nullptr : &it->second;
        }

        Toggle toggle(const Ref& ref, bool on)
        {
            const auto it = mOwn.find(ref);
            if (it == mOwn.end())
                return Toggle::Free;
            if (it->second == on)
                return Toggle::Same;
            it->second = on;
            return Toggle::Changed;
        }

    private:
        std::map<Ref, bool> mOwn;
    };
}

#endif
