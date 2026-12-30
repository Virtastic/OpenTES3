#include "actorutil.hpp"

#include <algorithm>
#include <cstdlib>
#include <limits>
#include <string_view>
#include <utility>

#include "../mwbase/environment.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/player.hpp"
#include "../mwworld/simanchorgrid.hpp"
#include "../mwworld/worldmodel.hpp"
#include "../mwmp/bodypass.hpp"
#include "../mwmp/donewith.hpp"
#include "../mwmp/farbeasts.hpp"
#include "../mwmp/playersides.hpp"
#include "../mwmp/puppets.hpp"
#include "../mwmp/strikehold.hpp"

#include <components/settings/values.hpp>

#include "../mwmechanics/aifollow.hpp"
#include "../mwmechanics/aipackage.hpp"
#include "../mwmechanics/aisequence.hpp"
#include "../mwmechanics/creaturestats.hpp"
#include "../mwmechanics/npcstats.hpp"
#include "../mwmechanics/magiceffects.hpp"

#include <components/esm3/loadcrea.hpp>
#include <components/esm3/loadgmst.hpp>
#include <components/esm3/loadmgef.hpp>
#include <components/esm3/loadnpc.hpp>
#include <components/esm3/loadskil.hpp>

namespace MWMechanics
{
    MWWorld::Ptr getPlayer()
    {
        return MWBase::Environment::get().getWorld()->getPlayerPtr();
    }

    bool isPlayerInCombat()
    {
        return MWBase::Environment::get().getWorld()->getPlayer().isInCombat();
    }

    bool canActorMoveByZAxis(const MWWorld::Ptr& actor)
    {
        MWBase::World* world = MWBase::Environment::get().getWorld();
        return (actor.getClass().canSwim(actor) && world->isSwimming(actor)) || world->isFlying(actor);
    }

    bool hasWaterWalking(const MWWorld::Ptr& actor)
    {
        const MWMechanics::MagicEffects& effects = actor.getClass().getCreatureStats(actor).getMagicEffects();
        return effects.getOrDefault(ESM::MagicEffect::WaterWalking).getMagnitude() > 0;
    }

    bool isTargetMagicallyHidden(const MWWorld::Ptr& actor)
    {
        const MagicEffects& magicEffects = actor.getClass().getCreatureStats(actor).getMagicEffects();
        return (magicEffects.getOrDefault(ESM::MagicEffect::Invisibility).getMagnitude() > 0)
            || (magicEffects.getOrDefault(ESM::MagicEffect::Chameleon).getMagnitude() >= 75);
    }

    float nearestSimDistanceSqr(const osg::Vec3f& actorPos)
    {
        MWBase::World* world = MWBase::Environment::get().getWorld();
        const float best = (world->getPlayerPtr().getRefData().getPosition().asVec3() - actorPos).length2();
        // Horizontal plane only: an actor up a tower or down a cave must not read as out of
        // range on height alone.
        const MWWorld::SimAnchorGrid& anchors = world->getSimAnchorGrid();
        if (anchors.empty())
            return best;
        // OT3-288: only the anchors in the 3x3 cells around the actor, which is exact for any
        // value up to a cell (see SimAnchorGrid). Every caller compares against the actors
        // processing range, so while that fits in a cell the answer they act on is unchanged; a
        // larger range takes the full loop.
        const float range = static_cast<float>(Settings::game().mActorsProcessingRange);
        if (range <= MWWorld::SimAnchorGrid::sCellSize)
            return std::min(best, anchors.nearestNearbySqr(actorPos));
        return std::min(best, anchors.nearestAllSqr(actorPos));
    }

    bool isPlayerOrAvatar(const MWWorld::Ptr& actor)
    {
        if (actor.isEmpty())
            return false;
        if (actor == getPlayer())
            return true;
        return MWMP::isAvatar(actor.getCellRef().getRefNum());
    }

    MWWorld::Ptr getPlayerLeader(const MWWorld::Ptr& actor)
    {
        if (actor.isEmpty() || !actor.getClass().isActor())
            return MWWorld::Ptr();
        for (const auto& package : actor.getClass().getCreatureStats(actor).getAiSequence())
        {
            if (!package->sideWithTarget())
                continue;
            const MWWorld::Ptr target = package->getTarget();
            if (isPlayerOrAvatar(target))
                return target;
        }
        return MWWorld::Ptr();
    }

    namespace
    {
        // The bodies `actor` serves (playerSide). A summon serves its summoner whatever its packages
        // say. A follower that is fighting its own leader has turned on it: it is on nobody's side,
        // so the leader's friends may fight it and it them.
        std::vector<MWWorld::Ptr> mastersOf(const MWWorld::Ptr& actor)
        {
            std::vector<MWWorld::Ptr> masters;
            if (actor.isEmpty() || !actor.getClass().isActor())
                return masters;
            const ESM::RefNum summoner = MWMP::summonerOf(actor.getCellRef().getRefNum());
            if (summoner.isSet())
            {
                const MWWorld::Ptr master = MWBase::Environment::get().getWorldModel()->getPtr(summoner);
                if (!master.isEmpty())
                    masters.push_back(master);
                return masters;
            }
            const AiSequence& ai = actor.getClass().getCreatureStats(actor).getAiSequence();
            for (const auto& package : ai)
            {
                if (!package->sideWithTarget())
                    continue;
                const MWWorld::Ptr target = package->getTarget();
                if (!target.isEmpty() && !ai.isInCombat(target))
                    masters.push_back(target);
            }
            return masters;
        }

        // The part of forkrule.lua the engine can read (mwmp/strikehold.hpp). `target` is an actor.
        MWMP::StrikeVictim strikeVictimOf(const MWWorld::Ptr& target)
        {
            MWMP::StrikeVictim victim;
            victim.placed = target.getCellRef().getRefNum().hasContentFile();
            const CreatureStats& stats = target.getClass().getCreatureStats(target);
            victim.dead = stats.isDead();
            victim.respawning = target.getClass().isNpc()
                ? (target.get<ESM::NPC>()->mBase->mFlags & ESM::NPC::Respawn) != 0
                : (target.get<ESM::Creature>()->mBase->mFlags & ESM::Creature::Respawn) != 0;
            victim.fight = static_cast<int>(stats.getAiSetting(AiSetting::Fight).getModified());
            return victim;
        }
    }

    int playerSide(const MWWorld::Ptr& actor)
    {
        if (!MWMP::isSimPeer() || actor.isEmpty())
            return 0;
        return MWMP::playerSideOf(
            actor, [](const MWWorld::Ptr& body) { return MWMP::avatarPlayer(body.getCellRef().getRefNum()); },
            [](const MWWorld::Ptr& body) { return mastersOf(body); });
    }

    void noteFallen(const MWWorld::Ptr& actor, const MWWorld::Ptr& body)
    {
        // Not what fights for another player: that is a duel.
        if (MWMP::deathEndsAggro() && !actor.isEmpty() && !body.isEmpty()
            && MWMP::isAvatar(body.getCellRef().getRefNum()) && playerSide(actor) == 0)
            MWMP::noteDoneWith(actor.getCellRef().getRefNum(), body.getCellRef().getRefNum());
    }

    bool doneWithSide(const MWWorld::Ptr& actor, const MWWorld::Ptr& other)
    {
        const ESM::RefNum enemy = actor.getCellRef().getRefNum();
        if (!MWMP::anyDoneWith(enemy))
            return false;
        const MWWorld::Ptr player
            = MWMP::isAvatar(other.getCellRef().getRefNum()) ? other : getPlayerLeader(other);
        return !player.isEmpty() && MWMP::isDoneWith(enemy, player.getCellRef().getRefNum());
    }

    void noteSummonBlow(const MWWorld::Ptr& victim, const MWWorld::Ptr& attacker)
    {
        if (!MWMP::anyDoneWith(victim.getCellRef().getRefNum()))
            return;
        const ESM::RefNum summoner = MWMP::summonerOf(attacker.getCellRef().getRefNum());
        if (!summoner.isSet() || !MWMP::isAvatar(summoner))
            return;
        // What the dead had summoned fights on until it goes with its spell.
        const MWWorld::Ptr master = MWBase::Environment::get().getWorldModel()->getPtr(summoner);
        if (!master.isEmpty() && !master.getClass().getCreatureStats(master).isDead())
            MWMP::endDoneWith(victim.getCellRef().getRefNum(), summoner);
    }

    void tickFallen(float duration)
    {
        static float sSince = 0.f;
        sSince += duration;
        if (sSince < 1.f)
            return;
        const float seconds = std::exchange(sSince, 0.f);
        const auto there = [](const MWWorld::Ptr& ptr) {
            return !ptr.isEmpty() && ptr.isInCell() && ptr.getCellRef().getCount() > 0;
        };
        MWMP::tickDoneWith(seconds, [&](ESM::RefNum enemy, ESM::RefNum avatar) {
            const auto worldModel = MWBase::Environment::get().getWorldModel();
            const MWWorld::Ptr body = worldModel->getPtr(avatar);
            if (!there(body))
                return MWMP::Meeting::Unknown;
            const MWWorld::Ptr actor = worldModel->getPtr(enemy);
            if (!there(actor))
                return MWMP::Meeting::Apart;
            if (actor.getClass().getCreatureStats(actor).isDead())
                return MWMP::Meeting::Dead;
            if (!MWMP::roomsMeet(actor, body))
                return MWMP::Meeting::Apart;
            const float range = static_cast<float>(Settings::game().mActorsProcessingRange);
            const osg::Vec3f way = actor.getRefData().getPosition().asVec3() - body.getRefData().getPosition().asVec3();
            return body.getCell()->isExterior() && way.length2() > range * range ? MWMP::Meeting::Apart
                                                                                : MWMP::Meeting::Near;
        });
    }

    int bodyMaster(const MWWorld::Ptr& actor)
    {
        if (!MWMP::isClient())
            return playerSide(actor);
        if (actor.isEmpty())
            return 0;
        if (actor == getPlayer())
            return MWMP::kOwnMaster;
        const ESM::RefNum ref = actor.getCellRef().getRefNum();
        if (MWMP::isPlayerPuppet(ref))
            return MWMP::playerOfPuppet(ref);
        // What the simulator said (actors.lua ActorEquip `serves`). Its copy here knows no summoner and holds no package.
        if (const int player = MWMP::servedPlayer(ref); player > 0)
            return player == MWMP::localPlayer() ? MWMP::kOwnMaster : player;
        // Else the follow a player claimed stands on the copy (scripts/mp/actors.lua MP_ActorAI).
        return MWMP::playerSideOf(
            actor, [](const MWWorld::Ptr& body) { return MWMP::playerOfPuppet(body.getCellRef().getRefNum()); },
            [](const MWWorld::Ptr& body) { return mastersOf(body); });
    }

    bool servesByCommand(const MWWorld::Ptr& actor)
    {
        if (actor.isEmpty() || !actor.getClass().isActor()
            || MWMP::summonerOf(actor.getCellRef().getRefNum()).isSet())
            return false;
        bool commanded = false;
        for (const auto& package : actor.getClass().getCreatureStats(actor).getAiSequence())
        {
            if (!package->sideWithTarget())
                continue;
            if (package->getTypeId() == AiPackageTypeId::Follow
                && static_cast<const AiFollow*>(package.get())->isCommanded())
                commanded = true;
            else if (isPlayerOrAvatar(package->getTarget()))
                return false;
        }
        return commanded;
    }

    bool walksWithPlayer(const MWWorld::Ptr& actor)
    {
        if (!MWMP::isSimPeer() || actor.isEmpty() || !actor.getClass().isNpc())
            return false;
        const AiSequence& ai = actor.getClass().getCreatureStats(actor).getAiSequence();
        const AiPackageTypeId running = ai.getLastRunTypeId();
        if (running != AiPackageTypeId::Follow && running != AiPackageTypeId::Escort)
            return false;
        for (const auto& package : ai)
            if (package->getTypeId() == running)
            {
                const MWWorld::Ptr target = package->getTarget();
                return !target.isEmpty() && MWMP::isAvatar(target.getCellRef().getRefNum());
            }
        return false;
    }

    bool playerSidesMayFight(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)
    {
        const int actorSide = playerSide(actor);
        if (actorSide <= 0)
            return true;
        const int targetSide = playerSide(target);
        return MWMP::playerSidesMayFight(actorSide, targetSide, MWMP::pvpPairAllowed(actorSide, targetSide));
    }

    namespace
    {
        bool sameParty(const MWWorld::Ptr& a, const MWWorld::Ptr& b)
        {
            const int party = MWMP::partyOfPlayer(playerSide(a));
            return party > 0 && party == MWMP::partyOfPlayer(playerSide(b));
        }

        // Does `caster` fight `target`, or `target` anybody on the side of player `side`?
        bool fightsSide(const MWWorld::Ptr& caster, const MWWorld::Ptr& target, int side)
        {
            if (caster.getClass().getCreatureStats(caster).getAiSequence().isInCombat(target))
                return true;
            std::vector<MWWorld::Ptr> foes;
            target.getClass().getCreatureStats(target).getAiSequence().getCombatTargets(foes);
            return std::any_of(
                foes.begin(), foes.end(), [side](const MWWorld::Ptr& foe) { return playerSide(foe) == side; });
        }
    }

    bool foughtBySideOf(const MWWorld::Ptr& target, const MWWorld::Ptr& attacker)
    {
        const int side = playerSide(attacker);
        std::vector<MWWorld::Ptr> foes;
        target.getClass().getCreatureStats(target).getAiSequence().getCombatTargets(foes);
        return std::any_of(foes.begin(), foes.end(), [&](const MWWorld::Ptr& foe) {
            return !foe.isEmpty()
                && MWMP::fightExcusesBlow(side, playerSide(foe), foe.getClass().isNpc(), sameParty(attacker, foe));
        });
    }

    bool finePaidFor(const MWWorld::Ptr& payer, const MWWorld::Ptr& leader)
    {
        return MWMP::fineEndsFight(playerSide(payer), playerSide(leader), sameParty(payer, leader),
            MWMP::avatarBounty(leader.getCellRef().getRefNum()));
    }

    bool strikePassesBy(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target)
    {
        if (!MWMP::isSimPeer() || attacker.isEmpty() || target.isEmpty())
            return false;
        if (playerSidesMayFight(attacker, target))
            return false;
        const ESM::RefNum body = target.getCellRef().getRefNum();
        const bool copy = !MWMP::isAvatar(body) && !MWMP::summonerOf(body).isSet() && forksForStriker(target);
        return MWMP::strikePassesBy(false, copy, sameParty(attacker, target));
    }

    bool magicRefused(const MWWorld::Ptr& caster, const MWWorld::Ptr& target, bool harmful, bool takesAway)
    {
        if (!harmful && !takesAway)
            return false;
        return MWMP::magicRefused(playerSidesMayFight(caster, target), harmful, takesAway, sameParty(caster, target));
    }

    bool strayMagicSpares(const MWWorld::Ptr& caster, const MWWorld::Ptr& target)
    {
        if (!MWMP::isSimPeer() || caster.isEmpty() || !caster.getClass().isActor() || target.isEmpty()
            || !target.getClass().isActor() || MWMP::isAvatar(caster.getCellRef().getRefNum()))
            return false;
        const int side = playerSide(caster);
        if (side <= 0)
            return false;
        const MWMP::StrikeVictim victim = strikeVictimOf(target);
        const bool peaceful = victim.placed && !victim.dead && victim.fight < MWMP::kHostileFight;
        return MWMP::strayMagicSpares(side, false, playerSide(target), peaceful, fightsSide(caster, target, side));
    }

    int creatureForksFor(const MWWorld::Ptr& caster, const MWWorld::Ptr& target)
    {
        if (!MWMP::isSimPeer() || caster.isEmpty() || !caster.getClass().isActor() || caster == target
            || MWMP::isAvatar(caster.getCellRef().getRefNum()) || !forksForStriker(target))
            return 0;
        const int side = playerSide(caster);
        return MWMP::creatureForks(side, false, playerSide(target), true) && fightsSide(caster, target, side) ? side : 0;
    }

    bool backfireForks(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim)
    {
        if (!MWMP::isSimPeer() || victim.isEmpty() || attacker == victim || !forksForStriker(attacker))
            return false;
        const int side = playerSide(victim);
        if (!MWMP::creatureForks(side, false, playerSide(attacker), true))
            return false;
        MWMP::recordHeldStrike(
            MWMP::avatarOfPlayer(side), MWMP::HeldStrike{ attacker.getCellRef().getRefNum(), {}, {}, true, true });
        return true;
    }

    bool forksForStriker(const MWWorld::Ptr& target)
    {
        if (target.isEmpty() || !target.getClass().isActor())
            return false;
        return MWMP::holdsStrike(true, true, strikeVictimOf(target));
    }

    MWWorld::Ptr nearestAvatarTo(const MWWorld::Ptr& ptr)
    {
        static const bool simPeer = std::getenv("OPENMW_MP_SYSTEM") != nullptr;
        if (!simPeer || ptr.isEmpty() || ptr.getCell() == nullptr)
            return MWWorld::Ptr();
        const MWWorld::CellStore* here = ptr.getCell();
        const osg::Vec3f pos = ptr.getRefData().getPosition().asVec3();
        std::vector<MWWorld::Ptr> actors;
        // Finding 613: the players' bodies only. This copied every actor of every held cell, for each
        // script that asked for the player's distance, each frame.
        MWBase::Environment::get().getMechanicsManager()->getAvatarBodies(actors);
        MWWorld::Ptr best;
        float bestDist2 = std::numeric_limits<float>::max();
        // OT3-341: a script run FOR a player (its causer: the activator, the killer, the hitter,
        // the player who started it) means that player's body when it qualifies.
        const int causer = MWMP::currentCauser();
        for (const MWWorld::Ptr& body : actors)
        {
            if (body == ptr)
                continue;
            // Interior coordinates mean nothing across a door: same room, or both outdoors.
            const MWWorld::CellStore* there = body.getCell();
            if (there == nullptr || (there != here && !(there->isExterior() && here->isExterior())))
                continue;
            if (causer > 0 && MWMP::avatarPlayer(body.getCellRef().getRefNum()) == causer)
                return body;
            const float d2 = (body.getRefData().getPosition().asVec3() - pos).length2();
            if (d2 < bestDist2)
            {
                bestDist2 = d2;
                best = body;
            }
        }
        return best;
    }

    MWWorld::Ptr causerAvatar()
    {
        static const bool simPeer = std::getenv("OPENMW_MP_SYSTEM") != nullptr;
        const int causer = MWMP::currentCauser();
        if (!simPeer || causer <= 0)
            return MWWorld::Ptr();
        std::vector<MWWorld::Ptr> actors;
        MWBase::Environment::get().getMechanicsManager()->getAvatarBodies(actors);
        for (const MWWorld::Ptr& body : actors)
            if (body.getCell() != nullptr && MWMP::avatarPlayer(body.getCellRef().getRefNum()) == causer)
                return body;
        return MWWorld::Ptr();
    }

    bool inSimProcessingRange(const MWWorld::Ptr& actor)
    {
        MWBase::World* world = MWBase::Environment::get().getWorld();
        if (world->isAnchoredInterior(actor.getCell()))
            return true;
        const float range = actorProcessingRange(actor);
        return nearestSimDistanceSqr(actor.getRefData().getPosition().asVec3()) <= range * range;
    }

    float actorProcessingRange(const MWWorld::Ptr& actor)
    {
        const float range = static_cast<float>(Settings::game().mActorsProcessingRange);
        if (!Settings::game().mWebFarCreatures)
            return range;
        return MWMP::processingRange(range, true, MWMP::isClient() && MWMP::isPuppet(actor.getCellRef().getRefNum()),
            actor.getClass().isNpc());
    }

    bool skipSimScripts(const MWWorld::Ptr& ptr)
    {
        static const bool simPeer = std::getenv("OPENMW_MP_SYSTEM") != nullptr;
        // Switchable without a rebuild: the server sets "0" from [simPeer].scriptRangeGate=false.
        static const bool gateOn = [] {
            const char* v = std::getenv("OPENMW_MP_SCRIPT_RANGE_GATE");
            return v == nullptr || std::string_view(v) != "0";
        }();
        if (!simPeer || !gateOn || ptr.isEmpty() || ptr.getCell() == nullptr)
            return false;
        MWBase::World* world = MWBase::Environment::get().getWorld();
        // No anchors yet (a peer still booting): vanilla, everything around the dummy runs.
        if (world->getSimAnchorGrid().empty())
            return false;
        if (ptr == world->getPlayerPtr())
            return false;
        const ESM::RefNum ref = ptr.getCellRef().getRefNum();
        if (MWMP::isAvatar(ref) || MWMP::isPuppet(ref))
            return false;
        return !inSimProcessingRange(ptr);
    }

    int simFarActorTick()
    {
        // Read once. The server always sets it for a peer ([simPeer] farActorTick, simpeer.ts).
        static const int tick = [] {
            if (!MWMP::isSimPeer())
                return 0;
            const char* v = std::getenv("OPENMW_MP_FAR_ACTOR_TICK");
            if (v == nullptr)
                return 4;
            const int n = std::atoi(v);
            return n <= 1 ? 0 : std::min(n, 20);
        }();
        return tick;
    }

    bool isSimAsleep(const MWWorld::Ptr& actor, bool inProcessingRange)
    {
        if (inProcessingRange || simFarActorTick() == 0 || actor.isEmpty())
            return false;
        MWBase::World* world = MWBase::Environment::get().getWorld();
        // No anchors yet (a peer still booting): vanilla, like skipSimScripts.
        if (world->getSimAnchorGrid().empty() || actor == world->getPlayerPtr())
            return false;
        const ESM::RefNum ref = actor.getCellRef().getRefNum();
        if (MWMP::isAvatar(ref) || MWMP::isPuppet(ref) || MWMP::isPlayerPuppet(ref))
            return false;
        const CreatureStats& stats = actor.getClass().getCreatureStats(actor);
        if (stats.isDead() || stats.getKnockedDown())
            return false;
        const AiSequence& seq = stats.getAiSequence();
        if (seq.isInCombat() || seq.isInPursuit())
            return false;
        if (seq.hasPackage(AiPackageTypeId::Follow) || seq.hasPackage(AiPackageTypeId::Escort))
            return false;
        const AiPackageTypeId active = seq.getTypeId();
        return active == AiPackageTypeId::Wander || active == AiPackageTypeId::None;
    }

    SimTierCounts& simTierCounts()
    {
        static SimTierCounts counts;
        return counts;
    }

    void applyLevelup(const MWWorld::Ptr& actor, const std::vector<ESM::Attribute::AttributeID>& attributes)
    {
        MWMechanics::NpcStats& stats = actor.getClass().getNpcStats(actor);
        for (const ESM::Attribute::AttributeID attributeId : attributes)
        {
            MWMechanics::AttributeValue attribute = stats.getAttribute(attributeId);
            attribute.setBase(attribute.getBase() + stats.getLevelupAttributeMultiplier(attributeId));
            if (attribute.getBase() >= 100)
                attribute.setBase(100);
            stats.setAttribute(attributeId, attribute);
        }
        stats.levelUp();
    }

    void saveWerewolfStats(const MWWorld::Ptr& actor)
    {
        MWMechanics::NpcStats& stats = actor.getClass().getNpcStats(actor);
        auto& skills = stats.werewolfSaveSkills();
        auto& attributes = stats.werewolfSaveAttributes();
        for (size_t i = 0; i < skills.size(); ++i)
            skills[i] = stats.getSkill(ESM::Skill::indexToRefId(static_cast<int>(i))).getModified();
        for (size_t i = 0; i < attributes.size(); ++i)
            attributes[i] = stats.getAttribute(ESM::Attribute::indexToRefId(static_cast<int>(i))).getModified();
    }

    void applyWerewolfStats(const MWWorld::Ptr& actor, bool scaleHealth)
    {
        const auto& store = MWBase::Environment::get().getESMStore();
        const MWWorld::Store<ESM::GameSetting>& gmst = store->get<ESM::GameSetting>();
        MWMechanics::CreatureStats& creatureStats = actor.getClass().getCreatureStats(actor);
        MWMechanics::NpcStats& npcStats = actor.getClass().getNpcStats(actor);
        MWMechanics::DynamicStat<float> health = creatureStats.getDynamic(0);
        if (scaleHealth)
            creatureStats.setHealth(health.getBase() * gmst.find("fWereWolfHealth")->mValue.getFloat());
        for (const auto& attribute : store->get<ESM::Attribute>())
        {
            MWMechanics::AttributeValue value = npcStats.getAttribute(attribute.mId);
            value.setBase(value.getBase(), true);
            value.setModifier(attribute.mWerewolfValue - value.getBase());
            npcStats.setAttribute(attribute.mId, value);
        }
        for (const auto& skill : store->get<ESM::Skill>())
        {
            // Acrobatics is set separately for some reason.
            if (skill.mId == ESM::Skill::Acrobatics)
                continue;
            MWMechanics::SkillValue& value = npcStats.getSkill(skill.mId);
            value.setBase(value.getBase(), true);
            value.setModifier(skill.mWerewolfValue - value.getBase());
        }
    }

    void restoreWerewolfStats(const MWWorld::Ptr& actor, bool scaleHealth)
    {
        const auto& store = MWBase::Environment::get().getESMStore();
        const MWWorld::Store<ESM::GameSetting>& gmst = store->get<ESM::GameSetting>();
        MWMechanics::CreatureStats& creatureStats = actor.getClass().getCreatureStats(actor);
        MWMechanics::NpcStats& npcStats = actor.getClass().getNpcStats(actor);
        const auto& skills = npcStats.werewolfSaveSkills();
        const auto& attributes = npcStats.werewolfSaveAttributes();
        MWMechanics::DynamicStat<float> health = creatureStats.getDynamic(0);
        if (scaleHealth)
            creatureStats.setHealth(health.getBase() / gmst.find("fWereWolfHealth")->mValue.getFloat());
        for (size_t i = 0; i < skills.size(); ++i)
        {
            auto& skill = npcStats.getSkill(ESM::Skill::indexToRefId(static_cast<int>(i)));
            skill.restore(skill.getDamage());
            skill.setModifier(skills[i] - skill.getBase());
        }
        for (size_t i = 0; i < attributes.size(); ++i)
        {
            auto id = ESM::Attribute::indexToRefId(static_cast<int>(i));
            auto attribute = npcStats.getAttribute(id);
            attribute.restore(attribute.getDamage());
            attribute.setModifier(attributes[i] - attribute.getBase());
            npcStats.setAttribute(id, attribute);
        }
    }
}
