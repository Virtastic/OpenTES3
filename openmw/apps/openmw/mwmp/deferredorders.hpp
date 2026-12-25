// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_DEFERREDORDERS_H
#define OPENMW_MWMP_DEFERREDORDERS_H

// OT3-1063 finding 147: AN ORDER THE HOLDER WAS NOT THERE YET TO TAKE.
//
// A client-class script's AddSpell / RemoveSpell and Set/Mod<Skill|Attribute> on an NPC become an
// ORDER for the sim peer only while that NPC is a puppet (ordersPuppet). A client marks an actor a
// puppet when the holder's stream reaches it (puppet.lua markPuppet), a few seconds after the
// cell loaded: the peer takes a cell only once a player stands in it. The cell's local scripts
// run on the first frame. So a one-time setup gated on a local of the NPC (Vampire_Aundae /
// _Berne / _Quarra: the seven vampire spells and ModRestoration 75, then `set done to 1`) ran on
// the client's own copy, before the mark, and was never ordered: the shared vampire on the peer,
// the one that fights, never had Vampire Blood (no vampirism from the 65 clan vampires), Vampire
// Touch, the immunities or the +75. The local `done` stays 1, so the script never tries again.
//
// The fix keeps what such a script did to a not-yet-puppet actor (still applied here, as the
// actor was ours that frame) and sends it as the order it would have been the moment the actor
// is marked (setPuppet on). Dynamic stats (ModHealth ...) are not kept: a per-frame drain before
// the mark would arrive summed, and the holder's own bars stand for the actor anyway. The
// server's finding-124 rule takes a relative order once per holder session, so a friend's flush
// on a vampire already set up is dropped as mod_applied.
//
// Pure: compiled with the host c++ by server/test/deferredorders.test.ts.

#include <cstddef>
#include <unordered_map>
#include <utility>
#include <vector>

namespace MWMP
{
    /** Would a client-class script's change to `target` be ordered, were the target a puppet yet?
     *  Every argument is a fact about the call site; true = keep it for the mark. */
    inline bool defersOrderWhen(bool client, bool classTable, bool clientClassScript, bool inCell, bool actor,
        bool puppet, bool playerOrAvatar)
    {
        return client && classTable && clientClassScript && inCell && actor && !puppet && !playerOrAvatar;
    }

    /** The orders kept per actor until it becomes a puppet, at most `perRef` for one actor and
     *  `cap` in all (a full store refuses more: an actor never marked, or a script repeating its
     *  change every frame, must not grow it without bound). */
    template <class Ref, class Note, class Hash, class Eq>
    class DeferredOrders
    {
    public:
        explicit DeferredOrders(std::size_t cap = 1024, std::size_t perRef = 32)
            : mCap(cap)
            , mPerRef(perRef)
        {
        }

        bool add(const Ref& ref, Note note)
        {
            if (mCount >= mCap)
                return false;
            std::vector<Note>& list = mByRef[ref];
            if (list.size() >= mPerRef)
                return false;
            list.push_back(std::move(note));
            ++mCount;
            return true;
        }

        /** An absolute setting (SetFight): only the latest value counts. `same(kept, note)` = both set the
         *  same thing; then the new one takes the kept one's place, so a script that says it every
         *  frame until the mark fills nothing and sends one order. */
        template <class Same>
        bool addLatest(const Ref& ref, Note note, Same same)
        {
            if (const auto it = mByRef.find(ref); it != mByRef.end())
                for (Note& kept : it->second)
                    if (same(kept, note))
                    {
                        kept = std::move(note);
                        return true;
                    }
            return add(ref, std::move(note));
        }

        /** The orders kept for `ref`, in the order they were made; forgets them. */
        std::vector<Note> take(const Ref& ref)
        {
            std::vector<Note> out;
            const auto it = mByRef.find(ref);
            if (it == mByRef.end())
                return out;
            out.swap(it->second);
            mByRef.erase(it);
            mCount -= out.size();
            return out;
        }

        std::size_t size() const { return mCount; }

    private:
        std::size_t mCap;
        std::size_t mPerRef;
        std::size_t mCount = 0;
        std::unordered_map<Ref, std::vector<Note>, Hash, Eq> mByRef;
    };
}

#endif
