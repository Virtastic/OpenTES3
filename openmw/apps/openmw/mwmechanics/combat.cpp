
#include "combat.hpp"

#include <array>
#include <optional>
#include <vector>
#include <cstdlib>

#include <components/debug/debuglog.hpp>
#include <components/misc/notanumber.hpp>
#include <components/misc/rng.hpp>
#include <components/settings/values.hpp>

#include <components/sceneutil/positionattitudetransform.hpp>

#include <components/esm3/loadench.hpp>
#include <components/esm3/loadmgef.hpp>
#include <components/esm3/loadsoun.hpp>

#include "../mwbase/dialoguemanager.hpp"
#include "../mwbase/environment.hpp"
#include "../mwbase/luamanager.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/soundmanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwworld/class.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/globals.hpp"
#include "../mwworld/inventorystore.hpp"

#include "../mwmp/phases.hpp"
#include "../mwmp/clanlair.hpp"
#include "../mwmp/friendlyfire.hpp"
#include "../mwmp/hitcontact.hpp"
#include "../mwmp/lagrewind.hpp"
#include "../mwmp/meleelag.hpp"
#include "../mwmp/puppets.hpp"

#include "actorutil.hpp"
#include "difficultyscaling.hpp"
#include "movement.hpp"
#include "npcstats.hpp"
#include "pathfinding.hpp"
#include "spellcasting.hpp"
#include "spellresistance.hpp"

namespace
{

    float signedAngleRadians(const osg::Vec3f& v1, const osg::Vec3f& v2, const osg::Vec3f& normal)
    {
        return std::atan2((normal * (v1 ^ v2)), (v1 * v2));
    }

}

namespace MWMechanics
{

    bool applyOnStrikeEnchantment(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim, const MWWorld::Ptr& object,
        const osg::Vec3f& hitPosition, const bool fromProjectile)
    {
        const ESM::RefId enchantmentName = !object.isEmpty() ? object.getClass().getEnchantment(object) : ESM::RefId();
        if (!enchantmentName.empty())
        {
            const ESM::Enchantment* enchantment
                = MWBase::Environment::get().getESMStore()->get<ESM::Enchantment>().find(enchantmentName);
            if (enchantment->mData.mType == ESM::Enchantment::WhenStrikes)
            {
                MWMechanics::CastSpell cast(attacker, victim, fromProjectile);
                cast.mHitPosition = hitPosition;
                cast.cast(object, false);
                // Apply magic effects directly instead of waiting a frame to allow soul trap to work on one-hit kills
                if (!victim.isEmpty() && victim.getClass().isActor())
                    MWBase::Environment::get().getMechanicsManager()->updateMagicEffects(victim);
                return true;
            }
        }
        return false;
    }

    bool blockMeleeAttack(const MWWorld::Ptr& attacker, const MWWorld::Ptr& blocker, const MWWorld::Ptr& weapon,
        float damage, float attackStrength)
    {
        if (!blocker.getClass().hasInventoryStore(blocker))
            return false;

        // Finding 1978: NOT FROM THIS ENGINE'S OWN DICE ON A COPY. The simulator rolls the block that counts; this one
        // raised the shield and rang on it for a blow that had landed there. The real one comes with the bars.
        if (MWMP::isHurtElsewhere(blocker))
            return false;

        MWMechanics::CreatureStats& blockerStats = blocker.getClass().getCreatureStats(blocker);

        if (blockerStats.getKnockedDown() // Used for both knockout or knockdown
            || blockerStats.getHitRecovery() || blockerStats.isParalyzed())
            return false;

        if (!MWBase::Environment::get().getMechanicsManager()->isReadyToBlock(blocker))
            return false;

        MWWorld::InventoryStore& inv = blocker.getClass().getInventoryStore(blocker);
        MWWorld::ContainerStoreIterator shield = inv.getSlot(MWWorld::InventoryStore::Slot_CarriedLeft);
        if (shield == inv.end() || shield->getType() != ESM::Armor::sRecordId)
            return false;

        if (!blocker.getRefData().getBaseNode())
            return false; // shouldn't happen

        float angleDegrees = osg::RadiansToDegrees(signedAngleRadians(
            (attacker.getRefData().getPosition().asVec3() - blocker.getRefData().getPosition().asVec3()),
            blocker.getRefData().getBaseNode()->getAttitude() * osg::Vec3f(0, 1, 0), osg::Vec3f(0, 0, 1)));

        const MWWorld::Store<ESM::GameSetting>& gmst
            = MWBase::Environment::get().getESMStore()->get<ESM::GameSetting>();
        static const float fCombatBlockLeftAngle = gmst.find("fCombatBlockLeftAngle")->mValue.getFloat();
        if (angleDegrees < fCombatBlockLeftAngle)
            return false;
        static const float fCombatBlockRightAngle = gmst.find("fCombatBlockRightAngle")->mValue.getFloat();
        if (angleDegrees > fCombatBlockRightAngle)
            return false;

        MWMechanics::CreatureStats& attackerStats = attacker.getClass().getCreatureStats(attacker);

        float blockTerm = blocker.getClass().getSkill(blocker, ESM::Skill::Block)
            + 0.2f * blockerStats.getAttribute(ESM::Attribute::Agility).getModified()
            + 0.1f * blockerStats.getAttribute(ESM::Attribute::Luck).getModified();
        float enemySwing = attackStrength;
        static const float fSwingBlockMult = gmst.find("fSwingBlockMult")->mValue.getFloat();
        static const float fSwingBlockBase = gmst.find("fSwingBlockBase")->mValue.getFloat();
        float swingTerm = enemySwing * fSwingBlockMult + fSwingBlockBase;

        float blockerTerm = blockTerm * swingTerm;
        if (blocker.getClass().getMovementSettings(blocker).mPosition[1] <= 0)
        {
            static const float fBlockStillBonus = gmst.find("fBlockStillBonus")->mValue.getFloat();
            blockerTerm *= fBlockStillBonus;
        }
        blockerTerm *= blockerStats.getFatigueTerm();

        float attackerSkill = 0;
        if (weapon.isEmpty())
            attackerSkill = attacker.getClass().getSkill(attacker, ESM::Skill::HandToHand);
        else
            attackerSkill = attacker.getClass().getSkill(attacker, weapon.getClass().getEquipmentSkill(weapon));
        float attackerTerm = attackerSkill + 0.2f * attackerStats.getAttribute(ESM::Attribute::Agility).getModified()
            + 0.1f * attackerStats.getAttribute(ESM::Attribute::Luck).getModified();
        attackerTerm *= attackerStats.getFatigueTerm();

        static const int iBlockMaxChance = gmst.find("iBlockMaxChance")->mValue.getInteger();
        static const int iBlockMinChance = gmst.find("iBlockMinChance")->mValue.getInteger();
        int x = std::clamp(static_cast<int>(blockerTerm - attackerTerm), iBlockMinChance, iBlockMaxChance);

        auto& prng = MWBase::Environment::get().getWorld()->getPrng();
        if (Misc::Rng::roll0to99(prng) < x)
        {
            MWBase::SoundManager* sndMgr = MWBase::Environment::get().getSoundManager();
            const ESM::RefId skill = shield->getClass().getEquipmentSkill(*shield);
            const char* blockSound = nullptr;
            if (skill == ESM::Skill::LightArmor)
                blockSound = "Light Armor Hit";
            else if (skill == ESM::Skill::MediumArmor)
                blockSound = "Medium Armor Hit";
            else if (skill == ESM::Skill::HeavyArmor)
                blockSound = "Heavy Armor Hit";
            if (blockSound)
            {
                sndMgr->playSound3D(blocker, ESM::RefId::stringRefId(blockSound), 1.0f, 1.0f);
                // The owner's engine never rolled this block (backlog 312): hand the sound to
                // the peer's stats report so they hear it too.
                MWMP::noteBlock(blocker.getCellRef().getRefNum(), blockSound);
            }

            // Reduce shield durability by incoming damage
            int shieldhealth = shield->getClass().getItemHealth(*shield);

            shieldhealth -= std::min(shieldhealth, int(damage));
            shield->getCellRef().setCharge(shieldhealth);
            if (shieldhealth == 0)
                inv.unequipItem(*shield);
            // Reduce blocker fatigue
            static const float fFatigueBlockBase = gmst.find("fFatigueBlockBase")->mValue.getFloat();
            static const float fFatigueBlockMult = gmst.find("fFatigueBlockMult")->mValue.getFloat();
            static const float fWeaponFatigueBlockMult = gmst.find("fWeaponFatigueBlockMult")->mValue.getFloat();
            MWMechanics::DynamicStat<float> fatigue = blockerStats.getFatigue();
            float normalizedEncumbrance = blocker.getClass().getNormalizedEncumbrance(blocker);
            normalizedEncumbrance = std::min(1.f, normalizedEncumbrance);
            float fatigueLoss = fFatigueBlockBase + normalizedEncumbrance * fFatigueBlockMult;
            if (!weapon.isEmpty())
                fatigueLoss += weapon.getClass().getWeight(weapon) * attackStrength * fWeaponFatigueBlockMult;
            fatigue.setCurrent(fatigue.getCurrent() - fatigueLoss);
            blockerStats.setFatigue(fatigue);

            blockerStats.setBlock(true);

            // An avatar blocks on the peer (backlog 307): the use reaches the owner's
            // I.SkillProgression through omw/combat/local.lua -> I.MPAvatar.skillUsed.
            if (isPlayerOrAvatar(blocker))
                blocker.getClass().skillUsageSucceeded(blocker, ESM::Skill::Block, ESM::Skill::Block_Success);

            return true;
        }
        return false;
    }

    bool isNormalWeapon(const MWWorld::Ptr& weapon)
    {
        if (weapon.isEmpty())
            return false;

        const int flags = weapon.get<ESM::Weapon>()->mBase->mData.mFlags;
        bool isSilver = flags & ESM::Weapon::Silver;
        bool isMagical = flags & ESM::Weapon::Magical;
        bool isEnchanted = !weapon.getClass().getEnchantment(weapon).empty();

        return !isSilver && !isMagical && (!isEnchanted || !Settings::game().mEnchantedWeaponsAreMagical);
    }

    void resistNormalWeapon(
        const MWWorld::Ptr& actor, const MWWorld::Ptr& attacker, const MWWorld::Ptr& weapon, float& damage)
    {
        if (weapon.isEmpty() || !isNormalWeapon(weapon))
            return;

        const MWMechanics::MagicEffects& effects = actor.getClass().getCreatureStats(actor).getMagicEffects();
        const float resistance = effects.getOrDefault(ESM::MagicEffect::ResistNormalWeapons).getMagnitude() / 100.f;
        const float weakness = effects.getOrDefault(ESM::MagicEffect::WeaknessToNormalWeapons).getMagnitude() / 100.f;

        damage *= 1.f - std::min(1.f, resistance - weakness);

        if (resistance - weakness >= 1.f && attacker == getPlayer())
            MWBase::Environment::get().getWindowManager()->messageBox("#{sMagicTargetResistsWeapons}");
    }

    void applyWerewolfDamageMult(const MWWorld::Ptr& actor, const MWWorld::Ptr& weapon, float& damage)
    {
        if (damage == 0 || weapon.isEmpty() || !actor.getClass().isNpc())
            return;

        const int flags = weapon.get<ESM::Weapon>()->mBase->mData.mFlags;
        bool isSilver = flags & ESM::Weapon::Silver;

        if (isSilver && actor.getClass().getNpcStats(actor).isWerewolf())
        {
            const MWWorld::ESMStore& store = *MWBase::Environment::get().getESMStore();
            damage *= store.get<ESM::GameSetting>().find("fWereWolfSilverWeaponDamageMult")->mValue.getFloat();
        }
    }

    void projectileHit(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim, MWWorld::Ptr weapon,
        const MWWorld::Ptr& projectile, const osg::Vec3f& physicsHitPosition, float attackStrength)
    {
        MWBase::World* world = MWBase::Environment::get().getWorld();
        const MWWorld::Store<ESM::GameSetting>& gmst = world->getStore().get<ESM::GameSetting>();

        bool validVictim = !victim.isEmpty() && victim.getClass().isActor();

        // OT3-1202: the physics point is on the collision box (its corners, its top over a low
        // back); pull it onto the body so the arrow's blood is not sprayed in the air.
        osg::Vec3f hitPosition = physicsHitPosition;
        if (validVictim)
        {
            const osg::Vec3f feet = victim.getRefData().getPosition().asVec3();
            const osg::Vec3f h = world->getHalfExtents(victim);
            const auto p = MWMP::HitContact::pullOntoBody({ hitPosition.x(), hitPosition.y(), hitPosition.z() },
                { feet.x(), feet.y(), feet.z() }, victim.getRefData().getPosition().rot[2], { h.x(), h.y(), h.z() });
            hitPosition = osg::Vec3f(p.x, p.y, p.z);
        }

        // WHERE AN AVATAR'S ARROW ENDS, on the sim peer (s138 #186: 24 real shots, the mark never died,
        // and nothing said whether an arrow ever hit anything). One line per arrow that reaches here.
        if (!attacker.isEmpty() && attacker != getPlayer() && MWMP::isAvatar(attacker.getCellRef().getRefNum()))
            Log(Debug::Info) << "[mp] avatar arrow hit: victim="
                             << (victim.isEmpty() ? std::string("none") : victim.getCellRef().getRefId().toDebugString())
                             << " actor=" << validVictim << " strength=" << attackStrength;

        ESM::RefId weaponSkill = ESM::Skill::Marksman;
        if (!weapon.isEmpty())
            weaponSkill = weapon.getClass().getEquipmentSkill(weapon);

        float damage = 0.f;
        if (validVictim)
        {
            if (attacker == getPlayer())
                MWBase::Environment::get().getWindowManager()->setEnemy(victim);

            int skillValue = static_cast<int>(attacker.getClass().getSkill(attacker, weaponSkill));

            if (Misc::Rng::roll0to99(world->getPrng()) >= getHitChance(attacker, victim, skillValue))
            {
                MWBase::Environment::get().getLuaManager()->onHit(attacker, victim, weapon, projectile, 0,
                    attackStrength, damage, false, hitPosition, false, MWMechanics::DamageSourceType::Ranged);
                MWMechanics::reduceWeaponCondition(damage, false, weapon, attacker);
                return;
            }

            {
                const auto& attack = weapon.get<ESM::Weapon>()->mBase->mData.mChop;
                damage = attack[0] + ((attack[1] - attack[0]) * attackStrength); // Bow/crossbow damage
            }
            {
                // Arrow/bolt damage
                // NB in case of thrown weapons, we are applying the damage twice since projectile == weapon
                const auto& attack = projectile.get<ESM::Weapon>()->mBase->mData.mChop;
                damage += attack[0] + ((attack[1] - attack[0]) * attackStrength);
            }
            adjustWeaponDamage(damage, weapon, attacker);
        }

        reduceWeaponCondition(damage, validVictim, weapon, attacker);

        if (validVictim)
        {
            if (weapon == projectile || Settings::game().mOnlyAppropriateAmmunitionBypassesResistance
                || isNormalWeapon(weapon))
                resistNormalWeapon(victim, attacker, projectile, damage);
            applyWerewolfDamageMult(victim, projectile, damage);

            // OT3-447: the avatar's arrow is the real one on the sim peer (avatar.lua forwards the use)
            if (isPlayerOrAvatar(attacker))
                attacker.getClass().skillUsageSucceeded(attacker, weaponSkill, ESM::Skill::Weapon_SuccessfulHit);

            const MWMechanics::AiSequence& sequence = victim.getClass().getCreatureStats(victim).getAiSequence();
            // The avatar is the player's body on the peer: its sneak attacks are the player's.
            bool unaware = isPlayerOrAvatar(attacker) && !sequence.isInCombat()
                && !MWBase::Environment::get().getMechanicsManager()->awarenessCheck(attacker, victim);
            bool knockedDown = victim.getClass().getCreatureStats(victim).getKnockedDown();
            if (knockedDown || unaware)
            {
                static const float fCombatKODamageMult = gmst.find("fCombatKODamageMult")->mValue.getFloat();
                damage *= fCombatKODamageMult;
                // Finding 2061: an arrow has the sound without the words (Npc::hit).
                if (!knockedDown && MWMP::isAvatar(attacker.getCellRef().getRefNum()))
                    MWMP::noteCriticalBlow(attacker.getCellRef().getRefNum(), victim.getCellRef().getRefNum(),
                        MWMP::Critical_Sound);
                if (!knockedDown && !(attacker == getPlayer() && MWMP::isHurtElsewhere(victim)))
                    MWBase::Environment::get().getSoundManager()->playSound3D(
                        victim, ESM::RefId::stringRefId("critical damage"), 1.0f, 1.0f);
            }
        }

        // Apply "On hit" effect of the projectile
        bool appliedEnchantment = applyOnStrikeEnchantment(attacker, victim, projectile, hitPosition, true);

        if (validVictim)
        {
            // Non-enchanted arrows shot at enemies have a chance to turn up in their inventory
            // MP #313: a puppet's inventory is the owner's; the local roll would give it a phantom arrow
            // OT3-328: and on the sim peer the avatar IS a player: vanilla never stores a projectile in
            // the player (victim != getPlayer()), so neither does the avatar. Stored, the arrow sat on
            // the body as a stack the player's record lacks: the server credited nothing (OT3-322),
            // the next AvatarState took it off again, and until then that ammo's item states were
            // skipped as a layout mismatch.
            if (victim != getPlayer() && !appliedEnchantment && !MWMP::isPuppet(victim.getCellRef().getRefNum())
                && !MWMP::isAvatar(victim.getCellRef().getRefNum()))
            {
                static const float fProjectileThrownStoreChance
                    = gmst.find("fProjectileThrownStoreChance")->mValue.getFloat();
                if (Misc::Rng::rollProbability(world->getPrng()) < fProjectileThrownStoreChance / 100.f)
                {
                    // OT3-1063 finding 294: on the sim peer an avatar's arrow is its player's, not the
                    // shared actor's (stored, every character's copy of the corpse held it): the
                    // server keeps it for the shooter's own copy (avatars.lua, PeerArrowStuck).
                    if (MWMP::isAvatar(attacker.getCellRef().getRefNum()))
                        MWMP::recordStuckArrow(attacker.getCellRef().getRefNum(), victim.getCellRef().getRefNum(),
                            projectile.getCellRef().getRefId().serializeText());
                    else
                        victim.getClass().getContainerStore(victim).add(projectile, 1);
                }
            }

            MWBase::Environment::get().getLuaManager()->onHit(attacker, victim, weapon, projectile, 0, attackStrength,
                damage, true, hitPosition, true, MWMechanics::DamageSourceType::Ranged);
        }
    }

    float getHitChance(
        const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim, int skillValue, HitChanceTerms* terms)
    {
        if (terms)
            *terms = HitChanceTerms();
        MWMechanics::CreatureStats& stats = attacker.getClass().getCreatureStats(attacker);
        const MWMechanics::MagicEffects& mageffects = stats.getMagicEffects();

        MWBase::World* world = MWBase::Environment::get().getWorld();
        const MWWorld::Store<ESM::GameSetting>& gmst = world->getStore().get<ESM::GameSetting>();

        float defenseTerm = 0;
        MWMechanics::CreatureStats& victimStats = victim.getClass().getCreatureStats(victim);
        if (victimStats.getFatigue().getCurrent() >= 0)
        {
            // Maybe we should keep an aware state for actors updated every so often instead of testing every time
            bool unaware = (!victimStats.getAiSequence().isInCombat()) && isPlayerOrAvatar(attacker)
                && (!MWBase::Environment::get().getMechanicsManager()->awarenessCheck(attacker, victim));
            if (!(victimStats.getKnockedDown() || victimStats.isParalyzed() || unaware))
            {
                defenseTerm = victimStats.getEvasion();
                if (terms)
                    terms->mDefended = true;
            }
            static const float fCombatInvisoMult = gmst.find("fCombatInvisoMult")->mValue.getFloat();
            defenseTerm += std::min(100.f,
                fCombatInvisoMult
                    * victimStats.getMagicEffects().getOrDefault(ESM::MagicEffect::Chameleon).getMagnitude());
            defenseTerm += std::min(100.f,
                fCombatInvisoMult
                    * victimStats.getMagicEffects().getOrDefault(ESM::MagicEffect::Invisibility).getMagnitude());
        }
        float attackTerm = skillValue + (stats.getAttribute(ESM::Attribute::Agility).getModified() / 5.0f)
            + (stats.getAttribute(ESM::Attribute::Luck).getModified() / 10.0f);
        attackTerm *= stats.getFatigueTerm();
        attackTerm += mageffects.getOrDefault(ESM::MagicEffect::FortifyAttack).getMagnitude()
            - mageffects.getOrDefault(ESM::MagicEffect::Blind).getMagnitude();

        if (terms)
        {
            terms->mAttack = attackTerm;
            terms->mDefense = defenseTerm;
        }
        return round(attackTerm - defenseTerm);
    }

    void applyElementalShields(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim)
    {
        // Don't let elemental shields harm the player in god mode.
        bool godmode = attacker == getPlayer() && MWBase::Environment::get().getWorld()->getGodModeState();
        if (godmode)
            return;
        auto& prng = MWBase::Environment::get().getWorld()->getPrng();
        static const std::array<ESM::RefId, 3> elementalShieldEffects{ ESM::MagicEffect::FireShield,
            ESM::MagicEffect::LightningShield, ESM::MagicEffect::FrostShield };
        for (const auto elementalShieldEffect : elementalShieldEffects)
        {
            float magnitude = victim.getClass()
                                  .getCreatureStats(victim)
                                  .getMagicEffects()
                                  .getOrDefault(elementalShieldEffect)
                                  .getMagnitude();

            if (!magnitude)
                continue;
            if (backfireForks(attacker, victim)) // finding 1617: he would have died of it for everybody
                return;

            CreatureStats& attackerStats = attacker.getClass().getCreatureStats(attacker);
            float saveTerm = attacker.getClass().getSkill(attacker, ESM::Skill::Destruction)
                + 0.2f * attackerStats.getAttribute(ESM::Attribute::Willpower).getModified()
                + 0.1f * attackerStats.getAttribute(ESM::Attribute::Luck).getModified();

            float fatigueMax = attackerStats.getFatigue().getModified();
            float fatigueCurrent = attackerStats.getFatigue().getCurrent();

            float normalisedFatigue = floor(fatigueMax) == 0 ? 1 : std::max(0.0f, (fatigueCurrent / fatigueMax));

            saveTerm *= 1.25f * normalisedFatigue;

            float x = std::max(0.f, saveTerm - Misc::Rng::roll0to99(prng));

            ESM::RefId element = ESM::MagicEffect::FireDamage;
            if (elementalShieldEffect == ESM::MagicEffect::LightningShield)
                element = ESM::MagicEffect::ShockDamage;
            if (elementalShieldEffect == ESM::MagicEffect::FrostShield)
                element = ESM::MagicEffect::FrostDamage;

            float elementResistance
                = MWMechanics::getEffectResistanceAttribute(element, &attackerStats.getMagicEffects());

            x = std::min(100.f, x + elementResistance);

            static const float fElementalShieldMult = MWBase::Environment::get()
                                                          .getESMStore()
                                                          ->get<ESM::GameSetting>()
                                                          .find("fElementalShieldMult")
                                                          ->mValue.getFloat();
            x = fElementalShieldMult * magnitude * (1.f - 0.01f * x);

            // Note swapped victim and attacker, since the attacker takes the damage here.
            x = scaleDamage(x, victim, attacker);

            // A peer-ruled player's body takes the reflection on the avatar and gets it back
            // through the bars (mwmp/puppets.hpp peerRulesBody; the fall-damage gate in
            // character.cpp). Applied here too it raced that report and could kill the local
            // body first (backlog 311). The sound stays: it is what the player feels.
            if (!(attacker == getPlayer() && MWMP::peerRulesBody()))
            {
                MWMechanics::DynamicStat<float> health = attackerStats.getHealth();
                health.setCurrent(health.getCurrent() - x);
                attackerStats.setHealth(health);
            }

            MWBase::Environment::get().getSoundManager()->playSound3D(
                attacker, ESM::RefId::stringRefId("Health Damage"), 1.0f, 1.0f);
        }
    }

    void reduceWeaponCondition(float damage, bool hit, MWWorld::Ptr& weapon, const MWWorld::Ptr& attacker)
    {
        if (weapon.isEmpty())
            return;

        // Finding 1788: the body on the simulator strikes the same blow and wears the same weapon, and its figure comes
        // back every two seconds. Worn here as well, a weapon near its end broke on the page some strokes early and was
        // put away, on both bodies.
        if (attacker == getPlayer() && MWMP::isClient() && MWMP::peerRulesBody())
            return;

        if (!hit)
            damage = 0.f;

        const bool weaphashealth = weapon.getClass().hasItemHealth(weapon);
        if (weaphashealth)
        {
            int weaphealth = weapon.getClass().getItemHealth(weapon);

            bool godmode
                = attacker == MWMechanics::getPlayer() && MWBase::Environment::get().getWorld()->getGodModeState();

            // weapon condition does not degrade when godmode is on
            if (!godmode)
            {
                const float fWeaponDamageMult = MWBase::Environment::get()
                                                    .getESMStore()
                                                    ->get<ESM::GameSetting>()
                                                    .find("fWeaponDamageMult")
                                                    ->mValue.getFloat();
                float x = std::max(1.f, fWeaponDamageMult * damage);

                weaphealth -= std::min(int(x), weaphealth);
                weapon.getCellRef().setCharge(weaphealth);
            }

            // Weapon broken? unequip it
            if (weaphealth == 0)
                weapon = *attacker.getClass().getInventoryStore(attacker).unequipItem(weapon);
        }
    }

    void adjustWeaponDamage(float& damage, const MWWorld::Ptr& weapon, const MWWorld::Ptr& attacker)
    {
        if (weapon.isEmpty())
            return;

        const bool weaphashealth = weapon.getClass().hasItemHealth(weapon);
        if (weaphashealth)
        {
            damage *= weapon.getClass().getItemNormalizedHealth(weapon);
        }

        static const float fDamageStrengthBase = MWBase::Environment::get()
                                                     .getESMStore()
                                                     ->get<ESM::GameSetting>()
                                                     .find("fDamageStrengthBase")
                                                     ->mValue.getFloat();
        static const float fDamageStrengthMult = MWBase::Environment::get()
                                                     .getESMStore()
                                                     ->get<ESM::GameSetting>()
                                                     .find("fDamageStrengthMult")
                                                     ->mValue.getFloat();
        damage *= fDamageStrengthBase
            + (attacker.getClass().getCreatureStats(attacker).getAttribute(ESM::Attribute::Strength).getModified()
                * fDamageStrengthMult * 0.1f);
    }

    void getHandToHandDamage(
        const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim, float& damage, bool& healthdmg, float attackStrength)
    {
        const MWWorld::ESMStore& store = *MWBase::Environment::get().getESMStore();
        static const float minstrike = store.get<ESM::GameSetting>().find("fMinHandToHandMult")->mValue.getFloat();
        static const float maxstrike = store.get<ESM::GameSetting>().find("fMaxHandToHandMult")->mValue.getFloat();
        damage = static_cast<float>(attacker.getClass().getSkill(attacker, ESM::Skill::HandToHand));
        damage *= minstrike + ((maxstrike - minstrike) * attackStrength);

        MWMechanics::CreatureStats& otherstats = victim.getClass().getCreatureStats(victim);
        healthdmg = otherstats.isParalyzed() || otherstats.getKnockedDown();
        bool isWerewolf = (attacker.getClass().isNpc() && attacker.getClass().getNpcStats(attacker).isWerewolf());

        // Options in the launcher's combo box: unarmedFactorsStrengthComboBox
        // 0 = Do not factor strength into hand-to-hand combat.
        // 1 = Factor into werewolf hand-to-hand combat.
        // 2 = Ignore werewolves.
        const int factorStrength = Settings::game().mStrengthInfluencesHandToHand;
        if (factorStrength == 1 || (factorStrength == 2 && !isWerewolf))
        {
            damage
                *= attacker.getClass().getCreatureStats(attacker).getAttribute(ESM::Attribute::Strength).getModified()
                / 40.0f;
        }

        if (isWerewolf)
        {
            healthdmg = true;
            // GLOB instead of GMST because it gets updated during a quest
            // Finding 596: on the sim peer that global is nobody's; the quest's value is the
            // character's. An avatar strikes with its owner's claws, and a werewolf NPC strikes an
            // avatar as hard as it would in that player's own game.
            const MWWorld::Ptr& whose = MWMP::isAvatar(attacker.getCellRef().getRefNum()) ? attacker : victim;
            const std::optional<float> own = MWMP::avatarClawMult(whose.getCellRef().getRefNum());
            damage *= own ? *own
                          : MWBase::Environment::get().getWorld()->getGlobalFloat(MWWorld::Globals::sWerewolfClawMult);
        }
        if (healthdmg)
        {
            static const float fHandtoHandHealthPer
                = store.get<ESM::GameSetting>().find("fHandtoHandHealthPer")->mValue.getFloat();
            damage *= fHandtoHandHealthPer;
        }

        // OT3-1093: NOT FROM THIS ENGINE'S OWN ROLL ON A PUPPET. A puppet is held by the sim peer, where
        // the player's avatar rolls the same blow again and only that roll lands; a punch sound from
        // this roll played a connect the peer then missed. The landed punch's fatigue drop plays it on
        // the puppet (puppet.lua MP_Stats); a miss plays vanilla's miss cue (SelfBlow).
        if (attacker == getPlayer() && MWMP::isPuppet(victim.getCellRef().getRefNum()))
            return;

        MWBase::SoundManager* sndMgr = MWBase::Environment::get().getSoundManager();
        auto& prng = MWBase::Environment::get().getWorld()->getPrng();
        if (isWerewolf)
        {
            const ESM::Sound* sound = store.get<ESM::Sound>().searchRandom("WolfHit", prng);
            if (sound)
                sndMgr->playSound3D(victim, sound->mId, 1.0f, 1.0f);
        }
        else if (!healthdmg)
        {
            static const std::array<ESM::RefId, 2> sounds
                = { ESM::RefId::stringRefId("Hand To Hand Hit"), ESM::RefId::stringRefId("Hand To Hand Hit 2") };
            sndMgr->playSound3D(victim, sounds[Misc::Rng::rollDice(sounds.size(), prng)], 1.0f, 1.0f);
        }
    }

    void applyFatigueLoss(const MWWorld::Ptr& attacker, const MWWorld::Ptr& weapon, float attackStrength)
    {
        // somewhat of a guess, but using the weapon weight makes sense
        const MWWorld::Store<ESM::GameSetting>& store
            = MWBase::Environment::get().getESMStore()->get<ESM::GameSetting>();
        static const float fFatigueAttackBase = store.find("fFatigueAttackBase")->mValue.getFloat();
        static const float fFatigueAttackMult = store.find("fFatigueAttackMult")->mValue.getFloat();
        static const float fWeaponFatigueMult = store.find("fWeaponFatigueMult")->mValue.getFloat();
        CreatureStats& stats = attacker.getClass().getCreatureStats(attacker);
        MWMechanics::DynamicStat<float> fatigue = stats.getFatigue();
        const float normalizedEncumbrance = attacker.getClass().getNormalizedEncumbrance(attacker);

        bool godmode = attacker == MWMechanics::getPlayer() && MWBase::Environment::get().getWorld()->getGodModeState();

        if (!godmode)
        {
            float fatigueLoss = fFatigueAttackBase + normalizedEncumbrance * fFatigueAttackMult;
            if (!weapon.isEmpty())
                fatigueLoss += weapon.getClass().getWeight(weapon) * attackStrength * fWeaponFatigueMult;
            fatigue.setCurrent(fatigue.getCurrent() - fatigueLoss);
            stats.setFatigue(fatigue);
        }
    }

    int getFightTerm(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)
    {
        const auto mechanicsManager = MWBase::Environment::get().getMechanicsManager();
        // Finding 1434: on a page the player's own calms count for the player, as the avatar's on the peer.
        const bool ownPage = MWMP::isClient() && target == getPlayer();
        // Backlog 145: toward the avatar itself when the target is one, not the peer's dummy.
        const bool avatar = target.getClass().isNpc() && MWMP::isAvatar(target.getCellRef().getRefNum());
        int disposition = actor.getClass().isNpc()
            ? mechanicsManager->getDerivedDisposition(actor, avatar ? target : MWWorld::Ptr())
            : 50;
        const MWMechanics::Stat<int> setting = actor.getClass().getCreatureStats(actor).getAiSetting(AiSetting::Fight);
        int base = setting.getBase();
        // Finding 620: this avatar's character calmed the actor from afar (mwmp/puppets.hpp avatarCalm).
        // Finding 1444: and whoever goes with that character is left alone with them (Saenus Lusius beside
        // Gualtierus Spurius).
        const MWWorld::Ptr calmer = avatar || ownPage ? target
            : MWMP::isSimPeer()                       ? getPlayerLeader(target)
                                                      : MWWorld::Ptr();
        if (!calmer.isEmpty())
            if (const auto calm
                = MWMP::avatarCalm(calmer.getCellRef().getRefNum(), actor.getCellRef().getRefId()))
                base = std::min(base, *calm);
        int fight = base + (setting.getModified() - setting.getBase())
            + static_cast<int>(
                getFightDistanceBias(actor, target) + getFightDispositionBias(static_cast<float>(disposition)));
        // MP: a crime this avatar committed in front of the actor (kept per character, not on
        // the shared Fight setting: mwmp/puppets.hpp addAvatarGrudge).
        if (avatar)
            fight += MWMP::avatarGrudge(actor.getCellRef().getRefNum(), target.getCellRef().getRefNum());

        return fight;
    }

    float getFightDispositionBias(float disposition)
    {
        static const float fFightDispMult = MWBase::Environment::get()
                                                .getESMStore()
                                                ->get<ESM::GameSetting>()
                                                .find("fFightDispMult")
                                                ->mValue.getFloat();
        return ((50.f - disposition) * fFightDispMult);
    }

    float getFightDistanceBias(const MWWorld::Ptr& actor1, const MWWorld::Ptr& actor2)
    {
        osg::Vec3f pos1(actor1.getRefData().getPosition().asVec3());
        osg::Vec3f pos2(actor2.getRefData().getPosition().asVec3());

        float d = getAggroDistance(actor1, pos1, pos2);

        static const int iFightDistanceBase = MWBase::Environment::get()
                                                  .getESMStore()
                                                  ->get<ESM::GameSetting>()
                                                  .find("iFightDistanceBase")
                                                  ->mValue.getInteger();
        static const float fFightDistanceMultiplier = MWBase::Environment::get()
                                                          .getESMStore()
                                                          ->get<ESM::GameSetting>()
                                                          .find("fFightDistanceMultiplier")
                                                          ->mValue.getFloat();

        return (iFightDistanceBase - fFightDistanceMultiplier * d);
    }

    float getAggroDistance(const MWWorld::Ptr& actor, const osg::Vec3f& lhs, const osg::Vec3f& rhs)
    {
        if (canActorMoveByZAxis(actor))
            return distanceIgnoreZ(lhs, rhs);
        return distance(lhs, rhs);
    }

    bool isAggressionCapable(const MWWorld::Ptr& actor)
    {
        // Immobile creatures can enter combat, but are never aggressive
        if (!actor.getClass().isMobile(actor))
            return false;

        const MWWorld::Class& actorClass = actor.getClass();
        MagicEffects magEffects = actorClass.getCreatureStats(actor).getMagicEffects();

        // Actor isn't aggressive if a calm effect is active, as it would cause combat to cycle on/off
        // when combat is activated here and then canceled by the calm effect
        if ((actorClass.isNpc() && magEffects.getOrDefault(ESM::MagicEffect::CalmHumanoid).getMagnitude() > 0)
            || (!actorClass.isNpc() && magEffects.getOrDefault(ESM::MagicEffect::CalmCreature).getMagnitude() > 0))
            return false;

        return true;
    }

    bool isAggressive(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)
    {
        // If already in combat with target, consider aggressive
        if (actor.getClass().getCreatureStats(actor).getAiSequence().isInCombat(target))
            return true;

        if (!isAggressionCapable(actor))
            return false;

        // OT3-1454: a clan vampire spares an avatar of its clan, and Marara any vampire (finding 980;
        // mwmp/clanlair.hpp). Their scripts read the peer's own player, so the shared Fight says 90.
        // Finding 1434: and on a page the player themselves: the peer's shared 90 is laid on its copies.
        const bool ownPage = MWMP::isClient() && target == getPlayer();
        if (ownPage || (target != getPlayer() && MWMP::isAvatar(target.getCellRef().getRefNum())))
        {
            const ESM::RefId script = actor.getClass().getScript(actor);
            // Finding 982: the clan has cast this character out (server clanout.ts): attacked on sight.
            const std::optional<int> clan = MWMP::avatarCalm(target.getCellRef().getRefNum(), script);
            if (clan && *clan >= 100)
                return true;
            const auto& spells = target.getClass().getCreatureStats(target).getSpells();
            if (script.is<ESM::StringRefId>()
                && MWMP::vampireSpares(script.getRefIdString(),
                    [&](std::string_view id) { return spells.hasSpell(ESM::RefId::stringRefId(id)); }))
                return false;
        }

        // Aggression is easier if the target is a werewolf
        int fight = getFightTerm(actor, target);
        if (actor.getClass().isNpc() && target.getClass().isNpc())
        {
            // OT3-348: an avatar is known by its OWN character's flag (the peer's global is 0).
            const bool avatar = target != getPlayer() && MWMP::isAvatar(target.getCellRef().getRefNum());
            if (target.getClass().getNpcStats(target).isWerewolf()
                || (avatar && MWMP::isAvatarKnownWerewolf(target.getCellRef().getRefNum()))
                || (!avatar && isPlayerOrAvatar(target)
                    && MWBase::Environment::get().getWorld()->getGlobalInt(MWWorld::Globals::sPCKnownWerewolf)))
            {
                const ESM::GameSetting* iWerewolfFightMod
                    = MWBase::Environment::get().getESMStore()->get<ESM::GameSetting>().find("iWerewolfFightMod");
                fight += iWerewolfFightMod->mValue.getInteger();
            }
        }

        return (fight >= 100);
    }

    float getDistanceToBounds(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)
    {
        osg::Vec3f actorPos(actor.getRefData().getPosition().asVec3());
        osg::Vec3f targetPos(target.getRefData().getPosition().asVec3());
        MWBase::World* world = MWBase::Environment::get().getWorld();

        float dist = (targetPos - actorPos).length();
        dist -= world->getHalfExtents(actor).y();
        dist -= world->getHalfExtents(target).y();
        return dist;
    }

    float getMeleeWeaponReach(const MWWorld::Ptr& actor, const MWWorld::Ptr& weapon)
    {
        MWBase::World* world = MWBase::Environment::get().getWorld();
        const MWWorld::Store<ESM::GameSetting>& store = world->getStore().get<ESM::GameSetting>();
        const float fCombatDistance = store.find("fCombatDistance")->mValue.getFloat();
        if (!weapon.isEmpty())
            return fCombatDistance * weapon.get<ESM::Weapon>()->mBase->mData.mReach;
        if (actor.getClass().isNpc())
            return fCombatDistance * store.find("fHandToHandReach")->mValue.getFloat();
        return fCombatDistance;
    }

    float avatarMeleeSlack(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target)
    {
        // OT3-1081 (mwmp/meleelag.hpp): a player's avatar on the sim peer, never an NPC or the dummy.
        if (attacker.isEmpty() || target.isEmpty() || attacker == getPlayer()
            || !MWMP::isAvatar(attacker.getCellRef().getRefNum()))
            return 0.f;
        return MWMP::meleeLagSlack(target.getClass().getCurrentSpeed(target));
    }

    bool isInMeleeReach(const MWWorld::Ptr& actor, const MWWorld::Ptr& target, const float reach)
    {
        const float heightDiff = actor.getRefData().getPosition().pos[2] - target.getRefData().getPosition().pos[2];
        return std::abs(heightDiff) < reach && getDistanceToBounds(actor, target) < reach;
    }

    bool avatarSawInReach(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target, float reach,
        const osg::Vec3f* facing, float sinHalf, float* dist)
    {
        if (attacker.isEmpty() || target.isEmpty() || !MWMP::keepsTrails())
            return false;
        const float line = MWMP::lineOfAvatar(attacker.getCellRef().getRefNum());
        const ESM::RefNum body = target.getCellRef().getRefNum();
        if (line <= 0.f || MWMP::isAvatar(body))
            return false;
        const MWMP::Trail* trail = MWMP::trailOf(body);
        if (trail == nullptr)
            return false;
        const MWBase::World* world = MWBase::Environment::get().getWorld();
        const osg::Vec3f from(attacker.getRefData().getPosition().asVec3());
        const osg::Vec3f now(target.getRefData().getPosition().asVec3());
        const float halves = world->getHalfExtents(attacker).y() + world->getHalfExtents(target).y();
        const float most = reach + MWMP::MeleeLag::kBase; // the avatar's own place is a little old here too
        return trail->lately(Misc::steadySeconds(), line + MWMP::LagRewind::kPictureMost, now.x(), now.y(), now.z(),
            [&](float x, float y, float z) {
                const osg::Vec3f way = osg::Vec3f(x, y, z) - from;
                const float off = way.length() - halves; // as getDistanceToBounds
                if (std::abs(way.z()) >= most || off >= most)
                    return false;
                if (facing != nullptr
                    && !MWMP::inMeleeArc(way.x(), way.y(), facing->x(), facing->y(), sinHalf, MWMP::MeleeLag::kBase))
                    return false;
                if (dist != nullptr)
                    *dist = off;
                return true;
            });
    }

    std::pair<MWWorld::Ptr, osg::Vec3f> getHitContact(const MWWorld::Ptr& actor, float reach)
    {
        // Lasciate ogne speranza, voi ch'entrate
        MWWorld::Ptr result;
        osg::Vec3f hitPos;
        float minDist = std::numeric_limits<float>::max();
        MWBase::World* world = MWBase::Environment::get().getWorld();
        const MWWorld::Store<ESM::GameSetting>& store = world->getStore().get<ESM::GameSetting>();

        // These GMSTs are not in degrees. They're tolerance angle sines multiplied by 90.
        // With the default values of 60, the actual tolerance angles are roughly 41.8 degrees.
        // Don't think too hard about it. In this place, thinking can cause permanent damage to your mental health.
        const float fCombatAngleXY = store.find("fCombatAngleXY")->mValue.getFloat() / 90.f;
        const float fCombatAngleZ = store.find("fCombatAngleZ")->mValue.getFloat() / 90.f;

        const ESM::Position& posdata = actor.getRefData().getPosition();
        const osg::Vec3f actorPos(posdata.asVec3());
        const osg::Vec3f actorDirXY = osg::Quat(posdata.rot[2], osg::Vec3(0, 0, -1)) * osg::Vec3f(0, 1, 0);
        // Only the player can look up, apparently -- and on the sim peer a player's AVATAR,
        // which carries the owner's pitch (avatar.lua applies it; rotateObject keeps rot[0] on
        // actors). With 0 here the avatar could never hit anything whose head sits more than
        // ~42 degrees below its eye level: a scrib at 60 u, 51 swings, hp 8 -> 8 (backlog 487),
        // while rats and foragers -- tall enough -- died.
        const bool playerLike = isPlayerOrAvatar(actor);
        const float actorVerticalAngle = playerLike ? -std::sin(posdata.rot[0]) : 0.f;
        const float actorEyeLevel = world->getHalfExtents(actor, true).z() * 2.f * 0.85f;
        const osg::Vec3f actorEyePos{ actorPos.x(), actorPos.y(), actorPos.z() + actorEyeLevel };
        const bool canMoveByZ = canActorMoveByZAxis(actor);

        // The player can target any active actor, non-playable actors only target their targets.
        // The avatar has no AI of its own (avatar.lua enableAI(false)): its combat-target list
        // holds only whoever attacked it, so a standing mark that never bit was untargetable.
        std::vector<MWWorld::Ptr> targets;
        if (!playerLike)
            actor.getClass().getCreatureStats(actor).getAiSequence().getCombatTargets(targets);
        else
            MWBase::Environment::get().getMechanicsManager()->getActorsInRange(
                actorPos, static_cast<float>(Settings::game().mActorsProcessingRange), targets);

        // WHY A SWING FOUND NOTHING, on the sim peer (#158: avatars killed every creature and
        // never touched an NPC -- 100+ swings from 51 u, not one hit line on the peer). Each
        // actor near an avatar's empty swing is logged with the check that ruled it out.
        const bool whyNot = actor != getPlayer() && MWMP::isAvatar(actor.getCellRef().getRefNum());
        std::string rejected;
        const auto reject = [&](const MWWorld::Ptr& t, const char* why, float d) {
            if (whyNot && d < 400.f)
                rejected += " " + t.getCellRef().getRefId().toDebugString() + "@" + std::to_string(static_cast<int>(d)) + ":" + why;
        };
        // THE SIM PEER'S OWN PLAYER IS A DUMMY: a god-mode body parked at the start that nobody
        // sees. As the nearest actor in the arc it took every blow aimed at a player standing
        // there (#159 s66: '"player"@-55' beside the victim's avatar; 20 swings, no damage).
        static const bool sHeadlessPeer = std::getenv("OPENMW_HEADLESS") != nullptr;
        const MWWorld::Ptr peerDummy = sHeadlessPeer ? getPlayer() : MWWorld::Ptr();
        bool lagged = false; // OT3-1081: the chosen body was in only within the lag slack
        float laggedSlack = 0.f;
        for (MWWorld::Ptr& target : targets)
        {
            if (actor == target || target.getClass().getCreatureStats(target).isDead())
                continue;
            if (sHeadlessPeer && target == peerDummy)
                continue;
            // OT3-3714: not drawn on this page, and it stands here where it no longer is. Never on the simulator.
            if (MWMP::masterUnshown(target.getCellRef().getRefNum()))
                continue;
            // OT3-268: a body in another phase is not there for this swing. On the sim peer a
            // phase-only variant stands where its original does; without this an avatar in the
            // variant's phase struck the original (and one outside it struck the variant).
            // Untagged actors meet everyone, so an unphased world is unchanged.
            if (!MWMP::phasesMeet(actor.getCellRef().getRefNum(), target.getCellRef().getRefNum()))
            {
                // The real distance: 0 made every body of another phase in range the nearest one, and the
                // empty swing was blamed on it (combatstats.ts whiffReason).
                if (whyNot)
                    reject(target, "phase", getDistanceToBounds(actor, target));
                continue;
            }
            // OT3-875: nor is a body in another held interior standing at the same coordinates.
            if (!MWMP::roomsMeet(actor, target))
            {
                if (whyNot)
                    reject(target, "room", getDistanceToBounds(actor, target));
                continue;
            }

            // OT3-1081: an avatar's swing forgives the lag the player aimed through (bounded, 0 for
            // anyone else: vanilla).
            const float slack = whyNot ? avatarMeleeSlack(actor, target) : 0.f;
            float dist = getDistanceToBounds(actor, target);
            // Finding 1919: or it stood in reach and in front when the player saw it, over a slow line.
            bool seen = false;
            const auto sawIt = [&] {
                return seen = whyNot && avatarSawInReach(actor, target, reach, &actorDirXY, fCombatAngleXY, &dist);
            };
            if (!isInMeleeReach(actor, target, reach + slack) && !sawIt())
            {
                reject(target, "reach", dist);
                continue;
            }

            const osg::Vec3f targetPos(target.getRefData().getPosition().asVec3());

            // Horizontal angle checks.
            osg::Vec2f actorToTargetXY{ targetPos.x() - actorPos.x(), targetPos.y() - actorPos.y() };
            const osg::Vec2f actorToTargetRaw = actorToTargetXY;
            actorToTargetXY.normalize();

            // Use dot product to check if the target is behind first...
            const bool behind = actorToTargetXY.x() * actorDirXY.x() + actorToTargetXY.y() * actorDirXY.y() <= 0.f;
            // And then perp dot product to calculate the hit angle sine.
            // This gives us a horizontal hit range of [-asin(fCombatAngleXY / 90); asin(fCombatAngleXY / 90)]
            const bool wide = !behind
                && std::abs(actorToTargetXY.x() * actorDirXY.y() - actorToTargetXY.y() * actorDirXY.x()) > fCombatAngleXY;
            // OT3-1081: within `slack` of the arc counts for an avatar (mwmp/meleelag.hpp inMeleeArc).
            if ((behind || wide) && !seen
                && !(slack > 0.f
                    && MWMP::inMeleeArc(actorToTargetRaw.x(), actorToTargetRaw.y(), actorDirXY.x(), actorDirXY.y(),
                        fCombatAngleXY, slack))
                && !sawIt())
            {
                reject(target, behind ? "behind" : "angleXY", dist);
                continue;
            }

            // Finding 961: a friend or a stranger in the way (or their summon) is not who the player
            // swings at, and the blow would be refused: it goes to whoever stands behind.
            if (whyNot && strikePassesBy(actor, target))
            {
                reject(target, "spared", dist);
                continue;
            }

            // OT3-1416: a body inside vanilla's reach and arc outranks one only the lag slack let in
            // (a friend's avatar overlapping the swinger), nearer first among equals.
            const bool inVanilla = !behind && !wide && isInMeleeReach(actor, target, reach);
            if (!MWMP::meleeContactBetter(inVanilla, dist, !result.isEmpty(), !lagged, minDist))
            {
                reject(target, "farther", dist);
                continue;
            }

            // Vertical angle checks. Nice cliff racer hack, Todd.
            if (!canMoveByZ)
            {
                // The idea is that the body should always be possible to hit.
                // fCombatAngleZ is the tolerance for hitting the target's feet or head.
                osg::Vec3f actorToTargetFeet = targetPos - actorEyePos;
                osg::Vec3f actorToTargetHead = actorToTargetFeet;
                actorToTargetFeet.normalize();
                actorToTargetHead.z() += world->getHalfExtents(target, true).z() * 2.f;
                actorToTargetHead.normalize();

                if (actorVerticalAngle - actorToTargetHead.z() > fCombatAngleZ
                    || actorVerticalAngle - actorToTargetFeet.z() < -fCombatAngleZ)
                {
                    reject(target, "angleZ", dist);
                    continue;
                }
            }

            // Gotta use physics somehow!
            if (!world->getLOS(actor, target))
            {
                reject(target, "los", dist);
                continue;
            }

            minDist = dist;
            result = target;
            // OT3-1081: say when only the lag slack let it in (a live read of how much it is used).
            lagged = !inVanilla;
            laggedSlack = slack;
        }
        if (whyNot && lagged && !result.isEmpty())
            Log(Debug::Info) << "[mp] avatar swing met " << result.getCellRef().getRefId().toDebugString()
                             << " within the lag slack: dist=" << static_cast<int>(minDist) << " reach="
                             << static_cast<int>(reach) << " slack=" << static_cast<int>(laggedSlack)
                             << " by=#" << MWMP::avatarPlayer(actor.getCellRef().getRefNum());

        if (whyNot && result.isEmpty())
            Log(Debug::Info) << "[mp] avatar swing found nothing: " << targets.size() << " in range,"
                             << (rejected.empty() ? " none within 400" : rejected)
                             << " by=#" << MWMP::avatarPlayer(actor.getCellRef().getRefNum());

        // This hit position is currently used for spawning the blood effect.
        // Morrowind does this elsewhere, but roughly at the same time
        // and it would be hard to track the original hit results outside of this function
        // without code duplication
        // OT3-1202: the point goes on the victim's body (an ellipse of its half extents turned by its
        // yaw, mwmp/hitcontact.hpp), not on a plane halfExtents.y() out whatever the angle, which on a
        // long creature struck from the flank hung the blood 1-2 m in the air. Same random spread:
        // across the line of the blow and 25%-85% of the height (the box top floats over a low back).
        if (!result.isEmpty())
        {
            const osg::Vec3f resultPos(result.getRefData().getPosition().asVec3());
            const osg::Vec3f h = world->getHalfExtents(result);
            const osg::Vec3f toActor = actorPos - resultPos;
            const float side = Misc::Rng::deviate(0.f, 0.25f, world->getPrng()) * 2.f;
            const float height = Misc::Rng::deviate(0.55f, 0.3f, world->getPrng());
            const auto p = MWMP::HitContact::bodyContact({ resultPos.x(), resultPos.y(), resultPos.z() },
                result.getRefData().getPosition().rot[2], { h.x(), h.y(), h.z() },
                { toActor.x(), toActor.y(), 0.f }, side, height);
            hitPos = osg::Vec3f(p.x, p.y, p.z);
        }

        return std::make_pair(result, hitPos);
    }

    bool friendlyHit(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target, bool complain)
    {
        // MP: an avatar striking its own companion is a friendly hit too (the peer's dummy
        // has no companions; the avatars do).
        if (!isPlayerOrAvatar(attacker))
            return false;

        std::set<MWWorld::Ptr> followersAttacker;
        MWBase::Environment::get().getMechanicsManager()->getActorsSidingWith(attacker, followersAttacker);
        const bool leads = followersAttacker.find(target) != followersAttacker.end();
        // OT3-1063 (finding 018): a member of the leader's party strikes it (mwmp/friendlyfire.hpp).
        int attackerParty = 0;
        std::vector<int> leaderParties;
        if (!leads)
        {
            const int attackerPlayer = MWMP::avatarPlayer(attacker.getCellRef().getRefNum());
            attackerParty = attackerPlayer > 0 ? MWMP::partyOfPlayer(attackerPlayer) : 0;
            if (attackerParty > 0)
            {
                std::set<MWWorld::Ptr> sidesWith;
                MWBase::Environment::get().getMechanicsManager()->getActorsSidingWith(target, sidesWith);
                for (const MWWorld::Ptr& ally : sidesWith)
                {
                    const int player = ally == attacker ? 0 : MWMP::avatarPlayer(ally.getCellRef().getRefNum());
                    if (player > 0)
                        leaderParties.push_back(MWMP::partyOfPlayer(player));
                }
            }
        }
        const MWMP::FriendlyBy by = MWMP::friendlyBy(leads, attackerParty, leaderParties);
        if (by == MWMP::FriendlyBy::None)
            return false;
        // Finding 525: two party members in a duel are opponents, and so are their followers; and a
        // follower that turned on its own leader is no friend of the leader's party.
        if (by == MWMP::FriendlyBy::Party && playerSidesMayFight(target, attacker))
            return false;

        MWMechanics::CreatureStats& statsTarget = target.getClass().getCreatureStats(target);
        if (statsTarget.getAiSequence().isInCombat())
            return true;
        // The leader's own 4th blow turns it, as vanilla. A friend's never does (finding 525).
        if (by == MWMP::FriendlyBy::Leader)
        {
            statsTarget.friendlyHit();
            if (statsTarget.getFriendlyHits() >= 4)
                return false;
        }

        if (complain)
            MWBase::Environment::get().getDialogueManager()->say(target, ESM::RefId::stringRefId("hit"));
        return true;
    }

}
