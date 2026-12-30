// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef GAME_MWMP_BODYFLASH_H
#define GAME_MWMP_BODYFLASH_H

#include <algorithm>
#include <cstddef>
#include <string>
#include <utility>
#include <vector>

// OT3-3667: WHAT A SPELL SHOWS ON THE BODY IT LANDS ON, FOR EVERYBODY WHO SEES THAT BODY. The original draws a light and
// plays a sound there at that moment (playEffects). Online the spell lands on the simulator, which has no screen. A page
// heard of it only by its player's own cast, a bolt it saw strike, and the spells that last (looked at every 0.3 s): of a
// touch that cures or absorbs, and of most blades that cast when they strike, a third player saw and heard nothing.
//
// FlashNotes: the simulator's engine notes each one, scripts/mp/combat.lua takes the notes every frame and sends them.
// FlashBook: the page's side: the same light may have been drawn already, by the bolt or by the relay of a spell that lasts.
// Nothing here is saved, and both are bounded: a note nobody takes is dropped after a second.
//
// Pure: compiled with the host c++ by server/test/bodyflash3667.test.ts. `Ref` is ESM::RefNum; times are seconds.
namespace MWMP
{
    enum class FlashKind
    {
        Spell, // a spell somebody cast
        Strike, // a weapon that casts when it strikes
        Catch, // a soul goes into a gem (OT3-3668); no effects
        Absorb, // the body took the spell in (OT3-3607); no effects
        Reflect, // the body threw the spell back (OT3-3607); no effects
        Back, // a spell thrown back lands on whoever cast it
    };

    /// As the pages are told it (server/src/core/bodyflash.ts KINDS); null: a spell, which needs no word.
    constexpr const char* flashWord(FlashKind kind)
    {
        switch (kind)
        {
            case FlashKind::Strike:
                return "strike";
            case FlashKind::Catch:
                return "catch";
            case FlashKind::Absorb:
                return "absorb";
            case FlashKind::Reflect:
                return "reflect";
            case FlashKind::Back:
                return "back";
            default:
                return nullptr;
        }
    }

    template <class Ref>
    struct BodyFlash
    {
        Ref mBody{};
        Ref mCaster{};
        FlashKind mKind = FlashKind::Spell;
        bool mDrawn = false; // the caster's own page drew it as they cast
        std::vector<std::string> mEffects;
        double mAt = 0;
    };

    template <class Ref>
    class FlashNotes
    {
    public:
        static constexpr std::size_t sMax = 64;
        static constexpr std::size_t sMaxEffects = 8;
        static constexpr double sIsNews = 1.0;

        /// The effects of one spell on one body come one after the other: they are one note.
        void add(const Ref& body, const Ref& caster, FlashKind kind, bool drawn, const std::string& effect, double now)
        {
            drop(now);
            for (BodyFlash<Ref>& n : mNotes)
                if (n.mBody == body && n.mCaster == caster && n.mKind == kind && n.mDrawn == drawn)
                {
                    if (!effect.empty() && n.mEffects.size() < sMaxEffects
                        && std::find(n.mEffects.begin(), n.mEffects.end(), effect) == n.mEffects.end())
                        n.mEffects.push_back(effect);
                    return;
                }
            if (mNotes.size() >= sMax)
                mNotes.erase(mNotes.begin());
            BodyFlash<Ref> note{ body, caster, kind, drawn, {}, now };
            if (!effect.empty())
                note.mEffects.push_back(effect);
            mNotes.push_back(std::move(note));
        }

        std::vector<BodyFlash<Ref>> take(double now)
        {
            drop(now);
            return std::exchange(mNotes, {});
        }

        std::size_t size() const { return mNotes.size(); }

    private:
        void drop(double now)
        {
            std::erase_if(mNotes, [now](const BodyFlash<Ref>& n) { return now - n.mAt > sIsNews || now < n.mAt; });
        }

        std::vector<BodyFlash<Ref>> mNotes;
    };

    /// One light has two messengers on a page: its own picture (the bolt that strikes, the relay of a spell that lasts)
    /// and the simulator's word. Whichever comes second within sSame seconds is not drawn. Each answers one of the other,
    /// so two fireballs in a second are two lights.
    template <class Ref>
    class FlashBook
    {
    public:
        static constexpr std::size_t sMax = 256;
        static constexpr double sSame = 2.0;

        /// `told`: by the simulator's word; otherwise by this page's own picture. True: draw it.
        bool draw(const Ref& body, const std::string& effect, bool told, double now)
        {
            std::erase_if(mDrawn, [now](const Drawn& d) { return now - d.mAt > sSame || now < d.mAt; });
            const auto other = std::find_if(mDrawn.begin(), mDrawn.end(),
                [&](const Drawn& d) { return d.mTold != told && d.mBody == body && d.mEffect == effect; });
            if (other != mDrawn.end())
            {
                mDrawn.erase(other);
                return false;
            }
            if (mDrawn.size() >= sMax)
                mDrawn.erase(mDrawn.begin());
            mDrawn.push_back({ body, effect, told, now });
            return true;
        }

    private:
        struct Drawn
        {
            Ref mBody;
            std::string mEffect;
            bool mTold;
            double mAt;
        };
        std::vector<Drawn> mDrawn;
    };
}

#endif
