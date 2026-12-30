#ifndef OPENMW_MECHANICS_COMBAT_H
#define OPENMW_MECHANICS_COMBAT_H

#include <utility>

namespace osg
{
    class Vec3f;
}

namespace MWWorld
{
    class Ptr;
}

namespace MWMechanics
{

    bool applyOnStrikeEnchantment(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim, const MWWorld::Ptr& object,
        const osg::Vec3f& hitPosition, const bool fromProjectile = false);

    /// @return can we block the attack?
    bool blockMeleeAttack(const MWWorld::Ptr& attacker, const MWWorld::Ptr& blocker, const MWWorld::Ptr& weapon,
        float damage, float attackStrength);

    /// @return does normal weapon resistance and weakness apply to the weapon?
    bool isNormalWeapon(const MWWorld::Ptr& weapon);

    void resistNormalWeapon(
        const MWWorld::Ptr& actor, const MWWorld::Ptr& attacker, const MWWorld::Ptr& weapon, float& damage);

    void applyWerewolfDamageMult(const MWWorld::Ptr& actor, const MWWorld::Ptr& weapon, float& damage);

    /// @note for a thrown weapon, \a weapon == \a projectile, for bows/crossbows, \a projectile is the arrow/bolt
    /// @note \a victim may be empty (e.g. for a hit on terrain), a non-actor (environment objects) or an actor
    void projectileHit(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim, MWWorld::Ptr weapon,
        const MWWorld::Ptr& projectile, const osg::Vec3f& hitPosition, float attackStrength);

    /// The two terms a hit chance is made of (OT3-1085): what the roll was made from, for the sim peer's
    /// '[mp] avatar hit roll' line. `defended` is false when the victim's evasion was not counted
    /// (knocked down, paralysed, unaware of the attacker, or its fatigue below 0).
    struct HitChanceTerms
    {
        float mAttack = 0.f;
        float mDefense = 0.f;
        bool mDefended = false;
    };

    /// Get the chance (in percent) for \a attacker to successfully hit \a victim with a given weapon skill value
    float getHitChance(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim, int skillValue,
        HitChanceTerms* terms = nullptr);

    /// Applies damage to attacker based on the victim's elemental shields.
    void applyElementalShields(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim);

    /// @param damage Unmitigated weapon damage of the attack
    /// @param hit Was the attack successful?
    /// @param weapon The weapon used.
    /// @note if the weapon is unequipped as result of condition damage, a new Ptr will be assigned to \a weapon.
    void reduceWeaponCondition(float damage, bool hit, MWWorld::Ptr& weapon, const MWWorld::Ptr& attacker);

    /// Adjust weapon damage based on its condition. A used weapon will be less effective.
    void adjustWeaponDamage(float& damage, const MWWorld::Ptr& weapon, const MWWorld::Ptr& attacker);

    void getHandToHandDamage(
        const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim, float& damage, bool& healthdmg, float attackStrength);

    /// Apply the fatigue loss incurred by attacking with the given weapon (weapon may be empty = hand-to-hand)
    void applyFatigueLoss(const MWWorld::Ptr& attacker, const MWWorld::Ptr& weapon, float attackStrength);

    int getFightTerm(const MWWorld::Ptr& actor, const MWWorld::Ptr& target);
    float getFightDispositionBias(float disposition);
    float getFightDistanceBias(const MWWorld::Ptr& actor1, const MWWorld::Ptr& actor2);
    float getAggroDistance(const MWWorld::Ptr& actor, const osg::Vec3f& lhs, const osg::Vec3f& rhs);
    bool isAggressionCapable(const MWWorld::Ptr& actor);
    bool isAggressive(const MWWorld::Ptr& actor, const MWWorld::Ptr& target);

    // Cursed distance calculation used for combat proximity and hit checks in Morrowind
    float getDistanceToBounds(const MWWorld::Ptr& actor, const MWWorld::Ptr& target);

    float getMeleeWeaponReach(const MWWorld::Ptr& actor, const MWWorld::Ptr& weapon);

    /// OT3-1081: how far past vanilla's reach and arc a player's AVATAR may meet `target` on the sim
    /// peer (the lag the player aimed through, mwmp/meleelag.hpp); 0 for any other attacker.
    float avatarMeleeSlack(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target);

    bool isInMeleeReach(const MWWorld::Ptr& actor, const MWWorld::Ptr& target, const float reach);

    /// Finding 1919 (OT3-3089, mwmp/lagrewind.hpp): on the sim peer, did `target` stand within `reach` of a player's
    /// AVATAR a moment ago, when that player saw it there over a slow line? With `facing` (a unit vector) also inside
    /// the arc `sinHalf`. `dist`: how far off it was then. False for any other attacker, against a player, and while
    /// [rules] forgivenLineMs is 0.
    bool avatarSawInReach(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target, float reach,
        const osg::Vec3f* facing = nullptr, float sinHalf = 1.f, float* dist = nullptr);

    // Similarly cursed hit target selection
    std::pair<MWWorld::Ptr, osg::Vec3f> getHitContact(const MWWorld::Ptr& actor, float reach);

    bool friendlyHit(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target, bool complain);
}

#endif
