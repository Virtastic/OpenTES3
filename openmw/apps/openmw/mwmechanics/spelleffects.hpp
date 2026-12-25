#ifndef GAME_MWMECHANICS_SPELLEFFECTS_H
#define GAME_MWMECHANICS_SPELLEFFECTS_H

#include <optional>

#include "activespells.hpp"

// These functions should probably be split up into separate Lua functions for each magic effect when magic is
// dehardcoded. That way ESM::MGEF could point to two Lua scripts for each effect. Needs discussion.

namespace MWWorld
{
    class Ptr;
}

namespace MWMechanics
{
    struct MagicApplicationResult
    {
        enum class Type
        {
            APPLIED,
            REMOVED,
            REFLECTED
        };
        Type mType;
        bool mShowHit;
        bool mShowHealth;
    };

    // Applies a tick of a single effect. Returns true if the effect should be removed immediately
    MagicApplicationResult applyMagicEffect(const MWWorld::Ptr& target, const MWWorld::Ptr& caster,
        ActiveSpells::ActiveSpellParams& spellParams, ESM::ActiveEffect& effect, float dt,
        bool playNonLoopingEffect = true);

    // Undoes permanent effects created by ESM::MagicEffect::AppliedOnce
    void onMagicEffectRemoved(
        const MWWorld::Ptr& target, ActiveSpells::ActiveSpellParams& spell, const ESM::ActiveEffect& effect);

    /// Finding 929: the items a Bound effect puts on; none for any other effect.
    std::vector<ESM::RefId> getBoundItems(const ESM::RefId& effectId);

    /// Finding 916: the size the owner's engine rolled for this effect of a worn item (mwmp/wornroll.hpp).
    std::optional<float> toldWornRoll(const MWWorld::Ptr& target, const ActiveSpells::ActiveSpellParams& spellParams,
        const ESM::ActiveEffect& effect);
    /// Takes off the effects of worn items whose size is not the told one; the next update puts them on with it.
    void applyWornRolls(const MWWorld::Ptr& target);
}

#endif
