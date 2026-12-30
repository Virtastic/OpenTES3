#include "spelleffects.hpp"

#include <cstdlib>

// Unconditional: the native sim peer needs MWMP::isAvatarUnharmed (OT3-294); the other MWMP
// uses below stay inside their __EMSCRIPTEN__ blocks.
#include "../mwmp/ownbar.hpp"
#include "../mwmp/playersides.hpp"
#include "../mwmp/puppets.hpp"
#include "../mwmp/steadyroll.hpp"
#include "../mwmp/teleportwait.hpp"
#include "threat.hpp" // OT3-1077: the sim peer's threat table

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#include <algorithm>
#include <array>

#include <components/esm3/loadcrea.hpp>
#include <components/esm3/loadench.hpp>
#include <components/esm3/loadmgef.hpp>
#include <components/esm3/loadstat.hpp>
#include <components/misc/resourcehelpers.hpp>
#include <components/misc/rng.hpp>
#include <components/settings/values.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/soundmanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwmechanics/aifollow.hpp"
#include "../mwmechanics/npcstats.hpp"
#include "../mwmechanics/spellresistance.hpp"
#include "../mwmechanics/spellutil.hpp"
#include "../mwmechanics/summoning.hpp"

#include "../mwrender/animation.hpp"

#include "../mwworld/actionequip.hpp"
#include "../mwworld/actionteleport.hpp"
#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/inventorystore.hpp"
#include "../mwworld/player.hpp"
#include "../mwworld/worldmodel.hpp"

namespace
{
    enum Stats
    {
        Health = 0,
        Magicka = 1,
        Fatigue = 2
    };

    float roll(const ESM::ActiveEffect& effect)
    {
        if (effect.mMinMagnitude == effect.mMaxMagnitude)
            return effect.mMinMagnitude;
        auto& prng = MWBase::Environment::get().getWorld()->getPrng();
        return effect.mMinMagnitude
            + Misc::Rng::rollDice(static_cast<int>(effect.mMaxMagnitude - effect.mMinMagnitude + 1), prng);
    }

    // The effects whose sum over their frames stays on a character when they are over (health, magicka and fatigue have
    // the bar channel between a player's two engines).
    bool staysOnTheSheet(const ESM::ActiveEffect& effect)
    {
        return effect.mEffectId == ESM::MagicEffect::DamageAttribute || effect.mEffectId == ESM::MagicEffect::DamageSkill
            || effect.mEffectId == ESM::MagicEffect::RestoreAttribute
            || effect.mEffectId == ESM::MagicEffect::RestoreSkill;
    }

    // Finding 1131: a disease of a player is on two engines, the owner's and the sim peer's. Each rolled its own drain,
    // and again at every login; the character and the disease make the roll now. Nobody else's roll changes: outside a
    // multiplayer session the player has no key, and an NPC never has one.
    float rollFor(const MWWorld::Ptr& target, const MWMechanics::ActiveSpells::ActiveSpellParams& spellParams,
        const ESM::ActiveEffect& effect, const ESM::MagicEffect& magicEffect)
    {
        if (effect.mMinMagnitude != effect.mMaxMagnitude && spellParams.hasFlag(ESM::ActiveSpells::Flag_SpellStore)
            && (magicEffect.mData.mFlags & ESM::MagicEffect::AppliedOnce))
        {
            const std::string character
                = MWMP::characterOf(target.getCellRef().getRefNum(), target == MWMechanics::getPlayer());
            if (!character.empty())
                return MWMP::steadyRoll(character, spellParams.getSourceSpellId().toString(), effect.mEffectIndex,
                    effect.mMinMagnitude, effect.mMaxMagnitude);
        }
        if (const auto told = MWMechanics::toldWornRoll(target, spellParams, effect)) // finding 916
            return *told;
        if (effect.mMinMagnitude != effect.mMaxMagnitude && staysOnTheSheet(effect)) // finding 1520
        {
            const bool player
                = !MWMP::characterOf(target.getCellRef().getRefNum(), target == MWMechanics::getPlayer()).empty();
            if (MWMP::keepsRoll(player, (effect.mFlags & ESM::ActiveEffect::Flag_Applied) != 0, effect.mMagnitude))
                return effect.mMagnitude;
        }
        return roll(effect);
    }

    ESM::ActiveEffect::Flags modifyAiSetting(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect,
        ESM::RefId creatureEffect, MWMechanics::AiSetting setting, float magnitude)
    {
        if (target == MWMechanics::getPlayer() || (effect.mEffectId == creatureEffect) == target.getClass().isNpc())
            return ESM::ActiveEffect::Flag_Invalid;
        auto& creatureStats = target.getClass().getCreatureStats(target);
        auto stat = creatureStats.getAiSetting(setting);
        stat.setModifier(static_cast<int>(stat.getModifier() + magnitude));
        creatureStats.setAiSetting(setting, stat);
        return ESM::ActiveEffect::Flag_Applied;
    }

    bool isHeadless()
    {
        static const bool headless = std::getenv("OPENMW_HEADLESS") != nullptr;
        return headless;
    }

    // Findings 1786, 1787 (mwmp/ownbar.hpp): our own player, on a page, while the simulator rules the body.
    bool simulatorsBars(const MWWorld::Ptr& target)
    {
        return MWMP::isClient() && MWMP::peerRulesBody() && target == MWMechanics::getPlayer();
    }

    MWMP::OwnBar ownBar(const MWWorld::Ptr& target,
        const MWMechanics::ActiveSpells::ActiveSpellParams& spellParams, const ESM::ActiveEffect& effect)
    {
        return MWMP::ownBar(
            simulatorsBars(target), spellParams.hasFlag(ESM::ActiveSpells::Flag_Lua), effect.mDuration);
    }

    void adjustDynamicStat(const MWWorld::Ptr& target, int index, float magnitude, bool allowDecreaseBelowZero = false,
        bool allowIncreaseAboveModified = false)
    {
        auto& creatureStats = target.getClass().getCreatureStats(target);
        auto stat = creatureStats.getDynamic(index);
        float after = stat.getCurrent() + magnitude;
        if (simulatorsBars(target))
            after = MWMP::ownBarLeft(index, stat.getCurrent(), after);
        stat.setCurrent(after, allowDecreaseBelowZero, allowIncreaseAboveModified);
        creatureStats.setDynamic(index, stat);
    }

    // A blast that a script on both engines set off (Bloodmoon's rings, ExplodeSpell) meets the player's body on the
    // simulator as well.
    bool blastOfBoth(const MWWorld::Ptr& caster, const ESM::ActiveEffect& effect)
    {
        if (caster.isEmpty() || !(effect.mFlags & ESM::ActiveEffect::Flag_Ignore_Reflect)) // CastSpell::mScriptedSpell
            return false;
        const ESM::RefId& script = caster.getClass().getScript(caster);
        if (script.empty())
            return false;
        const MWMP::ScriptClass runs = MWMP::scriptClassOf(script.getRefIdString());
        return runs == MWMP::ScriptClass::Both || runs == MWMP::ScriptClass::World;
    }

    // Findings 1894, 2042: a page wears nobody's things while a simulator does. The body there has every Disintegrate that
    // the page has, an enemy's and a trap's, and the state of each piece comes back.
    bool wornElsewhere()
    {
        return MWMP::isClient() && MWMP::peerRulesBody();
    }

    // Findings 2040, 2041 (puppets.hpp MagicNews): on the simulator, for a player's body.
    bool tellsOwner(const MWWorld::Ptr& target)
    {
        return MWMP::isSimPeer() && MWMP::isAvatar(target.getCellRef().getRefNum());
    }

    // Of a weapon that casts when it strikes?
    bool castByAStrike(const MWMechanics::ActiveSpells::ActiveSpellParams& spellParams)
    {
        const ESM::RefId enchantment = spellParams.getEnchantment();
        if (enchantment.empty())
            return false;
        const ESM::Enchantment* record
            = MWBase::Environment::get().getESMStore()->get<ESM::Enchantment>().search(enchantment);
        return record != nullptr && record->mData.mType == ESM::Enchantment::WhenStrikes;
    }

    // OT3-3667 (mwmp/bodyflash.hpp): on the simulator, where nobody sees playEffects: said to the pages. Not of a spell a
    // script only mirrors here (it was rolled where it came from: Ignore_Resistances). A player's cast comes through Lua
    // (scripts/mp/combat.lua landSpell) and their page drew it at once; but not when it was thrown back (activespells.cpp).
    void tellFlash(const MWWorld::Ptr& target, const MWWorld::Ptr& caster,
        const MWMechanics::ActiveSpells::ActiveSpellParams& spellParams, const ESM::ActiveEffect& effect)
    {
        if (!MWMP::isSimPeer() || caster.isEmpty() || !target.getClass().isActor())
            return;
        const bool byLua = spellParams.hasFlag(ESM::ActiveSpells::Flag_Lua);
        if (byLua && (effect.mFlags & ESM::ActiveEffect::Flag_Ignore_Resistances))
            return;
        const bool strike = castByAStrike(spellParams);
        const bool thrownBack = (effect.mFlags & ESM::ActiveEffect::Flag_Ignore_Reflect)
            && (effect.mFlags & ESM::ActiveEffect::Flag_Ignore_SpellAbsorption);
        const MWMP::FlashKind kind = thrownBack ? MWMP::FlashKind::Back
            : strike                            ? MWMP::FlashKind::Strike
                                                : MWMP::FlashKind::Spell;
        MWMP::noteBodyFlash(target.getCellRef().getRefNum(), caster.getCellRef().getRefNum(), kind,
            byLua && kind == MWMP::FlashKind::Spell, effect.mEffectId.serializeText());
    }

    void noteTakenOff(const MWWorld::Ptr& target, const MWMechanics::ActiveSpells::ActiveSpellParams& params)
    {
        MWMP::noteAvatarMagic(target.getCellRef().getRefNum(),
            { params.getSourceSpellId().serializeText(), params.getActiveSpellId().serializeText(), -1, 0.f });
    }

    // Cure Poison and Cure Paralyzation take single effects; the instance goes when it has no other.
    void noteCured(const MWWorld::Ptr& target, const ESM::RefId& effectId)
    {
        if (!tellsOwner(target))
            return;
        for (const auto& params : target.getClass().getCreatureStats(target).getActiveSpells())
        {
            const auto& effects = params.getEffects();
            if (params.hasFlag(ESM::ActiveSpells::Flag_Temporary) && !effects.empty()
                && std::all_of(
                    effects.begin(), effects.end(), [&](const auto& effect) { return effect.mEffectId == effectId; }))
                noteTakenOff(target, params);
        }
    }

    void noteWorn(const MWWorld::Ptr& target, const MWWorld::Ptr& caster,
        const MWMechanics::ActiveSpells::ActiveSpellParams& spellParams, const ESM::ActiveEffect& effect)
    {
        if (effect.mDuration == 0.f && caster != target && tellsOwner(target))
            MWMP::noteAvatarMagic(target.getCellRef().getRefNum(),
                { spellParams.getSourceSpellId().serializeText(), spellParams.getActiveSpellId().serializeText(),
                    effect.mEffectIndex, effect.mMagnitude });
    }

    // Finding 1787: harm that is over in this frame, claimed as a script's loss is (statsextensions.cpp).
    void claimHarm(const MWWorld::Ptr& target, int index, float magnitude)
    {
        auto& creatureStats = target.getClass().getCreatureStats(target);
        auto stat = creatureStats.getDynamic(index);
        const float current = stat.getCurrent();
        if (current <= 0.f)
            return;
        const float shown = MWMP::claimOwnLoss(index, current, std::max(0.f, current - magnitude));
        if (shown == current)
            return;
        stat.setCurrent(shown);
        creatureStats.setDynamic(index, stat);
    }

    void modDynamicStat(const MWWorld::Ptr& target, int index, float magnitude)
    {
        auto& creatureStats = target.getClass().getCreatureStats(target);
        auto stat = creatureStats.getDynamic(index);
        float current = stat.getCurrent();
        stat.setBase(std::max(0.f, stat.getBase() + magnitude));
        const float after = current + magnitude;
        stat.setCurrent(simulatorsBars(target) ? MWMP::ownBarLeft(index, current, after) : after);
        creatureStats.setDynamic(index, stat);
    }

    void damageAttribute(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect, float magnitude)
    {
        auto& creatureStats = target.getClass().getCreatureStats(target);
        auto attribute = effect.getSkillOrAttribute();
        auto attr = creatureStats.getAttribute(attribute);
        if (effect.mEffectId == ESM::MagicEffect::DamageAttribute)
            magnitude = std::min(attr.getModified(), magnitude);
        attr.damage(magnitude);
        creatureStats.setAttribute(attribute, attr);
    }

    void restoreAttribute(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect, float magnitude)
    {
        auto& creatureStats = target.getClass().getCreatureStats(target);
        auto attribute = effect.getSkillOrAttribute();
        auto attr = creatureStats.getAttribute(attribute);
        attr.restore(magnitude);
        creatureStats.setAttribute(attribute, attr);
    }

    void fortifyAttribute(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect, float magnitude)
    {
        auto& creatureStats = target.getClass().getCreatureStats(target);
        auto attribute = effect.getSkillOrAttribute();
        auto attr = creatureStats.getAttribute(attribute);
        attr.setModifier(attr.getModifier() + magnitude);
        creatureStats.setAttribute(attribute, attr);
    }

    void damageSkill(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect, float magnitude)
    {
        auto& npcStats = target.getClass().getNpcStats(target);
        auto& skill = npcStats.getSkill(effect.getSkillOrAttribute());
        if (effect.mEffectId == ESM::MagicEffect::DamageSkill)
            magnitude = std::min(skill.getModified(), magnitude);
        skill.damage(magnitude);
    }

    void restoreSkill(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect, float magnitude)
    {
        auto& npcStats = target.getClass().getNpcStats(target);
        auto& skill = npcStats.getSkill(effect.getSkillOrAttribute());
        skill.restore(magnitude);
    }

    void fortifySkill(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect, float magnitude)
    {
        auto& npcStats = target.getClass().getNpcStats(target);
        auto& skill = npcStats.getSkill(effect.getSkillOrAttribute());
        skill.setModifier(skill.getModifier() + magnitude);
    }

    bool disintegrateSlot(const MWWorld::Ptr& ptr, int slot, float disintegrate)
    {
        MWWorld::InventoryStore& inv = ptr.getClass().getInventoryStore(ptr);
        MWWorld::ContainerStoreIterator item = inv.getSlot(slot);

        if (item != inv.end()
            && (item.getType() == MWWorld::ContainerStore::Type_Armor
                || item.getType() == MWWorld::ContainerStore::Type_Weapon))
        {
            if (!item->getClass().hasItemHealth(*item))
                return false;
            int charge = item->getClass().getItemHealth(*item);
            if (charge == 0)
                return false;

            // Store remainder of disintegrate amount (automatically subtracted if > 1)
            item->getCellRef().applyChargeRemainderToBeSubtracted(disintegrate - std::floor(disintegrate));

            charge = item->getClass().getItemHealth(*item);
            charge -= std::min(static_cast<int>(disintegrate), charge);
            item->getCellRef().setCharge(charge);

            if (charge == 0)
            {
                // Will unequip the broken item and try to find a replacement.
                // Finding 2787: not on a player's body on the simulator. It put on the spare from the pack, the spell went on
                // and ate that too, and the player lost both. The slot stays empty, as on the player's own page.
                if (!MWMechanics::isPlayerOrAvatar(ptr))
                    inv.autoEquip();
                else
                    inv.unequipItem(*item);
            }

            return true;
        }

        return false;
    }

    int getBoundItemSlot(const MWWorld::Ptr& boundPtr)
    {
        const auto [slots, _] = boundPtr.getClass().getEquipmentSlots(boundPtr);
        if (!slots.empty())
            return slots[0];
        return -1;
    }

    bool addBoundItem(const ESM::RefId& itemId, const MWWorld::Ptr& actor)
    {
        MWWorld::InventoryStore& store = actor.getClass().getInventoryStore(actor);
        MWWorld::Ptr boundPtr = *store.MWWorld::ContainerStore::add(itemId, 1);

        int slot = getBoundItemSlot(boundPtr);
        auto prevItem = slot >= 0 ? store.getSlot(slot) : store.end();

        MWWorld::ActionEquip action(boundPtr);
        action.execute(actor);

        MWWorld::Ptr newItem;
        auto it = slot >= 0 ? store.getSlot(slot) : store.end();
        // Equip can fail because beast races cannot equip boots/helmets
        if (it != store.end())
            newItem = *it;

        if (newItem.isEmpty() || boundPtr != newItem)
            return false;

        if (actor == MWMechanics::getPlayer())
        {
            MWWorld::Player& player = MWBase::Environment::get().getWorld()->getPlayer();

            // change draw state only if the item is in player's right hand
            if (slot == MWWorld::InventoryStore::Slot_CarriedRight)
                player.setDrawState(MWMechanics::DrawState::Weapon);

            if (prevItem != store.end())
                player.setPreviousItem(itemId, prevItem->getCellRef().getRefId());
        }

        return true;
    }

    void removeBoundItem(const ESM::RefId& itemId, const MWWorld::Ptr& actor)
    {
        MWWorld::InventoryStore& store = actor.getClass().getInventoryStore(actor);
        auto item = std::find_if(
            store.begin(), store.end(), [&](const auto& it) { return it.getCellRef().getRefId() == itemId; });
        if (item == store.end())
            return;
        int slot = getBoundItemSlot(*item);

        auto currentItem = store.getSlot(slot);

        bool wasEquipped = currentItem != store.end() && currentItem->getCellRef().getRefId() == itemId;

        if (wasEquipped)
            store.remove(*currentItem, 1);
        else
            store.remove(itemId, 1);

        if (actor != MWMechanics::getPlayer())
        {
            // Equip a replacement. Finding 2787: a player's body waits for what its owner's page puts on again.
            if (!wasEquipped || MWMechanics::isPlayerOrAvatar(actor))
                return;

            auto type = currentItem->getType();
            if (type != ESM::Weapon::sRecordId && type != ESM::Armor::sRecordId && type != ESM::Clothing::sRecordId)
                return;

            if (actor.getClass().getCreatureStats(actor).isDead())
                return;

            if (!actor.getClass().hasInventoryStore(actor))
                return;

            if (actor.getClass().isNpc() && actor.getClass().getNpcStats(actor).isWerewolf())
                return;

            actor.getClass().getInventoryStore(actor).autoEquip();

            return;
        }

        MWWorld::Player& player = MWBase::Environment::get().getWorld()->getPlayer();
        ESM::RefId prevItemId = player.getPreviousItem(itemId);
        player.erasePreviousItem(itemId);

        if (!prevItemId.empty() && wasEquipped)
        {
            // Find previous item (or its replacement) by id.
            // we should equip previous item only if expired bound item was equipped.
            MWWorld::Ptr prevItem = store.findReplacement(prevItemId);
            if (!prevItem.isEmpty())
            {
                MWWorld::ActionEquip action(prevItem);
                action.execute(actor);
            }
        }
    }

    bool isCorprusEffect(const MWMechanics::ActiveSpells::ActiveEffect& effect, bool harmfulOnly = false)
    {
        if (effect.mFlags & ESM::ActiveEffect::Flag_Applied && effect.mEffectId != ESM::MagicEffect::Corprus)
        {
            const auto* magicEffect
                = MWBase::Environment::get().getESMStore()->get<ESM::MagicEffect>().find(effect.mEffectId);
            if (magicEffect->mData.mFlags & ESM::MagicEffect::Flags::AppliedOnce
                && (!harmfulOnly || magicEffect->mData.mFlags & ESM::MagicEffect::Flags::Harmful))
                return true;
        }
        return false;
    }

    void absorbSpell(const MWMechanics::ActiveSpells::ActiveSpellParams& spellParams, const MWWorld::Ptr& caster,
        const MWWorld::Ptr& target)
    {
        const auto& esmStore = *MWBase::Environment::get().getESMStore();
        const ESM::Static* absorbStatic = esmStore.get<ESM::Static>().find(ESM::RefId::stringRefId("VFX_Absorb"));
        MWRender::Animation* animation = MWBase::Environment::get().getWorld()->getAnimation(target);
        if (animation && !absorbStatic->mModel.empty())
        {
            const VFS::Path::Normalized absorbStaticModel
                = Misc::ResourceHelpers::correctMeshPath(absorbStatic->mModel.getNormalized());
            animation->addEffect(absorbStaticModel.value(), ESM::MagicEffect::SpellAbsorption.getValue(), false);
        }
        // OT3-3607: online this is the simulator, where nobody sees it.
        MWMP::noteBodyFlash(target.getCellRef().getRefNum(),
            caster.isEmpty() ? ESM::RefNum{} : caster.getCellRef().getRefNum(), MWMP::FlashKind::Absorb, false, {});

        int spellCost = 0;
        if (const ESM::Spell* spell = esmStore.get<ESM::Spell>().search(spellParams.getSourceSpellId()))
        {
            spellCost = MWMechanics::calcSpellCost(*spell);
        }
        else
        {
            const ESM::Enchantment* enchantment = esmStore.get<ESM::Enchantment>().search(spellParams.getEnchantment());
            if (enchantment)
                spellCost = MWMechanics::getEffectiveEnchantmentCastCost(*enchantment, caster);
        }

        // Magicka is increased by the cost of the spell
        auto& stats = target.getClass().getCreatureStats(target);
        auto magicka = stats.getMagicka();
        magicka.setCurrent(magicka.getCurrent() + spellCost);
        stats.setMagicka(magicka);
    }

    MWMechanics::MagicApplicationResult::Type applyProtections(const MWWorld::Ptr& target, const MWWorld::Ptr& caster,
        const MWMechanics::ActiveSpells::ActiveSpellParams& spellParams, ESM::ActiveEffect& effect,
        const ESM::MagicEffect* magicEffect)
    {
        auto& stats = target.getClass().getCreatureStats(target);
        auto& magnitudes = stats.getMagicEffects();
        const bool isHarmful = magicEffect->mData.mFlags & ESM::MagicEffect::Harmful;
        // Finding 962: NO HARM BETWEEN TWO PLAYERS' SIDES THAT MAY NOT FIGHT (sim peer; a duel, two
        // flagged players and the Arena may: mwmp/playersides.hpp). A blow is refused by the struck
        // body's script, but magic never asks it: the blast of an enchanted blade or of a summoned
        // creature's spell burned a friend for a frame, staggered them, and killed their summon or their
        // companion. Before Reflect and Spell Absorption: what may not land is not sent back either.
        // Finding 974: a stranger's Dispel and Levitate too, which the game does not flag as harmful.
        const bool takesAway
            = effect.mEffectId == ESM::MagicEffect::Dispel || effect.mEffectId == ESM::MagicEffect::Levitate;
        if (target != caster && !caster.isEmpty() && MWMechanics::magicRefused(caster, target, isHarmful, takesAway))
            return MWMechanics::MagicApplicationResult::Type::REMOVED;
        // Finding 972: nor does a summon's or companion's area spell hurt a peaceful bystander everybody shares.
        if (target != caster && isHarmful && MWMechanics::strayMagicSpares(caster, target))
            return MWMechanics::MagicApplicationResult::Type::REMOVED;
        // Apply reflect and spell absorption
        if (target != caster && spellParams.hasFlag(ESM::ActiveSpells::Flag_Temporary))
        {
            bool canReflect = !(magicEffect->mData.mFlags & ESM::MagicEffect::Unreflectable)
                && !(effect.mFlags & ESM::ActiveEffect::Flag_Ignore_Reflect)
                && magnitudes.getOrDefault(ESM::MagicEffect::Reflect).getMagnitude() > 0.f && !caster.isEmpty();
            bool canAbsorb = !(effect.mFlags & ESM::ActiveEffect::Flag_Ignore_SpellAbsorption)
                && magnitudes.getOrDefault(ESM::MagicEffect::SpellAbsorption).getMagnitude() > 0.f;
            if (canReflect || canAbsorb)
            {
                auto& prng = MWBase::Environment::get().getWorld()->getPrng();
                for (const auto& activeParam : stats.getActiveSpells())
                {
                    for (const auto& activeEffect : activeParam.getEffects())
                    {
                        if (!(activeEffect.mFlags & ESM::ActiveEffect::Flag_Applied))
                            continue;
                        if (activeEffect.mEffectId == ESM::MagicEffect::Reflect)
                        {
                            if (canReflect && Misc::Rng::roll0to99(prng) < activeEffect.mMagnitude)
                            {
                                return MWMechanics::MagicApplicationResult::Type::REFLECTED;
                            }
                        }
                        else if (activeEffect.mEffectId == ESM::MagicEffect::SpellAbsorption)
                        {
                            if (canAbsorb && Misc::Rng::roll0to99(prng) < activeEffect.mMagnitude)
                            {
                                absorbSpell(spellParams, caster, target);
                                return MWMechanics::MagicApplicationResult::Type::REMOVED;
                            }
                        }
                    }
                }
            }
        }
        // Notify the target actor they've been hit
        if (target.getClass().isActor() && target != caster && !caster.isEmpty() && isHarmful)
            target.getClass().onHit(target, {}, {}, caster, true, MWMechanics::DamageSourceType::Magical);
        // Apply resistances
        if (!(effect.mFlags & ESM::ActiveEffect::Flag_Ignore_Resistances))
        {
            const ESM::Spell* spell
                = spellParams.hasFlag(ESM::ActiveSpells::Flag_Temporary) ? spellParams.getSpell() : nullptr;
            float magnitudeMult
                = MWMechanics::getEffectMultiplier(effect.mEffectId, target, caster, spell, &magnitudes);
            if (magnitudeMult == 0)
            {
                // Fully resisted, show message
                if (target == MWMechanics::getPlayer())
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicPCResisted}");
                else if (caster == MWMechanics::getPlayer())
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicTargetResisted}");
                else if (MWMP::isSimPeer() && target != caster && !caster.isEmpty())
                    MWMP::noteResisted(target.getCellRef().getRefNum(), caster.getCellRef().getRefNum()); // finding 1373
                return MWMechanics::MagicApplicationResult::Type::REMOVED;
            }
            else if (!(magicEffect->mData.mFlags & ESM::MagicEffect::NoMagnitude))
            {
                effect.mMinMagnitude *= magnitudeMult;
                effect.mMaxMagnitude *= magnitudeMult;
            }
        }
        return MWMechanics::MagicApplicationResult::Type::APPLIED;
    }

    // Finding 973 (sim peer): HARM ENDS WITH THE PERMISSION TO DO IT. applyProtections asks once, when an
    // effect lands. A poison put on somebody, or on their summon or companion, in a duel went on after the
    // duel was over, and killed. Asked again at every tick. The caster may be gone by then: logging out ends a duel.
    bool harmOutlivedItsFight(const MWWorld::Ptr& target, const MWMechanics::ActiveSpells::ActiveSpellParams& spellParams,
        const ESM::ActiveEffect& effect)
    {
        if (!MWMP::isSimPeer() || !(effect.mFlags & ESM::ActiveEffect::Flag_Applied)
            || !spellParams.hasFlag(ESM::ActiveSpells::Flag_Temporary) || target.isEmpty()
            || !target.getClass().isActor() || spellParams.getCaster() == target.getCellRef().getRefNum())
            return false;
        const auto* record
            = MWBase::Environment::get().getESMStore()->get<ESM::MagicEffect>().search(effect.mEffectId);
        if (record == nullptr || !(record->mData.mFlags & ESM::MagicEffect::Harmful))
            return false;
        int side = MWMP::avatarPlayerOnce(spellParams.getCaster());
        if (side <= 0)
        {
            const MWWorld::Ptr caster = MWBase::Environment::get().getWorldModel()->getPtr(spellParams.getCaster());
            if (caster.isEmpty())
                return false;
            side = MWMechanics::playerSide(caster);
        }
        const int targetSide = side > 0 ? MWMechanics::playerSide(target) : 0;
        return !MWMP::playerSidesMayFight(side, targetSide, MWMP::pvpPairAllowed(side, targetSide));
    }

    const std::unordered_map<ESM::RefId, std::string_view>& getBoundItemsMap()
    {
        static const std::unordered_map<ESM::RefId, std::string_view> sBoundItemsMap{
            { ESM::MagicEffect::BoundBattleAxe, "sMagicBoundBattleAxeID" },
            { ESM::MagicEffect::BoundBoots, "sMagicBoundBootsID" },
            { ESM::MagicEffect::BoundCuirass, "sMagicBoundCuirassID" },
            { ESM::MagicEffect::BoundDagger, "sMagicBoundDaggerID" },
            { ESM::MagicEffect::BoundHelm, "sMagicBoundHelmID" },
            { ESM::MagicEffect::BoundLongbow, "sMagicBoundLongbowID" },
            { ESM::MagicEffect::BoundLongsword, "sMagicBoundLongswordID" },
            { ESM::MagicEffect::BoundMace, "sMagicBoundMaceID" },
            { ESM::MagicEffect::BoundShield, "sMagicBoundShieldID" },
            { ESM::MagicEffect::BoundSpear, "sMagicBoundSpearID" },
        };
        return sBoundItemsMap;
    }

    using SpellsPurge = void (MWMechanics::Spells::*)();
    void purgePermanent(const MWWorld::Ptr& target, SpellsPurge method, ESM::Spell::SpellType type)
    {
        MWMechanics::CreatureStats& stats = target.getClass().getCreatureStats(target);
        (stats.getSpells().*method)();
        stats.getActiveSpells().purge(
            [type](const MWMechanics::ActiveSpells::ActiveSpellParams& params) {
                if (params.hasFlag(ESM::ActiveSpells::Flag_SpellStore))
                {
                    const ESM::Spell* spell = params.getSpell();
                    return spell && spell->mData.mType == type;
                }
                return false;
            },
            target);
    }
}

namespace MWMechanics
{
    namespace
    {
        ESM::ActiveEffect::Flags applyActorMagicEffect(const MWWorld::Ptr& target, const MWWorld::Ptr& caster,
            const ActiveSpells::ActiveSpellParams& spellParams, ESM::ActiveEffect& effect, bool& receivedMagicDamage,
            bool& affectedHealth, bool& recalculateMagicka)
        {
            const auto world = MWBase::Environment::get().getWorld();
            // OT3-294: a downed or revive-protected avatar on the sim peer takes no harm either.
            const bool godmode = (target == getPlayer() && world->getGodModeState())
                || MWMP::isAvatarUnharmed(target.getCellRef().getRefNum());
            if (effect.mEffectId == ESM::MagicEffect::CureCommonDisease)
                purgePermanent(target, &Spells::purgeCommonDisease, ESM::Spell::ST_Disease);
            else if (effect.mEffectId == ESM::MagicEffect::CureBlightDisease)
                purgePermanent(target, &Spells::purgeBlightDisease, ESM::Spell::ST_Blight);
            else if (effect.mEffectId == ESM::MagicEffect::RemoveCurse)
                purgePermanent(target, &Spells::purgeCurses, ESM::Spell::ST_Curse);
            else if (effect.mEffectId == ESM::MagicEffect::CureCorprusDisease)
                target.getClass().getCreatureStats(target).getActiveSpells().purgeEffect(
                    target, ESM::MagicEffect::Corprus);
            else if (effect.mEffectId == ESM::MagicEffect::CurePoison)
            {
                noteCured(target, ESM::MagicEffect::Poison);
                target.getClass().getCreatureStats(target).getActiveSpells().purgeEffect(
                    target, ESM::MagicEffect::Poison);
            }
            else if (effect.mEffectId == ESM::MagicEffect::CureParalyzation)
            {
                noteCured(target, ESM::MagicEffect::Paralyze);
                target.getClass().getCreatureStats(target).getActiveSpells().purgeEffect(
                    target, ESM::MagicEffect::Paralyze);
            }
            else if (effect.mEffectId == ESM::MagicEffect::Dispel)
                // Dispel removes entire spells at once
                target.getClass().getCreatureStats(target).getActiveSpells().purge(
                    [magnitude = effect.mMagnitude, target](const ActiveSpells::ActiveSpellParams& params) {
                        if (params.hasFlag(ESM::ActiveSpells::Flag_Temporary))
                        {
                            const ESM::Spell* spell = params.getSpell();
                            if (spell && spell->mData.mType == ESM::Spell::ST_Spell)
                            {
                                auto& prng = MWBase::Environment::get().getWorld()->getPrng();
                                const bool off = Misc::Rng::roll0to99(prng) < magnitude;
                                if (off && tellsOwner(target))
                                    noteTakenOff(target, params);
                                return off;
                            }
                        }
                        return false;
                    },
                    target);
            else if (effect.mEffectId == ESM::MagicEffect::AlmsiviIntervention
                || effect.mEffectId == ESM::MagicEffect::DivineIntervention)
            {
                if (target != getPlayer())
                    return ESM::ActiveEffect::Flag_Invalid;
                else if (world->isTeleportingEnabled())
                {
                    std::string_view marker
                        = (effect.mEffectId == ESM::MagicEffect::DivineIntervention) ? "divinemarker" : "templemarker";
                    world->teleportToClosestMarker(target, ESM::RefId::stringRefId(marker));
                    if (!caster.isEmpty())
                    {
                        MWMP::noteSelfTeleportLight(); // OT3-2696: the others see it too
                        MWRender::Animation* anim = world->getAnimation(caster);
                        anim->removeEffect(effect.mEffectId.getRefIdString());
                        const ESM::Static* fx
                            = world->getStore().get<ESM::Static>().search(ESM::RefId::stringRefId("VFX_Summon_end"));
                        if (fx != nullptr)
                        {
                            const VFS::Path::Normalized fxModel
                                = Misc::ResourceHelpers::correctMeshPath(fx->mModel.getNormalized());
                            anim->addEffect(fxModel.value(), "");
                        }
                    }
                }
                else if (caster == getPlayer())
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sTeleportDisabled}");
            }
            else if (effect.mEffectId == ESM::MagicEffect::Mark)
            {
                // MP (Phase 2): on a HEADLESS peer any NPC may carry a mark — the slot moved
                // off the Player singleton, so a peer-driven avatar's Mark works like the
                // real player's. Everywhere else the vanilla player-only rule holds
                // byte-for-byte (a scripted Mark on an NPC stays Flag_Invalid in SP).
                if (target != getPlayer() && !(isHeadless() && target.getClass().isNpc()))
                    return ESM::ActiveEffect::Flag_Invalid;
                else if (world->isTeleportingEnabled())
                    target.getClass().getNpcStats(target).setMarkedPosition(
                        target.getCell()->getCell()->getId(), target.getRefData().getPosition());
                else if (caster == getPlayer())
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sTeleportDisabled}");
            }
            else if (effect.mEffectId == ESM::MagicEffect::Recall)
            {
                if (target != getPlayer() && !(isHeadless() && target.getClass().isNpc()))
                    return ESM::ActiveEffect::Flag_Invalid;
                else if (world->isTeleportingEnabled())
                {
                    const MWMechanics::NpcStats& stats = target.getClass().getNpcStats(target);
                    if (!stats.getMarkedCell().empty())
                    {
                        MWWorld::ActionTeleport action(stats.getMarkedCell(), stats.getMarkedPosition(), false);
                        action.execute(target);
                        if (!caster.isEmpty())
                        {
                            MWRender::Animation* anim = world->getAnimation(caster);
                            anim->removeEffect(effect.mEffectId.getRefIdString());
                        }
                    }
                }
                else if (caster == getPlayer())
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sTeleportDisabled}");
            }
            else if (effect.mEffectId == ESM::MagicEffect::CommandCreature
                || effect.mEffectId == ESM::MagicEffect::CommandHumanoid)
            {
                if (caster.isEmpty() || !caster.getClass().isActor() || MWMechanics::isPlayerOrAvatar(target)
                    || (effect.mEffectId == ESM::MagicEffect::CommandCreature) == target.getClass().isNpc())
                    return ESM::ActiveEffect::Flag_Invalid;
                else if (effect.mMagnitude >= target.getClass().getCreatureStats(target).getLevel())
                {
                    MWMechanics::AiFollow package(caster, true);
                    target.getClass().getCreatureStats(target).getAiSequence().stack(package, target);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::ExtraSpell)
            {
                if (!target.getClass().hasInventoryStore(target))
                    return ESM::ActiveEffect::Flag_Invalid;
                if (!isPlayerOrAvatar(target)) // finding 2787
                {
                    auto& store = target.getClass().getInventoryStore(target);
                    for (int slot = 0; slot < MWWorld::InventoryStore::Slots; ++slot)
                    {
                        // Unequip everything except weapons, torches, and pants
                        switch (slot)
                        {
                            case MWWorld::InventoryStore::Slot_Ammunition:
                            case MWWorld::InventoryStore::Slot_CarriedRight:
                            case MWWorld::InventoryStore::Slot_Pants:
                                continue;
                            case MWWorld::InventoryStore::Slot_CarriedLeft:
                            {
                                auto carried = store.getSlot(slot);
                                if (carried == store.end() || carried.getType() != MWWorld::ContainerStore::Type_Armor)
                                    continue;
                                [[fallthrough]];
                            }
                            default:
                                store.unequipSlot(slot);
                        }
                    }
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::TurnUndead)
            {
                if (target.getClass().isNpc()
                    || target.get<ESM::Creature>()->mBase->mData.mType != ESM::Creature::Undead)
                    return ESM::ActiveEffect::Flag_Invalid;
                else
                {
                    auto& creatureStats = target.getClass().getCreatureStats(target);
                    Stat<int> stat = creatureStats.getAiSetting(AiSetting::Flee);
                    stat.setModifier(static_cast<int>(stat.getModifier() + effect.mMagnitude));
                    creatureStats.setAiSetting(AiSetting::Flee, stat);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::FrenzyCreature
                || effect.mEffectId == ESM::MagicEffect::FrenzyHumanoid)
                return modifyAiSetting(
                    target, effect, ESM::MagicEffect::FrenzyCreature, AiSetting::Fight, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::CalmCreature
                || effect.mEffectId == ESM::MagicEffect::CalmHumanoid)
            {
                ESM::ActiveEffect::Flags applied = modifyAiSetting(
                    target, effect, ESM::MagicEffect::CalmCreature, AiSetting::Fight, -effect.mMagnitude);
                if (applied != ESM::ActiveEffect::Flag_Applied)
                    return applied;
                if (effect.mMagnitude > 0)
                {
                    auto& creatureStats = target.getClass().getCreatureStats(target);
                    creatureStats.getAiSequence().stopCombat();
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DemoralizeCreature
                || effect.mEffectId == ESM::MagicEffect::DemoralizeHumanoid)
                return modifyAiSetting(
                    target, effect, ESM::MagicEffect::DemoralizeCreature, AiSetting::Flee, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::RallyCreature
                || effect.mEffectId == ESM::MagicEffect::RallyHumanoid)
                return modifyAiSetting(
                    target, effect, ESM::MagicEffect::RallyCreature, AiSetting::Flee, -effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::Charm)
            {
                if (!target.getClass().isNpc())
                    return ESM::ActiveEffect::Flag_Invalid;
            }
            else if (effect.mEffectId == ESM::MagicEffect::Sound)
            {
                if (target == getPlayer())
                {
                    const auto& magnitudes = target.getClass().getCreatureStats(target).getMagicEffects();
                    float volume = std::clamp(
                        (magnitudes.getOrDefault(effect.mEffectId).getModifier() + effect.mMagnitude) / 100.f, 0.f,
                        1.f);
                    MWBase::Environment::get().getSoundManager()->playSound3D(target,
                        ESM::RefId::stringRefId("magic sound"), volume, 1.f, MWSound::Type::Sfx,
                        MWSound::PlayMode::LoopNoEnv);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::SummonScamp
                || effect.mEffectId == ESM::MagicEffect::SummonClannfear
                || effect.mEffectId == ESM::MagicEffect::SummonDaedroth
                || effect.mEffectId == ESM::MagicEffect::SummonDremora
                || effect.mEffectId == ESM::MagicEffect::SummonAncestralGhost
                || effect.mEffectId == ESM::MagicEffect::SummonSkeletalMinion
                || effect.mEffectId == ESM::MagicEffect::SummonBonewalker
                || effect.mEffectId == ESM::MagicEffect::SummonGreaterBonewalker
                || effect.mEffectId == ESM::MagicEffect::SummonBonelord
                || effect.mEffectId == ESM::MagicEffect::SummonWingedTwilight
                || effect.mEffectId == ESM::MagicEffect::SummonHunger
                || effect.mEffectId == ESM::MagicEffect::SummonGoldenSaint
                || effect.mEffectId == ESM::MagicEffect::SummonFlameAtronach
                || effect.mEffectId == ESM::MagicEffect::SummonFrostAtronach
                || effect.mEffectId == ESM::MagicEffect::SummonStormAtronach
                || effect.mEffectId == ESM::MagicEffect::SummonCenturionSphere
                || effect.mEffectId == ESM::MagicEffect::SummonFabricant
                || effect.mEffectId == ESM::MagicEffect::SummonWolf || effect.mEffectId == ESM::MagicEffect::SummonBear
                || effect.mEffectId == ESM::MagicEffect::SummonBonewolf
                || effect.mEffectId == ESM::MagicEffect::SummonCreature04
                || effect.mEffectId == ESM::MagicEffect::SummonCreature05)
            {
                if (!target.isInCell())
                    return ESM::ActiveEffect::Flag_Invalid;
                // Multiplayer: while a peer holds this cell the player's summon is spawned on
                // the peer beside the avatar (the effect travels there); a local copy would be
                // a second creature that fights nothing. The effect stays active with no
                // creature of its own here, exactly as a failed summon does.
#ifdef __EMSCRIPTEN__
                // Client-only by construction: the native build is the sim peer, which is the
                // holder and never suppresses its own summons.
                if (target == MWMechanics::getPlayer() && !MWMP::localSummonsEnabled())
                    effect.mArg = ESM::RefNum();
                else
#endif
                    effect.mArg = summonCreature(effect.mEffectId, target);
            }
            else if (effect.mEffectId == ESM::MagicEffect::BoundGloves)
            {
                if (!target.getClass().hasInventoryStore(target))
                    return ESM::ActiveEffect::Flag_Invalid;
                addBoundItem(ESM::RefId::stringRefId(world->getStore()
                                                         .get<ESM::GameSetting>()
                                                         .find("sMagicBoundRightGauntletID")
                                                         ->mValue.getString()),
                    target);
                addBoundItem(ESM::RefId::stringRefId(world->getStore()
                                                         .get<ESM::GameSetting>()
                                                         .find("sMagicBoundLeftGauntletID")
                                                         ->mValue.getString()),
                    target);
            }
            else if (effect.mEffectId == ESM::MagicEffect::BoundDagger
                || effect.mEffectId == ESM::MagicEffect::BoundLongsword
                || effect.mEffectId == ESM::MagicEffect::BoundMace
                || effect.mEffectId == ESM::MagicEffect::BoundBattleAxe
                || effect.mEffectId == ESM::MagicEffect::BoundSpear
                || effect.mEffectId == ESM::MagicEffect::BoundLongbow
                || effect.mEffectId == ESM::MagicEffect::BoundCuirass || effect.mEffectId == ESM::MagicEffect::BoundHelm
                || effect.mEffectId == ESM::MagicEffect::BoundBoots
                || effect.mEffectId == ESM::MagicEffect::BoundShield)
            {
                if (!target.getClass().hasInventoryStore(target))
                    return ESM::ActiveEffect::Flag_Invalid;
                std::string_view item = getBoundItemsMap().at(effect.mEffectId);
                const MWWorld::Store<ESM::GameSetting>& gmst = world->getStore().get<ESM::GameSetting>();
                const ESM::RefId itemId = ESM::RefId::stringRefId(gmst.find(item)->mValue.getString());
                if (!addBoundItem(itemId, target))
                    effect.mTimeLeft = 0.f;
            }
            else if (effect.mEffectId == ESM::MagicEffect::FireDamage
                || effect.mEffectId == ESM::MagicEffect::ShockDamage
                || effect.mEffectId == ESM::MagicEffect::FrostDamage
                || effect.mEffectId == ESM::MagicEffect::DamageHealth || effect.mEffectId == ESM::MagicEffect::Poison
                || effect.mEffectId == ESM::MagicEffect::DamageMagicka
                || effect.mEffectId == ESM::MagicEffect::DamageFatigue)
            {
                if (!godmode)
                {
                    auto targetStat = Stats::Health;
                    if (effect.mEffectId == ESM::MagicEffect::DamageMagicka)
                        targetStat = Stats::Magicka;
                    else if (effect.mEffectId == ESM::MagicEffect::DamageFatigue)
                        targetStat = Stats::Fatigue;
#ifdef __EMSCRIPTEN__
                    // MULTIPLAYER: this actor's damage may not be ours to apply.
                    //
                    // A puppet is simulated by a remote peer; anything we do to it here is a
                    // guess the owner will overwrite on its next stats push, which is exactly
                    // what made spell damage appear for an instant and revert. Melee already
                    // avoids this because the engine hands damage application to Lua (the `Hit`
                    // event) and scripts/mp/puppet.lua cancels it — magic is applied right here
                    // in C++ with no seam to cancel through, so this IS the seam. Record the
                    // effect for scripts/mp to forward to the owner, and apply nothing.
                    //
                    // Guarded, and the desktop path is left byte-for-byte intact per
                    // WASM_ADAPTATIONS.md. The registry is empty in singleplayer, so isPuppet is
                    // a hash lookup against an empty set.
                    if (MWMP::isPuppet(target.getCellRef().getRefNum()))
                    {
                        // THE WEARER'S OWN CONSTANT-EFFECT GEAR IS NOT A HIT, PER TICK EITHER. This
                        // branch is "unreachable for puppets" only when the effect was first applied
                        // after the actor became one. An NPC's gear is applied natively on the frame
                        // it loads, before scripts/mp marks it a puppet; that stamps Flag_Remove, the
                        // whole-seam test in applyMagicEffect then steps aside for good, and a
                        // constant Damage effect lands here every frame. Patch for Purists makes the
                        // slave bracer exactly that (Damage Magicka 3, constant): seven slaves sent
                        // 350 CombatSpellHit a second and the player was disconnected for flooding
                        // (live 2026-11-19). Nobody cast it; the owner's copy wears it too.
                        if (!spellParams.hasFlag(ESM::ActiveSpells::Flag_Equipment))
                            MWMP::recordMagicHit({ target.getCellRef().getRefNum(),
                                caster.isEmpty() ? ESM::RefNum{} : caster.getCellRef().getRefNum(),
                                effect.mEffectId.serializeText(),
                                spellParams.getSourceSpellId().serializeText(), effect.mMagnitude,
                                targetStat == Stats::Health ? 0 : (targetStat == Stats::Magicka ? 1 : 2) });
                    }
                    else
#endif
                    // Damage "Dynamic" abilities reduce the base value
                    if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                        modDynamicStat(target, targetStat, -effect.mMagnitude);
                    else
                    {
                        MWMP::OwnBar own = ownBar(target, spellParams, effect);
                        if (own == MWMP::OwnBar::Claim && blastOfBoth(caster, effect))
                            own = MWMP::OwnBar::Reported;
                        // Magicka: what goes here is claimed as a spend already (identity.lua).
                        if (own == MWMP::OwnBar::Claim && targetStat != Stats::Magicka)
                            claimHarm(target, targetStat, effect.mMagnitude);
                        else if (own != MWMP::OwnBar::Reported)
                            adjustDynamicStat(target, targetStat, -effect.mMagnitude,
                                targetStat == Stats::Fatigue && Settings::game().mUncappedDamageFatigue);
                        if (targetStat == Stats::Health)
                            receivedMagicDamage = affectedHealth = true;
                    }
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DamageAttribute)
            {
                if (!godmode)
                {
                    damageAttribute(target, effect, effect.mMagnitude);
                    noteWorn(target, caster, spellParams, effect);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DamageSkill)
            {
                if (!godmode && target.getClass().isNpc())
                {
                    // Damage Skill abilities reduce base skill :todd:
                    if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    {
                        auto& npcStats = target.getClass().getNpcStats(target);
                        SkillValue& skill = npcStats.getSkill(effect.getSkillOrAttribute());
                        // Damage Skill abilities reduce base skill :todd:
                        skill.setBase(std::max(skill.getBase() - effect.mMagnitude, 0.f));
                    }
                    else
                    {
                        damageSkill(target, effect, effect.mMagnitude);
                        noteWorn(target, caster, spellParams, effect);
                    }
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::RestoreAttribute)
                restoreAttribute(target, effect, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::RestoreSkill)
            {
                if (target.getClass().isNpc())
                    restoreSkill(target, effect, effect.mMagnitude);
            }
            else if (effect.mEffectId == ESM::MagicEffect::RestoreHealth
                || effect.mEffectId == ESM::MagicEffect::RestoreMagicka
                || effect.mEffectId == ESM::MagicEffect::RestoreFatigue)
            {
                auto targetStat = effect.mEffectId == ESM::MagicEffect::RestoreMagicka
                    ? Stats::Magicka
                    : (effect.mEffectId == ESM::MagicEffect::RestoreFatigue ? Stats::Fatigue : Stats::Health);
#ifdef __EMSCRIPTEN__
                // MULTIPLAYER: healing a FRIEND'S puppet is theirs to apply, exactly like
                // damage (above). Applied here it would help for a frame and then revert on
                // the owner's next stats push -- a drop-in helper could not actually heal
                // anyone. Record it for scripts/mp to forward to the owner, marked beneficial
                // so it crosses the PvP veto, and apply nothing locally.
                if (MWMP::isPuppet(target.getCellRef().getRefNum()))
                {
                    MWMP::MagicHit hit{ target.getCellRef().getRefNum(),
                        caster.isEmpty() ? ESM::RefNum{} : caster.getCellRef().getRefNum(),
                        effect.mEffectId.serializeText(), spellParams.getSourceSpellId().serializeText(),
                        effect.mMagnitude, targetStat == Stats::Health ? 0 : (targetStat == Stats::Magicka ? 1 : 2) };
                    hit.mBeneficial = true;
                    // The wearer's own constant Restore gear, per tick: not a hit (see Damage above).
                    if (!spellParams.hasFlag(ESM::ActiveSpells::Flag_Equipment))
                        MWMP::recordMagicHit(hit);
                }
                else
#endif
                {
                    if (targetStat == Stats::Health)
                        affectedHealth = true;
                    adjustDynamicStat(target, targetStat, effect.mMagnitude);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::SunDamage)
            {
                //// isInCell shouldn't be needed, but updateActor called during game start
                if (!godmode && target.isInCell()
                    && (target.getCell()->isExterior() || target.getCell()->isQuasiExterior()))
                {
                    const float sunRisen = world->getSunPercentage();
                    static float fMagicSunBlockedMult
                        = world->getStore().get<ESM::GameSetting>().find("fMagicSunBlockedMult")->mValue.getFloat();
                    // Finding 597: the sky on screen is this engine's own player's. The sim peer's is parked in
                    // one region and burns avatars in all of them, each under its own region's weather.
                    const float sunVisible = target == getPlayer()
                        ? world->getSunVisibility()
                        : world->getSunVisibilityIn(target.getCell()->getCell()->getRegion());
                    const float damageScale = std::clamp(
                        std::max(sunVisible * sunRisen, fMagicSunBlockedMult * sunRisen), 0.f, 1.f);
                    float damage = effect.mMagnitude * damageScale;
                    adjustDynamicStat(target, 0, -damage);
                    if (damage > 0.f)
                        receivedMagicDamage = affectedHealth = true;
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DrainHealth)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                else
                {
                    // Unlike Absorb and Damage effects Drain effects can bring stats below zero
                    adjustDynamicStat(target, Stats::Health, -effect.mMagnitude, true);
                    receivedMagicDamage = affectedHealth = true;
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DrainMagicka)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                else
                {
                    // Unlike Absorb and Damage effects Drain effects can bring stats below zero
                    adjustDynamicStat(target, Stats::Magicka, -effect.mMagnitude, true);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DrainFatigue)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                else
                {
                    // Unlike Absorb and Damage effects Drain effects can bring stats below zero
                    adjustDynamicStat(target, Stats::Fatigue, -effect.mMagnitude, true);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifyHealth)
            {
                if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    modDynamicStat(target, Stats::Health, effect.mMagnitude);
                else
                    adjustDynamicStat(target, Stats::Health, effect.mMagnitude, false, true);
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifyMagicka)
            {
                if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    modDynamicStat(target, Stats::Magicka, effect.mMagnitude);
                else
                    adjustDynamicStat(target, Stats::Magicka, effect.mMagnitude, false, true);
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifyFatigue)
            {
                if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    modDynamicStat(target, Stats::Fatigue, effect.mMagnitude);
                else
                    adjustDynamicStat(target, Stats::Fatigue, effect.mMagnitude, false, true);
            }
            else if (effect.mEffectId == ESM::MagicEffect::DrainAttribute)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                damageAttribute(target, effect, effect.mMagnitude);
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifyAttribute)
            {
                // Abilities affect base stats, but not for drain
                if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                {
                    auto& creatureStats = target.getClass().getCreatureStats(target);
                    auto attribute = effect.getSkillOrAttribute();
                    AttributeValue attr = creatureStats.getAttribute(attribute);
                    attr.setBase(attr.getBase() + effect.mMagnitude);
                    creatureStats.setAttribute(attribute, attr);
                }
                else
                    fortifyAttribute(target, effect, effect.mMagnitude);
            }
            else if (effect.mEffectId == ESM::MagicEffect::DrainSkill)
            {
                if (godmode || !target.getClass().isNpc())
                    return ESM::ActiveEffect::Flag_Remove;
                damageSkill(target, effect, effect.mMagnitude);
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifySkill)
            {
                if (target.getClass().isNpc())
                {
                    if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    {
                        // Abilities affect base stats, but not for drain
                        auto& npcStats = target.getClass().getNpcStats(target);
                        auto& skill = npcStats.getSkill(effect.getSkillOrAttribute());
                        skill.setBase(skill.getBase() + effect.mMagnitude);
                    }
                    else
                        fortifySkill(target, effect, effect.mMagnitude);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifyMaximumMagicka)
                recalculateMagicka = true;
            else if (effect.mEffectId == ESM::MagicEffect::AbsorbHealth)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                else
                {
                    if (ownBar(target, spellParams, effect) != MWMP::OwnBar::Reported) // finding 1786
                        adjustDynamicStat(target, Stats::Health, -effect.mMagnitude);
                    if (!caster.isEmpty())
                    {
                        adjustDynamicStat(caster, Stats::Health, effect.mMagnitude);
                    }
                    receivedMagicDamage = affectedHealth = true;
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::AbsorbMagicka)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                else
                {
                    if (ownBar(target, spellParams, effect) != MWMP::OwnBar::Reported) // finding 1786
                        adjustDynamicStat(target, Stats::Magicka, -effect.mMagnitude);
                    if (!caster.isEmpty())
                        adjustDynamicStat(caster, Stats::Magicka, effect.mMagnitude);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::AbsorbFatigue)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                else
                {
                    if (ownBar(target, spellParams, effect) != MWMP::OwnBar::Reported) // finding 1786
                        adjustDynamicStat(target, Stats::Fatigue, -effect.mMagnitude);
                    if (!caster.isEmpty())
                        adjustDynamicStat(caster, Stats::Fatigue, effect.mMagnitude);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::AbsorbAttribute)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                else
                {
                    damageAttribute(target, effect, effect.mMagnitude);
                    if (!caster.isEmpty())
                        fortifyAttribute(caster, effect, effect.mMagnitude);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::AbsorbSkill)
            {
                if (godmode)
                    return ESM::ActiveEffect::Flag_Remove;
                else
                {
                    if (target.getClass().isNpc())
                        damageSkill(target, effect, effect.mMagnitude);
                    if (!caster.isEmpty() && caster.getClass().isNpc())
                        fortifySkill(caster, effect, effect.mMagnitude);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DisintegrateArmor)
            {
                if (!target.getClass().hasInventoryStore(target))
                    return ESM::ActiveEffect::Flag_Invalid;
                if (!godmode && !wornElsewhere())
                {
                    static const std::array<int, 9> priorities{
                        MWWorld::InventoryStore::Slot_CarriedLeft,
                        MWWorld::InventoryStore::Slot_Cuirass,
                        MWWorld::InventoryStore::Slot_LeftPauldron,
                        MWWorld::InventoryStore::Slot_RightPauldron,
                        MWWorld::InventoryStore::Slot_LeftGauntlet,
                        MWWorld::InventoryStore::Slot_RightGauntlet,
                        MWWorld::InventoryStore::Slot_Helmet,
                        MWWorld::InventoryStore::Slot_Greaves,
                        MWWorld::InventoryStore::Slot_Boots,
                    };
                    for (const int priority : priorities)
                    {
                        if (disintegrateSlot(target, priority, effect.mMagnitude))
                            break;
                    }
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DisintegrateWeapon)
            {
                if (!target.getClass().hasInventoryStore(target))
                    return ESM::ActiveEffect::Flag_Invalid;
                if (!godmode && !wornElsewhere())
                    disintegrateSlot(target, MWWorld::InventoryStore::Slot_CarriedRight, effect.mMagnitude);
            }
            return ESM::ActiveEffect::Flag_Applied;
        }

        bool shouldRemoveEffect(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect)
        {
            if (effect.mFlags & ESM::ActiveEffect::Flag_Invalid)
                return true;
            const auto world = MWBase::Environment::get().getWorld();
            if (effect.mEffectId == ESM::MagicEffect::Levitate)
            {
                if (!world->isLevitationEnabled())
                {
                    if (target == getPlayer())
                        MWBase::Environment::get().getWindowManager()->messageBox("#{sLevitateDisabled}");
                    return true;
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::DivineIntervention
                || effect.mEffectId == ESM::MagicEffect::Recall
                || effect.mEffectId == ESM::MagicEffect::AlmsiviIntervention)
            {
                return effect.mFlags & ESM::ActiveEffect::Flag_Applied;
            }
            else if (effect.mEffectId == ESM::MagicEffect::WaterWalking)
            {
                if (target.getClass().isPureWaterCreature(target) && world->isSwimming(target))
                    return true;
                if (effect.mFlags & ESM::ActiveEffect::Flag_Applied)
                    return false;
                if (!world->isWaterWalkingCastableOnTarget(target))
                {
                    if (target == getPlayer())
                        MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicInvalidEffect}");
                    return true;
                }
            }
            return false;
        }

        void removeMagicEffect(
            const MWWorld::Ptr& target, ActiveSpells::ActiveSpellParams& spellParams, const ESM::ActiveEffect& effect)
        {
            const auto world = MWBase::Environment::get().getWorld();
            const auto worldModel = MWBase::Environment::get().getWorldModel();
            auto& magnitudes = target.getClass().getCreatureStats(target).getMagicEffects();
            if (effect.mEffectId == ESM::MagicEffect::CommandCreature
                || effect.mEffectId == ESM::MagicEffect::CommandHumanoid)
            {
                if (magnitudes.getOrDefault(effect.mEffectId).getMagnitude() <= 0.f)
                {
                    auto& seq = target.getClass().getCreatureStats(target).getAiSequence();
                    seq.erasePackageIf([&](const auto& package) {
                        return package->getTypeId() == MWMechanics::AiPackageTypeId::Follow
                            && static_cast<const MWMechanics::AiFollow*>(package.get())->isCommanded();
                    });
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::ExtraSpell)
            {
                if (magnitudes.getOrDefault(effect.mEffectId).getMagnitude() <= 0.f && !isPlayerOrAvatar(target))
                    target.getClass().getInventoryStore(target).autoEquip();
            }
            else if (effect.mEffectId == ESM::MagicEffect::TurnUndead)
            {
                auto& creatureStats = target.getClass().getCreatureStats(target);
                Stat<int> stat = creatureStats.getAiSetting(AiSetting::Flee);
                stat.setModifier(static_cast<int>(stat.getModifier() - effect.mMagnitude));
                creatureStats.setAiSetting(AiSetting::Flee, stat);
            }
            else if (effect.mEffectId == ESM::MagicEffect::FrenzyCreature
                || effect.mEffectId == ESM::MagicEffect::FrenzyHumanoid)
                modifyAiSetting(target, effect, ESM::MagicEffect::FrenzyCreature, AiSetting::Fight, -effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::CalmCreature
                || effect.mEffectId == ESM::MagicEffect::CalmHumanoid)
                modifyAiSetting(target, effect, ESM::MagicEffect::CalmCreature, AiSetting::Fight, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::DemoralizeCreature
                || effect.mEffectId == ESM::MagicEffect::DemoralizeHumanoid)
                modifyAiSetting(
                    target, effect, ESM::MagicEffect::DemoralizeCreature, AiSetting::Flee, -effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::NightEye)
            {
                const MWMechanics::EffectParam nightEye = magnitudes.getOrDefault(effect.mEffectId);
                if (nightEye.getMagnitude() < 0.f && nightEye.getBase() < 0)
                {
                    // The PCVisionBonus functions are different from every other magic effect function in that they
                    // clamp the value to [0, 1]. Morrowind.exe applies the same clamping to the night-eye effect, which
                    // can create situations where an effect is still active (i.e. shown in the menu) but the screen is
                    // no longer bright. Modifying the base value here should prevent that while preserving their
                    // function.
                    float delta = std::clamp(-nightEye.getMagnitude(), 0.f, -static_cast<float>(nightEye.getBase()));
                    magnitudes.modifyBase(effect.mEffectId, static_cast<int>(delta));
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::RallyCreature
                || effect.mEffectId == ESM::MagicEffect::RallyHumanoid)
                modifyAiSetting(target, effect, ESM::MagicEffect::RallyCreature, AiSetting::Flee, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::Sound)
            {
                if (magnitudes.getOrDefault(effect.mEffectId).getModifier() <= 0.f && target == getPlayer())
                    MWBase::Environment::get().getSoundManager()->stopSound3D(
                        target, ESM::RefId::stringRefId("magic sound"));
            }
            else if (effect.mEffectId == ESM::MagicEffect::SummonScamp
                || effect.mEffectId == ESM::MagicEffect::SummonClannfear
                || effect.mEffectId == ESM::MagicEffect::SummonDaedroth
                || effect.mEffectId == ESM::MagicEffect::SummonDremora
                || effect.mEffectId == ESM::MagicEffect::SummonAncestralGhost
                || effect.mEffectId == ESM::MagicEffect::SummonSkeletalMinion
                || effect.mEffectId == ESM::MagicEffect::SummonBonewalker
                || effect.mEffectId == ESM::MagicEffect::SummonGreaterBonewalker
                || effect.mEffectId == ESM::MagicEffect::SummonBonelord
                || effect.mEffectId == ESM::MagicEffect::SummonWingedTwilight
                || effect.mEffectId == ESM::MagicEffect::SummonHunger
                || effect.mEffectId == ESM::MagicEffect::SummonGoldenSaint
                || effect.mEffectId == ESM::MagicEffect::SummonFlameAtronach
                || effect.mEffectId == ESM::MagicEffect::SummonFrostAtronach
                || effect.mEffectId == ESM::MagicEffect::SummonStormAtronach
                || effect.mEffectId == ESM::MagicEffect::SummonCenturionSphere
                || effect.mEffectId == ESM::MagicEffect::SummonFabricant
                || effect.mEffectId == ESM::MagicEffect::SummonWolf || effect.mEffectId == ESM::MagicEffect::SummonBear
                || effect.mEffectId == ESM::MagicEffect::SummonBonewolf
                || effect.mEffectId == ESM::MagicEffect::SummonCreature04
                || effect.mEffectId == ESM::MagicEffect::SummonCreature05)
            {
                ESM::RefNum actor = effect.getActor();
                if (actor.isSet())
                    MWBase::Environment::get().getMechanicsManager()->cleanupSummonedCreature(actor);
                auto& summons = target.getClass().getCreatureStats(target).getSummonedCreatureMap();
                auto [begin, end] = summons.equal_range(effect.mEffectId);
                for (auto it = begin; it != end; ++it)
                {
                    if (it->second == actor)
                    {
                        summons.erase(it);
                        break;
                    }
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::BoundGloves)
            {
                removeBoundItem(ESM::RefId::stringRefId(world->getStore()
                                                            .get<ESM::GameSetting>()
                                                            .find("sMagicBoundRightGauntletID")
                                                            ->mValue.getString()),
                    target);
                removeBoundItem(ESM::RefId::stringRefId(world->getStore()
                                                            .get<ESM::GameSetting>()
                                                            .find("sMagicBoundLeftGauntletID")
                                                            ->mValue.getString()),
                    target);
            }
            else if (effect.mEffectId == ESM::MagicEffect::BoundDagger
                || effect.mEffectId == ESM::MagicEffect::BoundLongsword
                || effect.mEffectId == ESM::MagicEffect::BoundMace
                || effect.mEffectId == ESM::MagicEffect::BoundBattleAxe
                || effect.mEffectId == ESM::MagicEffect::BoundSpear
                || effect.mEffectId == ESM::MagicEffect::BoundLongbow
                || effect.mEffectId == ESM::MagicEffect::BoundCuirass || effect.mEffectId == ESM::MagicEffect::BoundHelm
                || effect.mEffectId == ESM::MagicEffect::BoundBoots
                || effect.mEffectId == ESM::MagicEffect::BoundShield)
            {
                std::string_view item = getBoundItemsMap().at(effect.mEffectId);
                removeBoundItem(
                    ESM::RefId::stringRefId(world->getStore().get<ESM::GameSetting>().find(item)->mValue.getString()),
                    target);
            }
            else if (effect.mEffectId == ESM::MagicEffect::DrainHealth)
                adjustDynamicStat(target, Stats::Health, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::DrainMagicka)
                adjustDynamicStat(target, Stats::Magicka, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::DrainFatigue)
                adjustDynamicStat(target, Stats::Fatigue, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::FortifyHealth)
            {
                if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    modDynamicStat(target, Stats::Health, -effect.mMagnitude);
                else
                    adjustDynamicStat(target, Stats::Health, -effect.mMagnitude, true);
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifyMagicka)
            {
                if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    modDynamicStat(target, Stats::Magicka, -effect.mMagnitude);
                else
                    adjustDynamicStat(target, Stats::Magicka, -effect.mMagnitude, true);
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifyFatigue)
            {
                if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    modDynamicStat(target, Stats::Fatigue, -effect.mMagnitude);
                else
                    adjustDynamicStat(target, Stats::Fatigue, -effect.mMagnitude, true);
            }
            else if (effect.mEffectId == ESM::MagicEffect::DrainAttribute)
                restoreAttribute(target, effect, effect.mMagnitude);
            else if (effect.mEffectId == ESM::MagicEffect::FortifyAttribute)
            {
                // Abilities affect base stats, but not for drain
                if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                {
                    auto& creatureStats = target.getClass().getCreatureStats(target);
                    auto attribute = effect.getSkillOrAttribute();
                    AttributeValue attr = creatureStats.getAttribute(attribute);
                    attr.setBase(attr.getBase() - effect.mMagnitude);
                    creatureStats.setAttribute(attribute, attr);
                }
                else
                    fortifyAttribute(target, effect, -effect.mMagnitude);
            }
            else if (effect.mEffectId == ESM::MagicEffect::DrainSkill)
            {
                if (target.getClass().isNpc())
                    restoreSkill(target, effect, effect.mMagnitude);
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifySkill)
            {
                if (target.getClass().isNpc())
                {
                    // Abilities affect base stats, but not for drain
                    if (spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues))
                    {
                        auto& npcStats = target.getClass().getNpcStats(target);
                        auto& skill = npcStats.getSkill(effect.getSkillOrAttribute());
                        skill.setBase(skill.getBase() - effect.mMagnitude);
                    }
                    else
                        fortifySkill(target, effect, -effect.mMagnitude);
                }
            }
            else if (effect.mEffectId == ESM::MagicEffect::FortifyMaximumMagicka)
                target.getClass().getCreatureStats(target).recalculateMagicka();
            else if (effect.mEffectId == ESM::MagicEffect::AbsorbAttribute)
            {
                const auto caster = worldModel->getPtr(spellParams.getCaster());
                restoreAttribute(target, effect, effect.mMagnitude);
                if (!caster.isEmpty())
                    fortifyAttribute(caster, effect, -effect.mMagnitude);
            }
            else if (effect.mEffectId == ESM::MagicEffect::AbsorbSkill)
            {
                if (target.getClass().isNpc())
                    restoreSkill(target, effect, effect.mMagnitude);
                const auto caster = worldModel->getPtr(spellParams.getCaster());
                if (!caster.isEmpty() && caster.getClass().isNpc())
                    fortifySkill(caster, effect, -effect.mMagnitude);
            }
            else if (effect.mEffectId == ESM::MagicEffect::Corprus)
            {
                int worsenings = spellParams.getWorsenings();
                spellParams.resetWorsenings();
                if (worsenings > 0)
                {
                    for (const auto& otherEffect : spellParams.getEffects())
                    {
                        if (isCorprusEffect(otherEffect, true))
                        {
                            for (int i = 0; i < worsenings; i++)
                                removeMagicEffect(target, spellParams, otherEffect);
                        }
                    }
                }
                // Note that we remove the effects, but keep the params
                target.getClass().getCreatureStats(target).getActiveSpells().purge(
                    [&spellParams](
                        const ActiveSpells::ActiveSpellParams& params, const auto&) { return &spellParams == &params; },
                    target);
            }
        }
    }

#ifdef __EMSCRIPTEN__
    namespace
    {
        /// Is this effect about to carry the player to another place? (Not without a mark, or where teleporting is off.)
        bool goesFarAway(const MWWorld::Ptr& target, const ESM::ActiveEffect& effect)
        {
            if (target != getPlayer() || effect.mFlags & (ESM::ActiveEffect::Flag_Applied | ESM::ActiveEffect::Flag_Remove)
                || !MWBase::Environment::get().getWorld()->isTeleportingEnabled())
                return false;
            if (effect.mEffectId == ESM::MagicEffect::Recall)
                return !target.getClass().getNpcStats(target).getMarkedCell().empty();
            return effect.mEffectId == ESM::MagicEffect::DivineIntervention
                || effect.mEffectId == ESM::MagicEffect::AlmsiviIntervention;
        }

        /// The page's loading screen, as TravelWindow::onTravelButtonClick raises it: one count for both.
        void raiseLoadingScreen()
        {
            // clang-format off
            EM_ASM({
                var w = typeof window !== 'undefined' ? window : null;
                if (!w || !w.omw || !w.omw.state) return;
                w.__omwTrips = (w.__omwTrips || 0) + 1;
                w.omw.state.cellLoad = 'trip-' + w.__omwTrips;
            });
            // clang-format on
        }
    }
#endif

    MagicApplicationResult applyMagicEffect(const MWWorld::Ptr& target, const MWWorld::Ptr& caster,
        ActiveSpells::ActiveSpellParams& spellParams, ESM::ActiveEffect& effect, float dt, bool playNonLooping)
    {
        const auto world = MWBase::Environment::get().getWorld();
        int32_t applied = ESM::ActiveEffect::Flag_Remove;
        bool receivedMagicDamage = false;
        bool recalculateMagicka = false;
        bool affectedHealth = false;
        if (effect.mEffectId == ESM::MagicEffect::Corprus && spellParams.shouldWorsen())
        {
            spellParams.worsen();
            for (auto& otherEffect : spellParams.getEffects())
            {
                if (isCorprusEffect(otherEffect))
                    applyActorMagicEffect(target, caster, spellParams, otherEffect, receivedMagicDamage, affectedHealth,
                        recalculateMagicka);
            }
            if (target == getPlayer())
                MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicCorprusWorsens}");
            return { MagicApplicationResult::Type::APPLIED, receivedMagicDamage, affectedHealth };
        }
        else if (shouldRemoveEffect(target, effect) || harmOutlivedItsFight(target, spellParams, effect))
        {
            onMagicEffectRemoved(target, spellParams, effect);
            return { MagicApplicationResult::Type::REMOVED, receivedMagicDamage, affectedHealth };
        }
        const auto* magicEffect = world->getStore().get<ESM::MagicEffect>().find(effect.mEffectId);
#ifdef __EMSCRIPTEN__
        // MULTIPLAYER, THE WHOLE SEAM. A puppet is somebody else's body: the peer's NPC or
        // another player's avatar. Two branches below (Damage H/M/F, Restore H/M/F) already
        // declined to touch the local copy and parked the effect for scripts/mp to forward to
        // its owner -- and every OTHER effect was applied to the local copy alone: a Calm
        // that soothed nobody, a Soultrap the peer (where the creature dies) never heard of,
        // a Paralyze that froze a statue. Forward ONCE per effect instance, on its first
        // tick -- the owner applies the spell record whole, with its own durations -- and
        // let the local copy tick down untouched. (The two per-tick branches below are now
        // unreachable for puppets; they stay as the desktop path's shape.)
        // OT3-1538: THE OWNER'S OWN EFFECTS, MIRRORED ONTO A FRIEND'S PUPPET, ARE NOT A HIT.
        // global.lua MP_AvatarActiveSpells adds the friend's Invisibility, Chameleon, Light,
        // Levitate... to the observer's puppet from Lua with the puppet itself as caster, so the
        // body SHOWS them. This seam caught those too: it returned before the desktop path below
        // put the magnitude into the puppet's MagicEffects, so CharacterController::setVisibility
        // read Invisibility 0 / Chameleon 0 and drew an invisible friend fully solid (s1545), and
        // it forwarded the mirror back to the server as a self-hit. Such a mirror takes the
        // desktop path, like any spell on the local player's own body.
        // OT3-1538 (pass 199): AN NPC'S OWN MAGIC IS THE SAME MIRROR. actors.lua MP_ActorEffects puts
        // the holder's Invisibility, Chameleon, Light, Levitate, Paralyze... on an NPC puppet the
        // same way (from Lua, the puppet as caster), and the seam swallowed those too: an invisible
        // guard stood solid, a Light-casting mage lit nothing, a paralysed NPC kept walking, and each
        // add went to the server as a hit. So the test is any puppet, not only a player's.
        const bool ownerMirror = MWMP::isOwnerEffectMirror(MWMP::isPuppet(target.getCellRef().getRefNum()),
            !caster.isEmpty() && caster == target, spellParams.hasFlag(ESM::ActiveSpells::Flag_Lua));
        // OT3-2670: and a ghost's own paleness, an ability of its record, is its look (puppets.hpp).
        const bool ownFade = MWMP::isOwnLastingFade(MWMP::isPuppet(target.getCellRef().getRefNum()),
            !caster.isEmpty() && caster == target, spellParams.hasFlag(ESM::ActiveSpells::Flag_SpellStore),
            effect.mEffectId == ESM::MagicEffect::Chameleon || effect.mEffectId == ESM::MagicEffect::Invisibility);
        // Finding 1467: and our own player's spell on a body not marked yet (the first moment in a cell). It is kept like any
        // other and goes out when puppet.lua comes onto the body. Only ours: what an NPC wears and is works on it natively.
        if (!(effect.mFlags & ESM::ActiveEffect::Flag_Remove) && target.getClass().isActor()
            && (caster == getPlayer() ? MWMP::isHurtElsewhere(target) : MWMP::isPuppet(target.getCellRef().getRefNum()))
            && !ownFade && !ownerMirror)
        {
            // A WEAPON'S ON-STRIKE ENCHANTMENT IS THE AVATAR'S SWING. The avatar lands the blow
            // on the peer and casts the enchantment there natively; the owner's dead local
            // swing cast it too, and forwarding that applied every on-strike effect twice and
            // drained the charge on both copies. Cast-once (a scroll) and cast-when-used items
            // are the owner's casts and still travel.
            const bool onStrike = castByAStrike(spellParams);
            if (!(effect.mFlags & ESM::ActiveEffect::Flag_Applied) && !onStrike)
            {
                // OT3-339: THE PLAYER'S HARMFUL SPELL ON A PUPPET WITH A CLIENT-CLASS SCRIPT.
                // The desktop path reaches onHit through applyProtections below, which set
                // OnPCHitMe; this seam returns first, and the peer's copy (where the spell
                // lands) does not run a client-class script. So the only copy that runs it (this
                // one) never saw a spell hit: the writ bodyguards and every client-class
                // OnPCHitMe script ignored a Fire Bite. Set it here, once per effect instance, as
                // onHit would (a spell has no hit object, so HitOnMe stays the weapon's). A world
                // or both-class script runs on the peer, where the avatar's cast sets it.
                if (caster == getPlayer() && (magicEffect->mData.mFlags & ESM::MagicEffect::Harmful)
                    && MWMP::isClient())
                {
                    const ESM::RefId& script = target.getClass().getScript(target);
                    if (!script.empty()
                        && MWMP::scriptClassOf(script.getRefIdString()) == MWMP::ScriptClass::Client)
                        target.getRefData().getLocals().setVarByInt(script, "onpchitme", 1);
                }
                // OT3-1063 (finding 480): THE PLAYER'S CURE ON AN NPC. The holder's copy is cured by the
                // forwarded hit, but nothing sends its spell book back, and the script that waits for the
                // cure (client class: it reads the player's journal) polls GetBlightDisease on this copy.
                // Cure this one too, as the desktop path does (applyActorMagicEffect).
                if (MWMP::curesOwnCopy(caster == getPlayer(), MWMP::isPlayerPuppet(target.getCellRef().getRefNum())))
                {
                    if (effect.mEffectId == ESM::MagicEffect::CureCommonDisease)
                        purgePermanent(target, &Spells::purgeCommonDisease, ESM::Spell::ST_Disease);
                    else if (effect.mEffectId == ESM::MagicEffect::CureBlightDisease)
                        purgePermanent(target, &Spells::purgeBlightDisease, ESM::Spell::ST_Blight);
                }
                // Finding 1373: said here, as the desktop path below does: the peer's engine has another player.
                if (effect.mEffectId == ESM::MagicEffect::Soultrap && caster == getPlayer()
                    && target.getType() == ESM::Creature::sRecordId
                    && target.get<ESM::Creature>()->mBase->mData.mSoul == 0)
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicInvalidTarget}");
                // THE WEARER'S OWN CONSTANT-EFFECT GEAR IS NOT A HIT. Nobody cast it: the owner's
                // copy wears the same item and applies it natively. Forwarded, every instance
                // became a CombatSpellHit the server refused ("spell not known to the caster",
                // spellId = the item's id). The per-tick Damage and Restore branches in
                // applyActorMagicEffect carry the same test: that is where seven slaves in slave
                // bracers got the player a terminal RATE disconnect (live 2026-11-19).
                const bool ownGear = spellParams.hasFlag(ESM::ActiveSpells::Flag_Equipment);
                MWMP::MagicHit hit{ target.getCellRef().getRefNum(),
                    caster.isEmpty() ? ESM::RefNum{} : caster.getCellRef().getRefNum(),
                    effect.mEffectId.serializeText(), spellParams.getSourceSpellId().serializeText(),
                    roll(effect), 0 };
                // The engine's own word on it: a heal, a fortify, a cure crosses the PvP veto.
                hit.mBeneficial = !(magicEffect->mData.mFlags & ESM::MagicEffect::Harmful);
                // Which effect of the record this is (the owner applies only the ones that
                // hit), and whether it is already a reflection (activespells.cpp stamps the
                // bounced copy Ignore_Reflect; the owner must not bounce it back).
                hit.mEffectIndex = effect.mEffectIndex;
                hit.mReflected = (effect.mFlags & ESM::ActiveEffect::Flag_Ignore_Reflect) != 0;
                // OT3-1063 (findings 262, 264): the caster's half of an Absorb is NOT kept here. The
                // peer applies the forwarded hit with our avatar as caster and reports what its
                // instance really holds (combat.lua absorbReport -> identity.applyAbsorb), so a
                // refused, reflected or resisted hit gives nothing and the gain ends with the peer's
                // instance, not with this local copy of the target.
                if (!ownGear)
                    MWMP::recordMagicHit(hit);
                effect.mFlags |= ESM::ActiveEffect::Flag_Applied;
                // MP #255: the seam returns before the desktop path's playEffects, so the puppet
                // never showed the hit VFX/sound on the caster's screen. Play them once here.
                // OT3-3667: not a blade's: this swing is rolled by our own dice, and flashed when the blow had missed and
                // not when it had struck. The simulator says when it struck (combat.lua MP_ActorFlash).
                if (!spellParams.hasFlag(ESM::ActiveSpells::Flag_Lua) && !(onStrike && MWMP::strikesTold()))
                    playEffects(target, *magicEffect,
                        spellParams.hasFlag(ESM::ActiveSpells::Flag_Temporary)
                            || (spellParams.hasFlag(ESM::ActiveSpells::Flag_Equipment) && playNonLooping));
            }
            effect.mTimeLeft -= dt;
            return { MagicApplicationResult::Type::APPLIED, receivedMagicDamage, affectedHealth };
        }
#endif
        if (effect.mFlags & ESM::ActiveEffect::Flag_Applied)
        {
            if (magicEffect->mData.mFlags & ESM::MagicEffect::Flags::AppliedOnce)
            {
                effect.mTimeLeft -= dt;
                return { MagicApplicationResult::Type::APPLIED, receivedMagicDamage, affectedHealth };
            }
            else if (!dt)
                return { MagicApplicationResult::Type::APPLIED, receivedMagicDamage, affectedHealth };
        }
        if (effect.mEffectId == ESM::MagicEffect::Lock)
        {
            if (target.getClass().canLock(target))
            {
                MWRender::Animation* animation = world->getAnimation(target);
                if (animation)
                    animation->addSpellCastGlow(magicEffect->getColor());
                int magnitude = static_cast<int>(roll(effect));
                if (target.getCellRef().getLockLevel()
                    < magnitude) // If the door is not already locked to a higher value, lock it to spell magnitude
                {
                    MWBase::Environment::get().getSoundManager()->playSound3D(
                        target, ESM::RefId::stringRefId("Open Lock"), 1.f, 1.f);

                    if (caster == getPlayer())
                        MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicLockSuccess}");
                    target.getCellRef().lock(magnitude);
                }
            }
            else
                applied |= ESM::ActiveEffect::Flag_Invalid;
        }
        else if (effect.mEffectId == ESM::MagicEffect::Open)
        {
            if (target.getClass().canLock(target))
            {
                // Use the player instead of the caster for vanilla crime compatibility
                MWBase::Environment::get().getMechanicsManager()->unlockAttempted(getPlayer(), target);

                MWRender::Animation* animation = world->getAnimation(target);
                if (animation)
                    animation->addSpellCastGlow(magicEffect->getColor());
                int magnitude = static_cast<int>(roll(effect));
                if (target.getCellRef().getLockLevel() <= magnitude)
                {
                    if (target.getCellRef().isLocked())
                    {
                        MWBase::Environment::get().getSoundManager()->playSound3D(
                            target, ESM::RefId::stringRefId("Open Lock"), 1.f, 1.f);

                        if (caster == getPlayer())
                            MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicOpenSuccess}");
                        target.getCellRef().unlock();
                    }
                }
                else
                {
                    MWBase::Environment::get().getSoundManager()->playSound3D(
                        target, ESM::RefId::stringRefId("Open Lock Fail"), 1.f, 1.f);
                }
            }
            else
                applied |= ESM::ActiveEffect::Flag_Invalid;
        }
        else if (!target.getClass().isActor())
        {
            applied |= ESM::ActiveEffect::Flag_Invalid;
        }
        else
        {
            // Morrowind.exe doesn't apply magic effects while the menu is open, we do because we like to see stats
            // updated instantly. We don't want to teleport instantly though. Nor do we want to force players to drink
            // invisibility potions in the "right" order
            if (!dt
                && (effect.mEffectId == ESM::MagicEffect::Recall
                    || effect.mEffectId == ESM::MagicEffect::DivineIntervention
                    || effect.mEffectId == ESM::MagicEffect::AlmsiviIntervention
                    || effect.mEffectId == ESM::MagicEffect::Invisibility))
                return { MagicApplicationResult::Type::APPLIED, receivedMagicDamage, affectedHealth };
#ifdef __EMSCRIPTEN__
            // OT3-3272: the player's own journey waits until the page's loading screen is on the display. Before the
            // protections, which roll once: a spell they swallow goes nowhere, and the page takes its screen away unseen.
            if (goesFarAway(target, effect))
            {
                // Dead while it waited: a body's effects go on until its death animation ends (Actors::update).
                if (target.getClass().getCreatureStats(target).isDead())
                    return { MagicApplicationResult::Type::REMOVED, receivedMagicDamage, affectedHealth };
                const MWMP::TeleportWait::Answer answer = MWMP::teleportWait().ask();
                if (answer == MWMP::TeleportWait::Answer::Raise)
                    raiseLoadingScreen();
                if (answer != MWMP::TeleportWait::Answer::Go)
                    return { MagicApplicationResult::Type::APPLIED, receivedMagicDamage, affectedHealth };
            }
#endif
            auto& stats = target.getClass().getCreatureStats(target);
            auto& magnitudes = stats.getMagicEffects();
            if (!spellParams.hasFlag(ESM::ActiveSpells::Flag_AffectsBaseValues)
                && !(effect.mFlags & ESM::ActiveEffect::Flag_Remove))
            {
                MagicApplicationResult::Type result
                    = applyProtections(target, caster, spellParams, effect, magicEffect);
                if (result != MagicApplicationResult::Type::APPLIED)
                    return { result, receivedMagicDamage, affectedHealth };
            }
            float oldMagnitude = 0.f;
            if (effect.mFlags & ESM::ActiveEffect::Flag_Applied)
                oldMagnitude = effect.mMagnitude;
            else if (!(effect.mFlags & ESM::ActiveEffect::Flag_Remove))
            {
                bool isTemporary = spellParams.hasFlag(ESM::ActiveSpells::Flag_Temporary);
                bool isEquipment = spellParams.hasFlag(ESM::ActiveSpells::Flag_Equipment);

                if (!spellParams.hasFlag(ESM::ActiveSpells::Flag_Lua))
                    playEffects(target, *magicEffect, (isTemporary || (isEquipment && playNonLooping)));
                if (isTemporary)
                    tellFlash(target, caster, spellParams, effect);

                if (effect.mEffectId == ESM::MagicEffect::Soultrap && !target.getClass().isNpc()
                    && target.getType() == ESM::Creature::sRecordId
                    && target.get<ESM::Creature>()->mBase->mData.mSoul == 0 && caster == getPlayer())
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicInvalidTarget}");
            }
            float magnitude = rollFor(target, spellParams, effect, *magicEffect);
            // Note that there's an early out for Flag_Applied AppliedOnce effects so we don't have to exclude them here
            effect.mMagnitude = magnitude;
            if (!(magicEffect->mData.mFlags
                    & (ESM::MagicEffect::Flags::NoMagnitude | ESM::MagicEffect::Flags::AppliedOnce)))
            {
                if (effect.mDuration != 0)
                {
                    float mult = dt;
                    if (spellParams.hasFlag(ESM::ActiveSpells::Flag_Temporary))
                        mult = std::min(effect.mTimeLeft, dt);
                    effect.mMagnitude *= mult;
                }
                if (effect.mMagnitude == 0)
                {
                    effect.mMagnitude = oldMagnitude;
                    effect.mFlags |= ESM::ActiveEffect::Flag_Applied | ESM::ActiveEffect::Flag_Remove;
                    effect.mTimeLeft -= dt;
                    return { MagicApplicationResult::Type::APPLIED, receivedMagicDamage, affectedHealth };
                }
            }
            if (effect.mEffectId == ESM::MagicEffect::Corprus)
            {
                spellParams.worsen();
                applied |= ESM::ActiveEffect::Flag_Applied;
            }
            else
            {
                // OT3-1077: the sim peer's threat table hears what this tick did to the target's
                // health -- a damage over time is its caster's damage, a heal on an ally its
                // caster's support -- and a buff's first tick on an ally.
                const bool threatOn = Threat::on();
                const bool firstApply = !(effect.mFlags & ESM::ActiveEffect::Flag_Applied);
                const float healthBefore = threatOn ? stats.getHealth().getCurrent() : 0.f;
                applied |= applyActorMagicEffect(
                    target, caster, spellParams, effect, receivedMagicDamage, affectedHealth, recalculateMagicka);
                if (threatOn && !caster.isEmpty())
                    Threat::noteMagic(target, caster, stats.getHealth().getCurrent() - healthBefore,
                        (magicEffect->mData.mFlags & ESM::MagicEffect::Harmful) != 0, firstApply,
                        spellParams.hasFlag(ESM::ActiveSpells::Flag_Temporary));
            }
            effect.mMagnitude = magnitude;
            magnitudes.add(EffectKey(effect.mEffectId, effect.getSkillOrAttribute()),
                EffectParam(effect.mMagnitude - oldMagnitude));
        }
        effect.mTimeLeft -= dt;
        if (applied & ESM::ActiveEffect::Flag_Invalid)
        {
            effect.mTimeLeft = 0;
            auto anim = world->getAnimation(target);
            if (anim)
                anim->removeEffect(effect.mEffectId.getRefIdString());
            // Note that we can't return REMOVED here because the effect still needs to be detectable
        }
        effect.mFlags |= applied;
        if (recalculateMagicka)
            target.getClass().getCreatureStats(target).recalculateMagicka();
        return { MagicApplicationResult::Type::APPLIED, receivedMagicDamage, affectedHealth };
    }

    void onMagicEffectRemoved(
        const MWWorld::Ptr& target, ActiveSpells::ActiveSpellParams& spellParams, const ESM::ActiveEffect& effect)
    {
        if (!(effect.mFlags & ESM::ActiveEffect::Flag_Applied))
            return;
        auto& magnitudes = target.getClass().getCreatureStats(target).getMagicEffects();
        magnitudes.add(EffectKey(effect.mEffectId, effect.getSkillOrAttribute()), EffectParam(-effect.mMagnitude));
        removeMagicEffect(target, spellParams, effect);
        if (magnitudes.getOrDefault(effect.mEffectId).getMagnitude() <= 0.f)
        {
            auto anim = MWBase::Environment::get().getWorld()->getAnimation(target);
            if (anim)
                anim->removeEffect(effect.mEffectId.getRefIdString());
        }
    }


    std::vector<ESM::RefId> getBoundItems(const ESM::RefId& effectId)
    {
        std::vector<std::string_view> settings;
        if (effectId == ESM::MagicEffect::BoundGloves)
            settings = { "sMagicBoundRightGauntletID", "sMagicBoundLeftGauntletID" };
        else if (const auto found = getBoundItemsMap().find(effectId); found != getBoundItemsMap().end())
            settings = { found->second };
        std::vector<ESM::RefId> items;
        for (const std::string_view setting : settings)
            items.push_back(ESM::RefId::stringRefId(MWBase::Environment::get()
                                                        .getESMStore()
                                                        ->get<ESM::GameSetting>()
                                                        .find(setting)
                                                        ->mValue.getString()));
        return items;
    }

    std::optional<float> toldWornRoll(const MWWorld::Ptr& target, const ActiveSpells::ActiveSpellParams& spellParams,
        const ESM::ActiveEffect& effect)
    {
        if (effect.mMinMagnitude == effect.mMaxMagnitude || !spellParams.hasFlag(ESM::ActiveSpells::Flag_Equipment))
            return std::nullopt;
        const auto* told = MWMP::wornRollsOf(target.getCellRef().getRefNum());
        if (told == nullptr || !target.getClass().hasInventoryStore(target))
            return std::nullopt;
        const MWWorld::InventoryStore& store = target.getClass().getInventoryStore(target);
        for (int slot = 0; slot < MWWorld::InventoryStore::Slots; ++slot)
        {
            const auto worn = store.getSlot(slot);
            if (worn != store.end() && worn->getCellRef().getRefNum() == spellParams.getItem())
                return MWMP::wornRoll(*told, slot, spellParams.getSourceSpellId().serializeText(), effect.mEffectIndex,
                    effect.mMinMagnitude, effect.mMaxMagnitude);
        }
        return std::nullopt;
    }

    void applyWornRolls(const MWWorld::Ptr& target)
    {
        target.getClass().getCreatureStats(target).getActiveSpells().purge(
            [target](const ActiveSpells::ActiveSpellParams& params) {
                for (const ESM::ActiveEffect& effect : params.getEffects())
                {
                    if (!(effect.mFlags & ESM::ActiveEffect::Flag_Applied))
                        continue;
                    const auto told = toldWornRoll(target, params, effect);
                    if (told && *told != effect.mMagnitude)
                        return true;
                }
                return false;
            },
            target);
    }
}
