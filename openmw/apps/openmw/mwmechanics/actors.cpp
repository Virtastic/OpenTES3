#include <limits>
#include <set>

#include "actors.hpp"

#include "../mwmp/arrestprompt.hpp"
#include "../mwmp/phases.hpp"
#include "../mwmp/playersides.hpp"
#include "../mwmp/puppetgesture.hpp"
#include "../mwmp/puppets.hpp"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <optional>
#include <tuple>
#include <utility>

#include <osg/Vec3f>

#include <components/esm3/esmreader.hpp>
#include <components/esm3/esmwriter.hpp>

#include <components/debug/debuglog.hpp>
#include <components/misc/mathutil.hpp>
#include <components/misc/resourcehelpers.hpp>
#include <components/misc/rng.hpp>
#include <components/sceneutil/positionattitudetransform.hpp>
#include <components/settings/values.hpp>

#include <components/esm3/loadcrea.hpp>
#include <components/esm3/loadnpc.hpp>
#include <components/esm3/loadgmst.hpp>
#include <components/esm3/loadmgef.hpp>
#include <components/esm3/loadstat.hpp>

#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/datetimemanager.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/inventorystore.hpp"
#include "../mwworld/player.hpp"
#include "../mwworld/scene.hpp"
#include "../mwworld/worldmodel.hpp"

#include "../mwbase/dialoguemanager.hpp"
#include "../mwbase/environment.hpp"
#include "../mwbase/luamanager.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/soundmanager.hpp"
#include "../mwbase/statemanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwmechanics/aibreathe.hpp"

#include "../mwrender/renderingmanager.hpp"
#include "../mwrender/vismask.hpp"

#include "../mwsound/constants.hpp"

#include "actor.hpp"
#include "actorutil.hpp"
#include "aicombataction.hpp"
#include "aifollow.hpp"
#include "aipursue.hpp"
#include "aiwander.hpp"
#include "attacktype.hpp"
#include "character.hpp"
#include "combat.hpp"
#include "creaturestats.hpp"
#include "greetingstate.hpp"
#include "hitattempt.hpp"
#include "movement.hpp"
#include "npcstats.hpp"
#include "obstacle.hpp"
#include "steering.hpp"
#include "summoning.hpp"

namespace
{

    /// Too far apart for one to start a fight with the other (engageCombat's own first test).
    bool beyondEngageRange(const MWWorld::Ptr& actor1, const MWWorld::Ptr& actor2)
    {
        const osg::Vec3f actor1Pos(actor1.getRefData().getPosition().asVec3());
        const osg::Vec3f actor2Pos(actor2.getRefData().getPosition().asVec3());
        const int actorsProcessingRange = Settings::game().mActorsProcessingRange;
        return (actor1Pos - actor2Pos).length2() > actorsProcessingRange * actorsProcessingRange;
    }

    bool isConscious(const MWWorld::Ptr& ptr)
    {
        const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
        return !stats.isDead() && !stats.getKnockedDown();
    }

    bool isCommanded(const MWWorld::Ptr& actor)
    {
        const auto& actorClass = actor.getClass();
        const auto& stats = actorClass.getCreatureStats(actor);
        const bool isActorNpc = actorClass.isNpc();
        const auto level = stats.getLevel();
        for (const auto& params : stats.getActiveSpells())
        {
            for (const auto& effect : params.getEffects())
            {
                if (((effect.mEffectId == ESM::MagicEffect::CommandHumanoid && isActorNpc)
                        || (effect.mEffectId == ESM::MagicEffect::CommandCreature && !isActorNpc))
                    && effect.mMagnitude >= level)
                    return true;
            }
        }
        return false;
    }

    // Check for command effects having ended and remove package if necessary
    void adjustCommandedActor(const MWWorld::Ptr& actor)
    {
        if (isCommanded(actor))
            return;

        MWMechanics::CreatureStats& stats = actor.getClass().getCreatureStats(actor);

        stats.getAiSequence().erasePackageIf([](auto& entry) {
            if (entry->getTypeId() == MWMechanics::AiPackageTypeId::Follow
                && static_cast<const MWMechanics::AiFollow*>(entry.get())->isCommanded())
            {
                return true;
            }
            return false;
        });
    }

    std::pair<float, float> getRestorationPerHourOfSleep(const MWWorld::Ptr& ptr)
    {
        const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
        const MWWorld::Store<ESM::GameSetting>& settings
            = MWBase::Environment::get().getESMStore()->get<ESM::GameSetting>();

        const float endurance = stats.getAttribute(ESM::Attribute::Endurance).getModified();
        const float health = 0.1f * endurance;

        static const float fRestMagicMult = settings.find("fRestMagicMult")->mValue.getFloat();
        const float magicka = fRestMagicMult * stats.getAttribute(ESM::Attribute::Intelligence).getModified();

        return { health, magicka };
    }

    template <class T>
    void forEachFollowingPackage(
        const std::list<MWMechanics::Actor>& actors, const MWWorld::Ptr& actorPtr, const MWWorld::Ptr& player, T&& func)
    {
        for (const MWMechanics::Actor& actor : actors)
        {
            if (actor.isInvalid())
                continue;
            const MWWorld::Ptr& iteratedActor = actor.getPtr();
            if (iteratedActor == player || iteratedActor == actorPtr)
                continue;

            const MWMechanics::CreatureStats& stats = iteratedActor.getClass().getCreatureStats(iteratedActor);
            if (stats.isDead())
                continue;

            // An actor counts as following if AiFollow is the current AiPackage,
            // or there are only Combat and Wander packages before the AiFollow package
            for (const auto& package : stats.getAiSequence())
            {
                if (!func(actor, package))
                    break;
            }
        }
    }

    float getStuntedMagickaDuration(const MWWorld::Ptr& actor)
    {
        float remainingTime = 0.f;
        for (const auto& params : actor.getClass().getCreatureStats(actor).getActiveSpells())
        {
            for (const auto& effect : params.getEffects())
            {
                if (effect.mEffectId == ESM::MagicEffect::StuntedMagicka)
                {
                    if (effect.mDuration == -1.f)
                        return -1.f;
                    remainingTime = std::max(remainingTime, effect.mTimeLeft);
                }
            }
        }
        return remainingTime;
    }

    void soulTrap(const MWWorld::Ptr& creature)
    {
        const auto& stats = creature.getClass().getCreatureStats(creature);
        if (!stats.getMagicEffects().getOrDefault(ESM::MagicEffect::Soultrap).getMagnitude())
            return;
        const int creatureSoulValue = creature.get<ESM::Creature>()->mBase->mData.mSoul;
        if (creatureSoulValue == 0)
            return;
        MWBase::World* const world = MWBase::Environment::get().getWorld();
        static const float fSoulgemMult
            = world->getStore().get<ESM::GameSetting>().find("fSoulgemMult")->mValue.getFloat();
        for (const auto& params : stats.getActiveSpells())
        {
            for (const auto& effect : params.getEffects())
            {
                if (effect.mEffectId != ESM::MagicEffect::Soultrap || effect.mMagnitude <= 0.f)
                    continue;
                MWWorld::Ptr caster = MWBase::Environment::get().getWorldModel()->getPtr(params.getCaster());
                if (caster.isEmpty() || !caster.getClass().isActor())
                    continue;

                // Use the smallest soulgem that is large enough to hold the soul
                MWWorld::ContainerStore& container = caster.getClass().getContainerStore(caster);
                MWWorld::ContainerStoreIterator gem = container.end();
                float gemCapacity = std::numeric_limits<float>::max();
                for (auto it = container.begin(MWWorld::ContainerStore::Type_Miscellaneous); it != container.end();
                     ++it)
                {
                    if (it->getClass().isSoulGem(*it))
                    {
                        float thisGemCapacity = it->get<ESM::Miscellaneous>()->mBase->mData.mValue * fSoulgemMult;
                        if (thisGemCapacity >= creatureSoulValue && thisGemCapacity < gemCapacity
                            && it->getCellRef().getSoul().empty())
                        {
                            gem = it;
                            gemCapacity = thisGemCapacity;
                        }
                    }
                }

                if (gem == container.end())
                    continue;

                // Set the soul on just one of the gems, not the whole stack
                gem->getContainerStore()->unstack(*gem);
                gem->getCellRef().setSoul(creature.getCellRef().getRefId());

                // Restack the gem with other gems with the same soul
                gem->getContainerStore()->restack(*gem);

                if (caster == MWMechanics::getPlayer())
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sSoultrapSuccess}");

                const ESM::Static* const fx
                    = world->getStore().get<ESM::Static>().search(ESM::RefId::stringRefId("VFX_Soul_Trap"));
                if (fx != nullptr)
                    world->spawnEffect(Misc::ResourceHelpers::correctMeshPath(fx->mModel.getNormalized()), "",
                        creature.getRefData().getPosition().asVec3());

                MWBase::Environment::get().getSoundManager()->playSound3D(
                    creature.getRefData().getPosition().asVec3(), ESM::RefId::stringRefId("conjuration hit"), 1.f, 1.f);
                // OT3-3668: online a creature dies on the simulator, where nobody sees or hears this.
                MWMP::noteBodyFlash(creature.getCellRef().getRefNum(), caster.getCellRef().getRefNum(),
                    MWMP::FlashKind::Catch, false, {});
                return; // remove to get vanilla behaviour
            }
        }
    }

    void removeTemporaryEffects(const MWWorld::Ptr& ptr)
    {
        ptr.getClass().getCreatureStats(ptr).getActiveSpells().unloadActor(ptr);
    }

}

namespace MWMechanics
{
    static constexpr float sUpdateHelloInterval = 0.25f; // How often (in seconds) can the greeting state update

    // OT3-698: how often the sim peer prints its `[mp] far AI` line (wall seconds).
    static constexpr double sFarAiReportSec = 10.0;

    namespace
    {
        // OT3-698: the far-actor AI switch, read once. Off unless this is the sim peer AND the
        // server set OPENMW_MP_FAR_AI=1 ([simPeer] farAi); a browser client never decimates.
        const FarAiSettings& farAiSettings()
        {
            static const FarAiSettings sSettings = [] {
                const FarAiSettings parsed = parseFarAiSettings(MWMP::isSimPeer(), std::getenv("OPENMW_MP_FAR_AI"),
                    std::getenv("OPENMW_MP_FAR_AI_DISTANCE"), std::getenv("OPENMW_MP_FAR_AI_EVERY"));
                if (parsed.mEnabled)
                    Log(Debug::Info) << "[mp] far AI on: actors farther than " << std::lround(parsed.mDistance)
                                     << " u from every player body run their AI every " << parsed.mEvery
                                     << " frames";
                return parsed;
            }();
            return sSettings;
        }
    }

    namespace
    {
        std::string_view attackTypeName(AttackType attackType)
        {
            switch (attackType)
            {
                case AttackType::NoAttack:
                case AttackType::Any:
                    return {};
                case AttackType::Chop:
                    return "chop";
                case AttackType::Slash:
                    return "slash";
                case AttackType::Thrust:
                    return "thrust";
            }
            throw std::logic_error("Invalid attack type value: " + std::to_string(static_cast<int>(attackType)));
        }

        // OT3-656, SIM PEER ONLY: the actors near a point, for predictAndAvoidCollisions. That
        // loop asks every steering actor about every other actor, each frame; a 3x3 around one
        // player is a few dozen actors, a peer holding 160 cells has hundreds, and the pairs
        // grow with the square. An actor only looks maxDistForPartialAvoiding (200 u) around
        // itself, so anything it can react to lies in the 3x3 buckets round its own. nearby()
        // returns those in the order they were added, which is the order the full loop visits
        // them in: the grid drops only pairs the loop's own distance check drops. Same shape as
        // MWWorld::SimAnchorGrid.
        class AvoidanceGrid
        {
        public:
            // Not below maxDistForPartialAvoiding, the farthest an actor looks.
            static constexpr float sBucketSize = 256.f;

            void add(const osg::Vec3f& pos, std::size_t index)
            {
                mEntries.push_back(Entry{ bucketOf(pos.x()), bucketOf(pos.y()), index });
            }

            void build()
            {
                std::sort(mEntries.begin(), mEntries.end(), [](const Entry& l, const Entry& r) {
                    return std::tie(l.mX, l.mY, l.mIndex) < std::tie(r.mX, r.mY, r.mIndex);
                });
            }

            void nearby(const osg::Vec3f& pos, std::vector<std::size_t>& out) const
            {
                out.clear();
                const int bx = bucketOf(pos.x());
                const int by = bucketOf(pos.y());
                for (int dx = -1; dx <= 1; ++dx)
                {
                    // The entries are sorted by (x, y): one column of three buckets is contiguous.
                    const int x = bx + dx;
                    auto it = std::lower_bound(mEntries.begin(), mEntries.end(), std::make_pair(x, by - 1),
                        [](const Entry& e, const std::pair<int, int>& key) {
                            return std::tie(e.mX, e.mY) < std::tie(key.first, key.second);
                        });
                    for (; it != mEntries.end() && it->mX == x && it->mY <= by + 1; ++it)
                        out.push_back(it->mIndex);
                }
                std::sort(out.begin(), out.end());
            }

        private:
            struct Entry
            {
                int mX;
                int mY;
                std::size_t mIndex;
            };

            // Clamped like SimAnchorGrid::bucketOf: a garbage coordinate cannot overflow the int.
            static int bucketOf(float v)
            {
                const double b = std::floor(static_cast<double>(v) / static_cast<double>(sBucketSize));
                if (!(b > -1e6))
                    return -1000000;
                if (b > 1e6)
                    return 1000000;
                return static_cast<int>(b);
            }

            std::vector<Entry> mEntries;
        };

        float getTimeToDestination(const AiPackage& package, const osg::Vec3f& position, float speed, float duration,
            const osg::Vec3f& halfExtents)
        {
            const auto distanceToNextPathPoint
                = (package.getNextPathPoint(package.getDestination()) - position).length();
            return (distanceToNextPathPoint - package.getNextPathPointTolerance(speed, duration, halfExtents)) / speed;
        }

        void updateHeadTracking(const MWWorld::Ptr& actor, const MWWorld::Ptr& targetActor,
            MWWorld::Ptr& headTrackTarget, float& sqrHeadTrackDistance, bool inCombatOrPursue)
        {
            const auto& actorRefData = actor.getRefData();
            if (!actorRefData.getBaseNode())
                return;

            if (targetActor.getClass().getCreatureStats(targetActor).isDead())
                return;

            if (isTargetMagicallyHidden(targetActor))
                return;

            static const float fMaxHeadTrackDistance = MWBase::Environment::get()
                                                           .getESMStore()
                                                           ->get<ESM::GameSetting>()
                                                           .find("fMaxHeadTrackDistance")
                                                           ->mValue.getFloat();
            static const float fInteriorHeadTrackMult = MWBase::Environment::get()
                                                            .getESMStore()
                                                            ->get<ESM::GameSetting>()
                                                            .find("fInteriorHeadTrackMult")
                                                            ->mValue.getFloat();
            float maxDistance = fMaxHeadTrackDistance;
            auto currentCell = actor.getCell()->getCell();
            if (!currentCell->isExterior() && !(currentCell->isQuasiExterior()))
                maxDistance *= fInteriorHeadTrackMult;

            const osg::Vec3f actor1Pos(actorRefData.getPosition().asVec3());
            const osg::Vec3f actor2Pos(targetActor.getRefData().getPosition().asVec3());
            const float sqrDist = (actor1Pos - actor2Pos).length2();

            if (sqrDist > std::min(maxDistance * maxDistance, sqrHeadTrackDistance) && !inCombatOrPursue)
                return;

            // stop tracking when target is behind the actor
            osg::Vec3f actorDirection = actorRefData.getBaseNode()->getAttitude() * osg::Vec3f(0, 1, 0);
            osg::Vec3f targetDirection(actor2Pos - actor1Pos);
            actorDirection.z() = 0;
            targetDirection.z() = 0;
            if ((actorDirection * targetDirection > 0 || inCombatOrPursue)
                // check LOS and awareness last as it's the most expensive function
                && MWBase::Environment::get().getWorld()->getLOS(actor, targetActor)
                && MWBase::Environment::get().getMechanicsManager()->awarenessCheck(targetActor, actor))
            {
                sqrHeadTrackDistance = sqrDist;
                headTrackTarget = targetActor;
            }
        }

        void updateHeadTracking(
            const MWWorld::Ptr& ptr, const std::list<Actor>& actors, bool isPlayer, CharacterController& ctrl)
        {
            float sqrHeadTrackDistance = std::numeric_limits<float>::max();
            MWWorld::Ptr headTrackTarget;

            const MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            const bool firstPersonPlayer = isPlayer && MWBase::Environment::get().getWorld()->isFirstPerson();

            // 1. Unconsious actor can not track target
            // 2. Actors in combat and pursue mode do not bother to headtrack anyone except their target
            // 3. Player character does not use headtracking in the 1st-person view
            if (!stats.getKnockedDown() && !firstPersonPlayer)
            {
                bool inCombatOrPursue = stats.getAiSequence().isInCombat() || stats.getAiSequence().isInPursuit();
                if (inCombatOrPursue)
                {
                    auto activePackageTarget = stats.getAiSequence().getActivePackage().getTarget();
                    if (!activePackageTarget.isEmpty())
                    {
                        // Track the specified target of package.
                        updateHeadTracking(
                            ptr, activePackageTarget, headTrackTarget, sqrHeadTrackDistance, inCombatOrPursue);
                    }
                }
                else
                {
                    // Find something nearby.
                    for (const Actor& otherActor : actors)
                    {
                        if (otherActor.isInvalid() || otherActor.getPtr() == ptr)
                            continue;

                        updateHeadTracking(
                            ptr, otherActor.getPtr(), headTrackTarget, sqrHeadTrackDistance, inCombatOrPursue);
                    }
                }
            }

            ctrl.setHeadTrackTarget(headTrackTarget);
        }

        void updateLuaControls(const MWWorld::Ptr& ptr, bool isPlayer, MWBase::LuaManager::ActorControls& controls)
        {
            Movement& mov = ptr.getClass().getMovementSettings(ptr);
            CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
            const float speedFactor = isPlayer ? 1.f : mov.mSpeedFactor;
            const osg::Vec2f movement = osg::Vec2f(mov.mPosition[0], mov.mPosition[1]) * speedFactor;
            const float rotationX = mov.mRotation[0];
            const float rotationZ = mov.mRotation[2];
            const bool jump = mov.mPosition[2] == 1;
            const bool runFlag = stats.getMovementFlag(MWMechanics::CreatureStats::Flag_Run);
            const bool sneakFlag = stats.getMovementFlag(MWMechanics::CreatureStats::Flag_Sneak);
            const bool attackingOrSpell = stats.getAttackingOrSpell();
            if (controls.mChanged)
            {
                mov.mPosition[0] = controls.mSideMovement;
                mov.mPosition[1] = controls.mMovement;
                if (controls.mJump)
                    mov.mPosition[2] = 1;
                mov.mRotation[0] = controls.mPitchChange;
                mov.mRotation[1] = 0;
                mov.mRotation[2] = controls.mYawChange;
                mov.mSpeedFactor = osg::Vec2(controls.mMovement, controls.mSideMovement).length();
                stats.setMovementFlag(MWMechanics::CreatureStats::Flag_Run, controls.mRun);
                stats.setMovementFlag(MWMechanics::CreatureStats::Flag_Sneak, controls.mSneak);

                stats.setAttackingOrSpell(controls.mUse != AttackType::NoAttack);
                stats.setAttackType(attackTypeName(controls.mUse));

                controls.mChanged = false;
            }
            // For the player we don't need to copy these values to Lua because mwinput doesn't change them.
            // All handling of these player controls was moved from C++ to a built-in Lua script.
            if (!isPlayer)
            {
                controls.mSideMovement = movement.x();
                controls.mMovement = movement.y();
                controls.mJump = jump;
                controls.mRun = runFlag;
                controls.mSneak = sneakFlag;
                if (!attackingOrSpell)
                    controls.mUse = AttackType::NoAttack;
                else if (controls.mUse == AttackType::NoAttack)
                    controls.mUse = AttackType::Any;
            }
            // For the player these controls are still handled by mwinput, so we need to update the values.
            controls.mPitchChange = rotationX;
            controls.mYawChange = rotationZ;
        }
    }

    void Actors::updateActor(const MWWorld::Ptr& ptr, float duration) const
    {
        ptr.getClass().getCreatureStats(ptr).updateAwareness(duration);
        // magic effects
        adjustMagicEffects(ptr, duration);

        // fatigue restoration
        calculateRestoration(ptr, duration);
    }

    void Actors::updatePuppetGesture(Actor& actorState, float duration) const
    {
        static const bool enabled = Settings::game().mWebIdleGestures;
        const MWWorld::Ptr& actor = actorState.getPtr();
        const ESM::RefNum ref = actor.getCellRef().getRefNum();
        if (!enabled || !MWMP::isPuppet(ref) || MWMP::isPlayerPuppet(ref))
            return;

        CharacterController& ctrl = actorState.getCharacterController();
        Actor::Gesture& gesture = actorState.getGesture();
        MWMP::GestureState state;
        state.mOwnsBody = ctrl.standsFree(gesture.mPlaying);
        // Somebody who walks is asked nothing more, somebody who stands only when the dice are due.
        if (!gesture.mPlaying && !MWMP::gestureDue(gesture.mStood, state.mOwnsBody, duration))
            return;

        const CreatureStats& stats = actor.getClass().getCreatureStats(actor);
        const AiSequence& seq = stats.getAiSequence();
        state.mConscious = isConscious(actor);
        state.mParalyzed = stats.isParalyzed();
        state.mFighting = seq.isInCombat() || stats.getDrawState() != DrawState::Nothing;
        state.mWanders = seq.getTypeId() == AiPackageTypeId::Wander && !MWMP::isPuppetBusy(ref);
        int package = -1;
        std::string target;
        if (MWMP::puppetAiState(ref, package, target)) // what the peer says it is doing
        {
            state.mFighting = state.mFighting || !target.empty();
            state.mWanders = state.mWanders && package == static_cast<int>(AiPackageTypeId::Wander);
        }
        state.mTalking = MWBase::Environment::get().getWindowManager()->containsMode(MWGui::GM_Dialogue)
            && MWBase::Environment::get().getDialogueManager()->isPartner(actor);
        state.mGreeting = actorState.getGreetingState() == GreetingState::InProgress;
        state.mSneaking = stats.getMovementFlag(CreatureStats::Flag_Sneak);
        state.mHidden = stats.getMagicEffects().getOrDefault(ESM::MagicEffect::Invisibility).getMagnitude() > 0.f;

        const bool may = MWMP::mayGesture(state);
        if (gesture.mPlaying)
        {
            if (may)
                return;
            ctrl.clearAnimQueue(); // nothing to clear when it has just ended by itself; a script's animation stays
            gesture.mPlaying = false;
        }
        else if (may)
        {
            const std::string_view group = static_cast<const AiWander&>(seq.getActivePackage()).gesture(actor);
            gesture.mPlaying = !group.empty();
#ifdef OMW_TEST_HOOKS
            if (gesture.mPlaying)
                Log(Debug::Info) << "[mp] gesture " << actor.getCellRef().getRefId() << " " << group;
#endif
        }
    }

    void Actors::playIdleDialogue(const MWWorld::Ptr& actor) const
    {
        if (!actor.getClass().isActor() || actor == getPlayer()
            || MWBase::Environment::get().getSoundManager()->sayActive(actor))
            return;

        const CreatureStats& stats = actor.getClass().getCreatureStats(actor);
        if (stats.getAiSetting(AiSetting::Hello).getModified() == 0)
            return;

        const MWMechanics::AiSequence& seq = stats.getAiSequence();
        if (seq.isInCombat() || seq.hasPackage(AiPackageTypeId::Follow) || seq.hasPackage(AiPackageTypeId::Escort)
            || MWMP::isPuppetBusy(actor.getCellRef().getRefNum())) // finding 1752
            return;

        const osg::Vec3f playerPos(getPlayer().getRefData().getPosition().asVec3());
        const osg::Vec3f actorPos(actor.getRefData().getPosition().asVec3());
        MWBase::World* const world = MWBase::Environment::get().getWorld();
        if (world->isSwimming(actor) || (playerPos - actorPos).length2() >= 3000 * 3000)
            return;

        // Our implementation is not FPS-dependent unlike Morrowind's so it needs to be recalibrated.
        // We chose to use the chance MW would have when run at 60 FPS with the default value of the GMST.
        const float delta = MWBase::Environment::get().getFrameDuration() * 6.f;
        static const float fVoiceIdleOdds
            = world->getStore().get<ESM::GameSetting>().find("fVoiceIdleOdds")->mValue.getFloat();
        if (Misc::Rng::rollProbability(world->getPrng()) * 10000.f < fVoiceIdleOdds * delta
            && world->getLOS(getPlayer(), actor))
            MWBase::Environment::get().getDialogueManager()->say(actor, ESM::RefId::stringRefId("idle"));
    }

    void Actors::updateMovementSpeed(const MWWorld::Ptr& actor) const
    {
        if (Settings::game().mSmoothMovement)
            return;

        const auto& actorClass = actor.getClass();
        const CreatureStats& stats = actorClass.getCreatureStats(actor);
        const MWMechanics::AiSequence& seq = stats.getAiSequence();

        if (!seq.isEmpty() && seq.getActivePackage().useVariableSpeed())
        {
            const osg::Vec3f targetPos = seq.getActivePackage().getDestination();
            const osg::Vec3f actorPos = actor.getRefData().getPosition().asVec3();
            const float distance = (targetPos - actorPos).length();

            constexpr float decelerateDist = 512.f;
            if (distance < decelerateDist)
            {
                const float speedCoef = std::max(0.7f, 0.2f + 0.8f * distance / decelerateDist);
                auto& movement = actorClass.getMovementSettings(actor);
                movement.mPosition[0] *= speedCoef;
                movement.mPosition[1] *= speedCoef;
            }
        }
    }

    void Actors::updateGreetingState(const MWWorld::Ptr& actor, Actor& actorState, bool turnOnly)
    {
        const auto& actorClass = actor.getClass();
        if (!actorClass.isActor() || actor == getPlayer())
            return;
        // NOT ON THE SIM PEER. Its "player" is a dummy body parked where the first player arrived,
        // so NPCs walking past that spot stopped and turned to greet empty air (and a dialogue
        // hold's turn to the real talker was undone while the dummy stood near). Players' own
        // engines still play the greeting voice for the NPCs around them.
        static const bool simPeer = std::getenv("OPENMW_MP_SYSTEM") != nullptr;
        if (simPeer)
            return;

        const CreatureStats& actorStats = actorClass.getCreatureStats(actor);
        const MWMechanics::AiSequence& seq = actorStats.getAiSequence();
        const auto packageId = seq.getTypeId();

        if (seq.isInCombat() || MWBase::Environment::get().getWorld()->isSwimming(actor)
            || (packageId != AiPackageTypeId::Wander && packageId != AiPackageTypeId::Travel
                && packageId != AiPackageTypeId::None)
            || MWMP::isPuppetBusy(actor.getCellRef().getRefNum())) // finding 1752
        {
            actorState.setTurningToPlayer(false);
            actorState.setGreetingTimer(0);
            actorState.setGreetingState(GreetingState::None);
            return;
        }

        // Morrowind plays idle2 non-stop when the actor is greeting the player.
        // It should finish naturally when the greeting ends.
        GreetingState greetingState = actorState.getGreetingState();
        if (greetingState == GreetingState::InProgress && !checkAnimationPlaying(actor, "idle2"))
            playAnimationGroup(actor, "idle2", 0, 1);

        if (actorState.isTurningToPlayer())
        {
            // Reduce the turning animation glitch by using a *HUGE* value of
            // epsilon...  TODO: a proper fix might be in either the physics or the
            // animation subsystem
            if (zTurn(actor, actorState.getAngleToPlayer(), osg::DegreesToRadians(5.f)))
            {
                actorState.setTurningToPlayer(false);
            }
        }

        if (turnOnly)
            return;

        // Play a random voice greeting if the player gets too close
        const auto& gmst = MWBase::Environment::get().getESMStore()->get<ESM::GameSetting>();
        static const int iGreetDistanceMultiplier = gmst.find("iGreetDistanceMultiplier")->mValue.getInteger();
        static const int iGreetDuration = gmst.find("iGreetDuration")->mValue.getInteger();
        static const float fGreetDistanceReset = gmst.find("fGreetDistanceReset")->mValue.getFloat();

        const float helloDistance
            = static_cast<float>(actorStats.getAiSetting(AiSetting::Hello).getModified() * iGreetDistanceMultiplier);

        const MWWorld::Ptr player = getPlayer();
        const osg::Vec3f playerPos(player.getRefData().getPosition().asVec3());
        const osg::Vec3f actorPos(actor.getRefData().getPosition().asVec3());
        const osg::Vec3f dir = playerPos - actorPos;
        const float distSquared = dir.length2();

        int greetingTimer = actorState.getGreetingTimer();
        if (greetingState == GreetingState::None)
        {
            const CreatureStats& playerStats = player.getClass().getCreatureStats(player);
            if (distSquared <= helloDistance * helloDistance && !playerStats.isDead() && !actorStats.isParalyzed()
                && !isTargetMagicallyHidden(player) && MWBase::Environment::get().getWorld()->getLOS(player, actor)
                && MWBase::Environment::get().getMechanicsManager()->awarenessCheck(player, actor))
                greetingTimer++;

            // Finding 1905: a copy greets when the simulator said what it is doing; 2 s at most, then as ever.
            const int initialDelay = MWMP::doingsUnheard(actor) ? 8 : 2;
            if (greetingTimer >= initialDelay)
            {
                greetingState = GreetingState::InProgress;
                if (!MWBase::Environment::get().getDialogueManager()->say(actor, ESM::RefId::stringRefId("hello")))
                    greetingState = GreetingState::Done;
                greetingTimer = 0;
            }
        }

        if (greetingState == GreetingState::InProgress)
        {
            greetingTimer++;

            static const int greetDuration = static_cast<int>(iGreetDuration / sUpdateHelloInterval);
            if (greetingTimer <= greetDuration)
                turnActorToFacePlayer(actor, actorState, dir);
            else
            {
                greetingState = GreetingState::Done;
                greetingTimer = 0;
            }
        }

        if (greetingState != GreetingState::None && distSquared >= fGreetDistanceReset * fGreetDistanceReset)
        {
            greetingState = GreetingState::None;
            greetingTimer = 0;
        }

        actorState.setGreetingTimer(greetingTimer);
        actorState.setGreetingState(greetingState);
    }

    void Actors::turnActorToFacePlayer(const MWWorld::Ptr& actor, Actor& actorState, const osg::Vec3f& dir) const
    {
        const CreatureStats& stats = actor.getClass().getCreatureStats(actor);
        if (stats.getMovementFlag(CreatureStats::Flag_ForceJump)
            || stats.getMovementFlag(CreatureStats::Flag_ForceSneak))
            return;

        auto& movementSettings = actor.getClass().getMovementSettings(actor);
        movementSettings.mPosition[1] = 0;
        movementSettings.mPosition[0] = 0;

        if (!actorState.isTurningToPlayer())
        {
            float from = dir.x();
            float to = dir.y();
            float angle = std::atan2(from, to);
            actorState.setAngleToPlayer(angle);
            double deltaAngle = Misc::normalizeAngle(angle - actor.getRefData().getPosition().rot[2]);
            if (!Settings::game().mSmoothMovement || std::abs(deltaAngle) > osg::DegreesToRadians(60.0))
                actorState.setTurningToPlayer(true);
        }
    }

    void Actors::stopCombat(const MWWorld::Ptr& ptr) const
    {
        auto& ai = ptr.getClass().getCreatureStats(ptr).getAiSequence();
        std::vector<MWWorld::Ptr> targets;
        if (ai.getCombatTargets(targets))
        {
            std::set<MWWorld::Ptr> allySet;
            getActorsSidingWith(ptr, allySet);
            std::vector<MWWorld::Ptr> allies(allySet.begin(), allySet.end());
            for (const auto& ally : allies)
                ally.getClass().getCreatureStats(ally).getAiSequence().stopCombat(targets);
            for (const auto& target : targets)
                target.getClass().getCreatureStats(target).getAiSequence().stopCombat(allies);
        }
    }

    // Finding 1866: ONE PLAYER'S FINE IS PAID, AND THE WITNESS LETS IT GO. Vanilla ends the whole fight there (stopCombat:
    // the witness and its allies against everybody they fight). Here it is that player's side, the player with their
    // companions and summons, and a friend of their party who had come to help and owes nothing (finePaidFor); both ways. A
    // fight with anybody else goes on. Whom each remembers striking goes too, or the companion's next look round
    // (engageCombat) begins it again.
    void Actors::endFightWithSide(const MWWorld::Ptr& witness, const MWWorld::Ptr& foe) const
    {
        std::set<MWWorld::Ptr> theirs;
        std::set<MWWorld::Ptr> ours;
        getActorsSidingWith(foe, theirs);
        getActorsSidingWith(witness, ours);
        std::vector<MWWorld::Ptr> foes;
        witness.getClass().getCreatureStats(witness).getAiSequence().getCombatTargets(foes);
        for (const MWWorld::Ptr& other : foes)
        {
            const MWWorld::Ptr leader = isPlayerOrAvatar(other) ? other : getPlayerLeader(other);
            if (!leader.isEmpty() && finePaidFor(foe, leader))
                getActorsSidingWith(leader, theirs);
        }
        const auto letGo = [](const std::set<MWWorld::Ptr>& side, const std::set<MWWorld::Ptr>& others) {
            const std::vector<MWWorld::Ptr> targets(others.begin(), others.end());
            for (const MWWorld::Ptr& actor : side)
            {
                CreatureStats& stats = actor.getClass().getCreatureStats(actor);
                stats.getAiSequence().stopCombat(targets);
                const ESM::RefNum struck = stats.getHitAttemptActor();
                if (struck.isSet() && std::any_of(targets.begin(), targets.end(), [&](const MWWorld::Ptr& target) {
                        return target.getCellRef().getRefNum() == struck;
                    }))
                    stats.setHitAttemptActor({});
            }
        };
        letGo(ours, theirs);
        letGo(theirs, ours);
    }

    void Actors::engageCombat(
        const MWWorld::Ptr& actor1, const MWWorld::Ptr& actor2, SidingCache& cachedAllies, bool againstPlayer) const
    {
        CreatureStats& creatureStats1 = actor1.getClass().getCreatureStats(actor1);
        if (creatureStats1.isDead() || creatureStats1.getAiSequence().isInCombat(actor2))
            return;

        const CreatureStats& creatureStats2 = actor2.getClass().getCreatureStats(actor2);
        if (creatureStats2.isDead())
            return;

        if (beyondEngageRange(actor1, actor2))
            return;

        // If this is set to true, actor1 will start combat with actor2 if the awareness check at the end of the method
        // returns true
        bool aggressive = false;

        // Get actors allied with actor1. Includes those following or escorting actor1, actors following or escorting
        // those actors, (recursive) and any actor currently being followed or escorted by actor1
        const std::set<MWWorld::Ptr>& allies1 = cachedAllies.getActorsSidingWith(actor1);

        const auto mechanicsManager = MWBase::Environment::get().getMechanicsManager();
        // If an ally of actor1 has been attacked by actor2 or has attacked actor2, start combat between actor1 and
        // actor2
        for (const MWWorld::Ptr& ally : allies1)
        {
            if (creatureStats1.getAiSequence().isInCombat(ally))
                continue;

            ESM::RefNum allyHitNum = ally.getClass().getCreatureStats(ally).getHitAttemptActor();
            if (allyHitNum.isSet() && actor2.getCellRef().getRefNum() == allyHitNum)
            {
                mechanicsManager->startCombat(actor1, actor2, &cachedAllies.getActorsSidingWith(actor2));
                // Also set the same hit attempt actor. Otherwise, if fighting the player, they may stop combat
                // if the player gets out of reach, while the ally would continue combat with the player
                creatureStats1.setHitAttemptActor(allyHitNum);
                return;
            }

            // If there's been no attack attempt yet but an ally of actor1 is in combat with actor2, become aggressive
            // to actor2
            if (ally.getClass().getCreatureStats(ally).getAiSequence().isInCombat(actor2))
                aggressive = true;
        }

        MWWorld::Ptr player = MWMechanics::getPlayer();
        // Siding is symmetric (an actor sides with whom it follows and who follows it,
        // recursively), so "sides with the player or ANY avatar" is one any_of over the
        // actor's own ally set — no avatar registry walk needed (backlog 292).
        const auto sidesWithAPlayer = [&](const std::set<MWWorld::Ptr>& allies) {
            return std::any_of(allies.begin(), allies.end(), MWMechanics::isPlayerOrAvatar);
        };
        bool isPlayerFollowerOrEscorter = sidesWithAPlayer(allies1);

        // If actor2 and at least one actor2 are in combat with actor1, actor1 and its allies start combat with them
        // Doesn't apply for player followers/escorters
        if (!aggressive && !isPlayerFollowerOrEscorter)
        {
            // Check that actor2 is in combat with actor1
            if (creatureStats2.getAiSequence().isInCombat(actor1))
            {
                const std::set<MWWorld::Ptr>& allies2 = cachedAllies.getActorsSidingWith(actor2);
                // Check that an ally of actor2 is also in combat with actor1
                for (const MWWorld::Ptr& ally2 : allies2)
                {
                    if (ally2 != actor2 && ally2.getClass().getCreatureStats(ally2).getAiSequence().isInCombat(actor1))
                    {
                        mechanicsManager->startCombat(actor1, actor2, &allies2);
                        // Also have actor1's allies start combat (OT3-875: those in actor2's room)
                        for (const MWWorld::Ptr& ally1 : allies1)
                            if (ally1 != player && MWMP::roomsMeet(ally1, actor2))
                                mechanicsManager->startCombat(ally1, actor2, &allies2);
                        return;
                    }
                }
            }
        }

        if (isTargetMagicallyHidden(actor2))
            return;

        // Stop here if target is unreachable
        if (!canFight(actor1, actor2))
            return;

        // If set in the settings file, player followers and escorters will become aggressive toward enemies in combat
        // with them or the player
        if (!aggressive && isPlayerFollowerOrEscorter && Settings::game().mFollowersAttackOnSight)
        {
            if (creatureStats2.getAiSequence().isInCombat(actor1))
                aggressive = true;
            else
            {
                for (const MWWorld::Ptr& ally : allies1)
                {
                    if (ally != actor1 && creatureStats2.getAiSequence().isInCombat(ally))
                    {
                        aggressive = true;
                        break;
                    }
                }
            }
        }

        // Do aggression check if actor2 is the player or a player follower or escorter
        if (!aggressive)
        {
            if (againstPlayer || sidesWithAPlayer(cachedAllies.getActorsSidingWith(actor2)))
            {
                // Player followers and escorters with high fight should not initiate combat with the player or with
                // other player followers or escorters
                if (!isPlayerFollowerOrEscorter)
                    aggressive = isAggressive(actor1, actor2);
            }
        }

        // Make guards go aggressive with hostile creatures and werewolves that are in combat
        const auto world = MWBase::Environment::get().getWorld();
        if (!aggressive && actor1.getClass().isClass(actor1, "Guard") && creatureStats2.getAiSequence().isInCombat())
        {
            // Check if the creature is too far
            static const float fAlarmRadius
                = world->getStore().get<ESM::GameSetting>().find("fAlarmRadius")->mValue.getFloat();
            const float sqrDist = (actor1.getRefData().getPosition().asVec3() - actor2.getRefData().getPosition().asVec3())
                                      .length2();
            if (sqrDist > fAlarmRadius * fAlarmRadius)
                return;

            // Check if the guard is under a calm spell
            if (creatureStats1.getMagicEffects().getOrDefault(ESM::MagicEffect::CalmHumanoid).getMagnitude() > 0)
                return;

            // Check if the target is immobile or under a calm spell
            if (!isAggressionCapable(actor2))
                return;

            // Check if the target is a werewolf or aggressive creature
            bool targetIsCreature = !actor2.getClass().isNpc();
            // MP: measured against the player the creature is FIGHTING -- on the peer that is
            // an avatar, and getPlayer() is a parked dummy whose fight term means nothing.
            MWWorld::Ptr creatureFoe = player;
            if (targetIsCreature)
            {
                MWWorld::Ptr combatTarget;
                if (creatureStats2.getAiSequence().getCombatTarget(combatTarget) && isPlayerOrAvatar(combatTarget))
                    creatureFoe = combatTarget;
            }
            bool targetIsAggressiveCreature = targetIsCreature ? getFightTerm(actor2, creatureFoe) >= 100
                                                               : actor2.getClass().getNpcStats(actor2).isWerewolf();
            if (targetIsAggressiveCreature)
            {
                bool followerOrEscorter = false;
                // ...unless the creature has allies
                if (targetIsCreature)
                {
                    for (const auto& package : creatureStats2.getAiSequence())
                    {
                        // The follow package must be first or have nothing but combat before it
                        if (package->sideWithTarget())
                        {
                            followerOrEscorter = true;
                            break;
                        }
                        else if (package->getTypeId() != MWMechanics::AiPackageTypeId::Combat)
                            break;
                    }
                }
                // Morrowind also checks "known werewolf" flag, but the player is never in combat
                // so this code is unreachable for the player
                if (!followerOrEscorter)
                    aggressive = true;
            }
        }

        // If any of the above conditions turned actor1 aggressive towards actor2, do an awareness check. If it passes,
        // start combat with actor2.
        if (aggressive)
        {
            const bool los = world->getLOS(actor1, actor2) && mechanicsManager->awarenessCheck(actor2, actor1);

            if (los)
                mechanicsManager->startCombat(actor1, actor2, &cachedAllies.getActorsSidingWith(actor2));
        }
    }

    void Actors::adjustMagicEffects(const MWWorld::Ptr& creature, float duration) const
    {
        CreatureStats& creatureStats = creature.getClass().getCreatureStats(creature);
        const bool wasDead = creatureStats.isDead();

        creatureStats.getActiveSpells().update(creature, duration);

        if (!wasDead && creatureStats.isDead())
        {
            // The actor was killed by a magic effect. Figure out if the player was responsible for it.
            const ActiveSpells& spells = creatureStats.getActiveSpells();
            const MWWorld::Ptr player = getPlayer();
            std::set<MWWorld::Ptr> playerFollowers;
            getActorsSidingWith(player, playerFollowers);

            for (const ActiveSpells::ActiveSpellParams& spell : spells)
            {
                bool actorKilled = false;

                MWWorld::Ptr caster = MWBase::Environment::get().getWorldModel()->getPtr(spell.getCaster());
                if (caster.isEmpty())
                    continue;
                for (const auto& effect : spell.getEffects())
                {
                    static const std::array<ESM::RefId, 7> damageEffects{
                        ESM::MagicEffect::FireDamage,
                        ESM::MagicEffect::ShockDamage,
                        ESM::MagicEffect::FrostDamage,
                        ESM::MagicEffect::Poison,
                        ESM::MagicEffect::SunDamage,
                        ESM::MagicEffect::DamageHealth,
                        ESM::MagicEffect::AbsorbHealth,
                    };

                    const bool isDamageEffect = std::find(damageEffects.begin(), damageEffects.end(), effect.mEffectId)
                        != damageEffects.end();

                    if (isDamageEffect)
                    {
                        if (caster.getClass().isNpc() && caster.getClass().getNpcStats(caster).isWerewolf())
                            caster.getClass().getNpcStats(caster).addWerewolfKill();
                        // MP: an avatar's spell is a player's spell (the crime lands on its
                        // owner), and so is one cast by an avatar's companion -- actorKilled
                        // finds that companion's leader. The local player's followers as before.
                        const bool casterIsPlayer = isPlayerOrAvatar(caster);
                        const bool casterFollowsPlayer
                            = playerFollowers.find(caster) != playerFollowers.end();
                        if (casterIsPlayer || casterFollowsPlayer || !getPlayerLeader(caster).isEmpty())
                        {
                            MWBase::Environment::get().getMechanicsManager()->actorKilled(
                                creature, casterIsPlayer || !casterFollowsPlayer ? caster : player);
                            actorKilled = true;
                            break;
                        }
                    }
                }

                if (actorKilled)
                    break;
            }
        }

        // updateSummons assumes the actor belongs to a cell.
        // This assumption isn't always valid for the player character.
        if (!creature.isInCell())
            return;

        if (!creatureStats.getSummonedCreatureMap().empty())
            updateSummons(creature, mTimerDisposeSummonsCorpses == 0.f);
    }

    void Actors::restoreDynamicStats(const MWWorld::Ptr& ptr, double hours, bool sleep) const
    {
        MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
        if (stats.isDead())
            return;

        const MWWorld::Store<ESM::GameSetting>& settings
            = MWBase::Environment::get().getESMStore()->get<ESM::GameSetting>();

        if (sleep)
        {
            const auto [health, magicka] = getRestorationPerHourOfSleep(ptr);

            DynamicStat<float> stat = stats.getHealth();
            stat.setCurrent(static_cast<float>(stat.getCurrent() + health * hours));
            stats.setHealth(stat);

            double restoreHours = hours;
            const bool stunted
                = stats.getMagicEffects().getOrDefault(ESM::MagicEffect::StuntedMagicka).getMagnitude() > 0;
            if (stunted)
            {
                // Stunted Magicka effect should be taken into account.
                float remainingTime = getStuntedMagickaDuration(ptr);

                // Take a maximum remaining duration of Stunted Magicka effects (-1 is a constant one) in game hours.
                if (remainingTime > 0)
                {
                    double timeScale = MWBase::Environment::get().getWorld()->getTimeManager()->getGameTimeScale();
                    if (timeScale == 0.0)
                        timeScale = 1;

                    restoreHours = std::max(0.0, hours - remainingTime * timeScale / 3600.f);
                }
                else if (remainingTime == -1)
                    restoreHours = 0;
            }

            if (restoreHours > 0)
            {
                stat = stats.getMagicka();
                stat.setCurrent(static_cast<float>(stat.getCurrent() + magicka * restoreHours));
                stats.setMagicka(stat);
            }
        }

        // Current fatigue can be above base value due to a fortify effect.
        // In that case stop here and don't try to restore.
        DynamicStat<float> fatigue = stats.getFatigue();
        if (fatigue.getCurrent() >= fatigue.getBase())
            return;

        // Restore fatigue
        static const float fFatigueReturnBase = settings.find("fFatigueReturnBase")->mValue.getFloat();
        static const float fFatigueReturnMult = settings.find("fFatigueReturnMult")->mValue.getFloat();
        static const float fEndFatigueMult = settings.find("fEndFatigueMult")->mValue.getFloat();

        const float endurance = stats.getAttribute(ESM::Attribute::Endurance).getModified();

        float normalizedEncumbrance = ptr.getClass().getNormalizedEncumbrance(ptr);
        if (normalizedEncumbrance > 1)
            normalizedEncumbrance = 1;

        const float x
            = (fFatigueReturnBase + fFatigueReturnMult * (1 - normalizedEncumbrance)) * (fEndFatigueMult * endurance);

        fatigue.setCurrent(static_cast<float>(fatigue.getCurrent() + 3600 * x * hours));
        stats.setFatigue(fatigue);
    }

    void Actors::calculateRestoration(const MWWorld::Ptr& ptr, float duration) const
    {
        if (ptr.getClass().getCreatureStats(ptr).isDead())
            return;

        MWMechanics::CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);

        // Current fatigue can be above base value due to a fortify effect.
        // In that case stop here and don't try to restore.
        DynamicStat<float> fatigue = stats.getFatigue();
        if (fatigue.getCurrent() >= fatigue.getBase())
            return;

        // Restore fatigue
        const float endurance = stats.getAttribute(ESM::Attribute::Endurance).getModified();
        const MWWorld::Store<ESM::GameSetting>& settings
            = MWBase::Environment::get().getESMStore()->get<ESM::GameSetting>();
        static const float fFatigueReturnBase = settings.find("fFatigueReturnBase")->mValue.getFloat();
        static const float fFatigueReturnMult = settings.find("fFatigueReturnMult")->mValue.getFloat();

        const float x = fFatigueReturnBase + fFatigueReturnMult * endurance;

        fatigue.setCurrent(fatigue.getCurrent() + duration * x);
        stats.setFatigue(fatigue);
    }

    bool Actors::isAttackPreparing(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return false;
        return it->second->getCharacterController().isAttackPreparing();
    }

    std::string Actors::animStateProbe(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return "none";
        return it->second->getCharacterController().animStateProbe();
    }

    bool Actors::isRunning(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return false;
        return it->second->getCharacterController().isRunning();
    }

    bool Actors::isSneaking(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return false;
        return it->second->getCharacterController().isSneaking();
    }

    static void updateDrowning(const MWWorld::Ptr& ptr, float duration, bool isKnockedOut, bool isPlayer)
    {
        const auto& actorClass = ptr.getClass();
        NpcStats& stats = actorClass.getNpcStats(ptr);

        // When npc stats are just initialized, mTimeToStartDrowning == -1 and we should get value from GMST
        static const float fHoldBreathTime = MWBase::Environment::get()
                                                 .getESMStore()
                                                 ->get<ESM::GameSetting>()
                                                 .find("fHoldBreathTime")
                                                 ->mValue.getFloat();
        if (stats.getTimeToStartDrowning() == -1.f)
            stats.setTimeToStartDrowning(fHoldBreathTime);

        // OT3-916: A PLACED AVATAR WHOSE OWNER STANDS DRY DOES NOT DROWN. Its owner's game says where
        // the player is (the WoW model), and the peer's hp is the player's: s712 on 871d1e5d, A's
        // body fell out from under a cave floor its owner's pose was inside and drowned under the
        // cell's water for 3.5 min while A's client stood dry at z 780 -- and the player died.
        // avatars.lua marks the body (mp.setAvatarDry) while the owner's feet are above the water.
        if (!isPlayer && MWMP::isAvatarDry(ptr.getCellRef().getRefNum()))
        {
            stats.setTimeToStartDrowning(fHoldBreathTime);
            return;
        }

        if (!isPlayer && stats.getTimeToStartDrowning() < fHoldBreathTime / 2)
        {
            AiSequence& seq = actorClass.getCreatureStats(ptr).getAiSequence();
            if (seq.getTypeId() != AiPackageTypeId::Breathe) // Only add it once
                seq.stack(AiBreathe(), ptr);
        }

        const MWBase::World* const world = MWBase::Environment::get().getWorld();
        const bool knockedOutUnderwater
            = (isKnockedOut && world->isUnderwater(ptr.getCell(), osg::Vec3f(ptr.getRefData().getPosition().asVec3())));
        if ((world->isSubmerged(ptr) || knockedOutUnderwater)
            && stats.getMagicEffects().getOrDefault(ESM::MagicEffect::WaterBreathing).getMagnitude() == 0)
        {
            float timeLeft = 0.0f;
            if (knockedOutUnderwater)
                stats.setTimeToStartDrowning(0);
            else
            {
                timeLeft = stats.getTimeToStartDrowning() - duration;
                if (timeLeft < 0.0f)
                    timeLeft = 0.0f;
                stats.setTimeToStartDrowning(timeLeft);
            }

            const bool godmode = isPlayer && world->getGodModeState();

            if (timeLeft == 0.0f && !godmode)
            {
                // If drowning, apply 3 points of damage per second
                static const float fSuffocationDamage
                    = world->getStore().get<ESM::GameSetting>().find("fSuffocationDamage")->mValue.getFloat();
                // A peer-ruled player drowns on the peer (mwmp/puppets.hpp peerRulesBody);
                // the report lands in the bars. The breath timer above still runs for the UI.
                // A puppet drowns on its holder, never locally (backlog 290).
                if (!(isPlayer && MWMP::peerRulesBody()) && !MWMP::isPuppet(ptr.getCellRef().getRefNum()))
                {
                    DynamicStat<float> health = stats.getHealth();
                    health.setCurrent(health.getCurrent() - fSuffocationDamage * duration);
                    stats.setHealth(health);
                }

                // Play a drowning sound
                MWBase::SoundManager* sndmgr = MWBase::Environment::get().getSoundManager();
                auto soundDrown = ESM::RefId::stringRefId("drown");
                if (!sndmgr->getSoundPlaying(ptr, soundDrown))
                    sndmgr->playSound3D(ptr, soundDrown, 1.0f, 1.0f);

                if (isPlayer)
                    MWBase::Environment::get().getWindowManager()->activateHitOverlay(false);
            }
        }
        else
            stats.setTimeToStartDrowning(fHoldBreathTime);
    }

    static void updateEquippedLight(const MWWorld::Ptr& ptr, float duration, bool mayEquip)
    {
        // A player's body on another screen (a puppet) or on the sim peer (an avatar) wears
        // what its owner equipped, mirrored by script; it is not an NPC deciding whether it
        // is dark enough for a torch. The daytime branch below unequipped the mirrored torch
        // the frame after every equip, so a friend saw it only on a client slow enough for that
        // frame to last (s148, #120/#127/#129 red, green in isolation).
        const ESM::RefNum ref = ptr.getCellRef().getRefNum();
        const bool mirrored = MWMP::isPuppet(ref) || MWMP::isAvatar(ref);
        const bool isPlayer = (ptr == getPlayer());

        const auto& actorClass = ptr.getClass();
        auto& inventoryStore = actorClass.getInventoryStore(ptr);

        auto heldIter = inventoryStore.getSlot(MWWorld::InventoryStore::Slot_CarriedLeft);

        /**
         * Automatically equip NPCs torches at night and unequip them at day
         */
        if (!isPlayer && !mirrored)
        {
            auto torchIter = std::find_if(std::begin(inventoryStore), std::end(inventoryStore), [&](auto entry) {
                return entry.getType() == ESM::Light::sRecordId && entry.getClass().canBeEquipped(entry, ptr).first;
            });
            if (mayEquip)
            {
                if (torchIter != inventoryStore.end())
                {
                    if (!actorClass.getCreatureStats(ptr).getAiSequence().isInCombat())
                    {
                        // For non-hostile NPCs, unequip whatever is in the left slot in favor of a light.
                        if (heldIter != inventoryStore.end() && heldIter->getType() != ESM::Light::sRecordId)
                            inventoryStore.unequipItem(*heldIter);
                    }
                    else if (heldIter == inventoryStore.end() || heldIter->getType() == ESM::Light::sRecordId)
                    {
                        // For hostile NPCs, see if they have anything better to equip first
                        auto shield = inventoryStore.getPreferredShield();
                        if (shield != inventoryStore.end())
                            inventoryStore.equip(MWWorld::InventoryStore::Slot_CarriedLeft, shield);
                    }

                    heldIter = inventoryStore.getSlot(MWWorld::InventoryStore::Slot_CarriedLeft);

                    // If we have a torch and can equip it, then equip it now.
                    if (heldIter == inventoryStore.end())
                    {
                        inventoryStore.equip(MWWorld::InventoryStore::Slot_CarriedLeft, torchIter);
                    }
                }
            }
            else
            {
                if (heldIter != inventoryStore.end() && heldIter->getType() == ESM::Light::sRecordId)
                {
                    // At day, unequip lights and auto equip shields
                    auto shield = inventoryStore.getPreferredShield();
                    if (shield != inventoryStore.end())
                        inventoryStore.equip(MWWorld::InventoryStore::Slot_CarriedLeft, shield);
                    else
                        inventoryStore.unequipSlot(MWWorld::InventoryStore::Slot_CarriedLeft);
                }
            }
        }

        heldIter = inventoryStore.getSlot(MWWorld::InventoryStore::Slot_CarriedLeft);

        // If holding a light...
        const auto world = MWBase::Environment::get().getWorld();
        MWRender::Animation* anim = world->getAnimation(ptr);
        if (heldIter.getType() == MWWorld::ContainerStore::Type_Light && anim && anim->getCarriedLeftShown())
        {
            // Use time from the player's light
            if (isPlayer)
            {
                float timeRemaining = heldIter->getClass().getRemainingUsageTime(*heldIter);

                // -1 is infinite light source. Other negative values are treated as 0.
                if (timeRemaining != -1.0f)
                {
                    timeRemaining -= duration;
                    if (timeRemaining <= 0.f)
                    {
                        inventoryStore.remove(*heldIter, 1); // remove it
                        return;
                    }

                    heldIter->getClass().setRemainingUsageTime(*heldIter, timeRemaining);
                }
            }

            // Both NPC and player lights extinguish in water.
            // Finding 2291: a mirrored body's goes out when its owner's does (their engine takes it away and the next
            // equipment says so). A copy runs a little ahead of its owner and a flooded room's water can be another
            // on each screen: the copy alone got its feet wet, and the torch was gone there for as long as it burned.
            if (!mirrored && world->isSwimming(ptr))
            {
                inventoryStore.remove(*heldIter, 1); // remove it

                // ...But, only the player makes a sound.
                if (isPlayer)
                    MWBase::Environment::get().getSoundManager()->playSound(
                        ESM::RefId::stringRefId("torch out"), 1.0, 1.0, MWSound::Type::Sfx, MWSound::PlayMode::NoEnv);
            }
        }
    }

    void Actors::updateCrimePursuit(const MWWorld::Ptr& ptr, float duration, SidingCache& cachedAllies) const
    {
        const MWWorld::Ptr player = getPlayer();
        if (ptr == player)
            return;

        const auto& actorClass = ptr.getClass();
        if (!actorClass.isNpc())
            return;

        // get stats of witness
        CreatureStats& creatureStats = ptr.getClass().getCreatureStats(ptr);
        NpcStats& npcStats = ptr.getClass().getNpcStats(ptr);

        const auto& playerClass = player.getClass();
        const auto& playerStats = playerClass.getNpcStats(player);
        if (playerStats.isWerewolf())
            return;

        const auto mechanicsManager = MWBase::Environment::get().getMechanicsManager();
        const auto world = MWBase::Environment::get().getWorld();

        // Finding 1753: a page's copy of a guard hunts nobody of itself (as its fights, finding 1433). It never carries the
        // chase out, so it never ends one, and Npc::activate answered "in combat" long after the guard had given up.
        if (MWMP::judgesItsFights(ptr) && actorClass.isClass(ptr, "Guard")
            && !creatureStats.getAiSequence().isInPursuit() && !creatureStats.getAiSequence().isInCombat()
            && creatureStats.getMagicEffects().getOrDefault(ESM::MagicEffect::CalmHumanoid).getMagnitude() == 0)
        {
            const MWWorld::ESMStore& esmStore = world->getStore();
            static const int cutoff = esmStore.get<ESM::GameSetting>().find("iCrimeThreshold")->mValue.getInteger();
            static const int iCrimeThresholdMultiplier
                = esmStore.get<ESM::GameSetting>().find("iCrimeThresholdMultiplier")->mValue.getInteger();

            // WHO THIS GUARD MIGHT PURSUE. Vanilla has exactly one candidate -- the player --
            // and on the SIM PEER that is its own idle dummy, so a guard evaluated a bounty
            // belonging to nobody and no real player was ever pursued for anything.
            //
            // The avatars are the bodies real players drive (MWMP registry, see puppets.hpp).
            // In singleplayer that registry is empty, so this loop runs exactly once with the
            // player and behaves as it always did.
            const auto pursue = [&](const MWWorld::Ptr& criminal, int bounty) -> bool {
                // Force dialogue on sight if bounty is greater than the cutoff
                // In vanilla morrowind, the greeting dialogue is scripted to either arrest the player (< 5000 bounty)
                // or attack (>= 5000 bounty)
                if (bounty < cutoff)
                    return false;
                // TODO: do not run these two every frame. keep an Aware state for each actor and update it every 0.2 s
                // or so?
                if (!world->getLOS(ptr, criminal) || !mechanicsManager->awarenessCheck(criminal, ptr))
                    return false;
                // Finding 3863: a player in a fight with a guard cannot answer the window of a second one.
                const auto guardFights = [&] {
                    const std::vector<MWWorld::Ptr> fighting = getActorsFighting(criminal);
                    return std::any_of(fighting.begin(), fighting.end(),
                        [](const MWWorld::Ptr& other) { return other.getClass().isClass(other, "Guard"); });
                };
                const bool joins = bounty >= MWMP::kDeathWarrant && MWMP::isAvatar(criminal.getCellRef().getRefNum())
                    && !doneWithSide(ptr, criminal) && MWMP::joinsTheFight(bounty, guardFights());
                if (joins || bounty >= cutoff * iCrimeThresholdMultiplier)
                {
                    // Finding 2430: he has killed them for it. Below that bounty he still comes to arrest them.
                    if (doneWithSide(ptr, criminal))
                        return false;
                    ESM::RefNum criminalNum = criminal.getCellRef().getRefNum();
                    mechanicsManager->startCombat(ptr, criminal, &cachedAllies.getActorsSidingWith(criminal));
                    // Stops the guard from quitting combat if the criminal is unreachable
                    creatureStats.setHitAttemptActor(criminalNum);
                }
                else
                    creatureStats.getAiSequence().stack(AiPursue(criminal), ptr);
                creatureStats.setAlarmed(true);
                const int crimeId = world->getPlayer().getNewCrimeId();
                // MP: tie the id to the avatar, so ITS paid fine is the one that calms this guard,
                // and keep it per criminal (OT3-504): the guard's one NpcStats id is the local
                // player's, and another avatar's pursuit would overwrite it.
                if (MWMP::isAvatar(criminal.getCellRef().getRefNum()))
                {
                    MWMP::noteCrimeOffender(crimeId, criminal.getCellRef().getRefNum());
                    MWMP::noteWitnessCrime(
                        ptr.getCellRef().getRefNum(), criminal.getCellRef().getRefNum(), crimeId, 0, 0);
                    // Registered (no Fight bonus) so that avatar's paid fine stops this fight.
                    MWMP::addAvatarGrudge(ptr.getCellRef().getRefNum(), criminal.getCellRef().getRefNum(), 0);
                }
                else
                    npcStats.setCrimeId(crimeId);
                return true;
            };

            // The local player first, so singleplayer order is untouched. A guard pursues ONE
            // target, so the first match wins.
            if (!pursue(player, playerStats.getBounty()))
            {
                const std::vector<const Actor*> bodies = avatarBodies(); // the players' bodies (finding 613)
                for (const Actor* other : bodies)
                {
                    if (other->isInvalid())
                        continue;
                    const MWWorld::Ptr& body = other->getPtr();
                    const ESM::RefNum ref = body.getCellRef().getRefNum();
                    if (body.getClass().getCreatureStats(body).isDead())
                        continue;
                    // OT3-294: just revived (protection window): no arrest, no attack until it ends.
                    if (MWMP::isAvatarUnharmed(ref))
                        continue;
                    // OT3-208: a guard in another phase does not see this player.
                    if (!MWMP::phasesMeet(ptr.getCellRef().getRefNum(), ref))
                        continue;
                    // OT3-875: nor one in another held interior (mwmp/puppets.hpp roomsMeet).
                    if (!MWMP::roomsMeet(ptr, body))
                        continue;
                    // Finding 805: nor one too far off to be chased (a friend near the guard keeps it running).
                    if (!MWMP::chasePicks(ptr, body))
                        continue;
                    // A werewolf avatar is not pursued for its bounty (as the player is not, above).
                    if (body.getClass().isNpc() && body.getClass().getNpcStats(body).isWerewolf())
                        continue;
                    if (pursue(body, MWMP::avatarBounty(ref)))
                    {
                        // ONCE PER AVATAR, not once per frame. The outer guard (isInPursuit /
                        // isInCombat) is supposed to stop re-entry, and for a wanted AVATAR it
                        // evidently does not latch the same way it does for the player -- this
                        // printed 13,444 times in a two-minute scenario. The behaviour is right
                        // and re-stacking is what vanilla does anyway; the LOG is what needed
                        // bounding, and a line per frame per guard would drown a real server.
                        static std::set<uint32_t> sAnnounced;
                        if (sAnnounced.insert(ref.mIndex).second)
                            Log(Debug::Info) << "[mp] guard pursuing wanted avatar " << ref.mIndex
                                             << " bounty=" << MWMP::avatarBounty(ref);
                        break;
                    }
                }
            }
        }

        // if I was a witness to a crime
        if (npcStats.getCrimeId() != -1)
        {
            // if you've paid for your crimes and I haven't noticed
            // (The local player's crime only: an avatar's is kept per criminal, below.)
            if (npcStats.getCrimeId() <= world->getPlayer().getCrimeId())
            {
                // Calm witness down
                if (ptr.getClass().isClass(ptr, "Guard"))
                    creatureStats.getAiSequence().stopPursuit();
                stopCombat(ptr);

                // Reset factors to attack
                creatureStats.setAttacked(false);
                creatureStats.setAlarmed(false);
                creatureStats.setAiSetting(AiSetting::Fight, ptr.getClass().getBaseFightRating(ptr));

                // Restore original disposition
                npcStats.setCrimeDispositionModifier(0);

                // Update witness crime id
                npcStats.setCrimeId(-1);
            }
        }

        // MP (OT3-504 crime #9): the crimes of AVATARS this witness saw, one per character. A
        // character whose crimes are paid (its own CrimeCleared, or the shared mark) is no longer
        // pursued or fought by this witness and its disposition toward that character is restored;
        // another character's unpaid crime keeps its pursuit, fight and disposition untouched.
        // Never non-empty without avatars, so single player is the vanilla block above.
        const ESM::RefNum witnessRef = ptr.getCellRef().getRefNum();
        const std::vector<std::string> paidOffenders
            = MWMP::takePaidWitnessCrimes(witnessRef, world->getPlayer().getCrimeId());
        for (const std::string& offender : paidOffenders)
        {
            MWMP::forgiveAvatarGrudge(witnessRef, offender);
            Log(Debug::Info) << "[mp] witness " << witnessRef.mIndex << " forgives a paid crime; still unpaid: "
                             << (MWMP::hasWitnessCrimes(witnessRef) ? "yes" : "no");
            const MWWorld::Ptr foe
                = MWBase::Environment::get().getWorldModel()->getPtr(MWMP::avatarBodyOf(offender));
            if (foe.isEmpty())
                continue;
            endFightWithSide(ptr, foe);
            creatureStats.getAiSequence().erasePackagesIf([&](const auto& package) {
                return package->getTypeId() == AiPackageTypeId::Pursue && package->getTarget() == foe;
            });
        }
        // The last unpaid crime gone (and none of the local player's): no longer alarmed.
        if (!paidOffenders.empty() && npcStats.getCrimeId() == -1 && !MWMP::hasWitnessCrimes(witnessRef))
        {
            creatureStats.setAttacked(false);
            creatureStats.setAlarmed(false);
        }

        // MP: characters whose crimes were just paid: stop fighting each of them, nobody else.
        for (const ESM::RefNum& paid : MWMP::takeSettledGrudges(ptr.getCellRef().getRefNum()))
        {
            const MWWorld::Ptr foe = MWBase::Environment::get().getWorldModel()->getPtr(paid);
            if (!foe.isEmpty())
                endFightWithSide(ptr, foe);
        }
    }

    void Actors::addActor(const MWWorld::Ptr& ptr, bool updateImmediately)
    {
        removeActor(ptr, true);

        MWRender::Animation* anim = MWBase::Environment::get().getWorld()->getAnimation(ptr);
        if (!anim)
            return;
        const auto it = mActors.emplace(mActors.end(), ptr, *anim);
        mAvatarIndex.listChanged();
        mIndex.emplace(ptr.mRef, it);

        if (updateImmediately)
            it->getCharacterController().update(0);

        // We should initially hide actors outside of processing range.
        // Note: since we update player after other actors, distance will be incorrect during teleportation.
        // Do not update visibility if player was teleported, so actors will be visible during teleportation frame.
        if (MWBase::Environment::get().getWorld()->getPlayer().wasTeleported())
            return;

        updateVisibility(ptr, it->getCharacterController());
    }

    // Finding 1512: once a frame, who of the other players is drawn past the actors processing range (farplayers.hpp).
    void Actors::chooseFarPlayers()
    {
        mFarPlayers.begin();
        const float range = static_cast<float>(Settings::game().mActorsProcessingRange);
        mFarPlayersLand = MWBase::Environment::get().getWorld()->getRenderingManager()->getViewDistance();
        const int party = MWMP::partyOfPlayer(MWMP::localPlayer());
        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            const ESM::RefNum ref = actor.getPtr().getCellRef().getRefNum();
            if (!MWMP::isPlayerPuppet(ref))
                continue;
            mFarPlayers.ask(ref, nearestSimDistanceSqr(actor.getPtr().getRefData().getPosition().asVec3()),
                party > 0 && MWMP::partyOfPlayer(MWMP::playerOfPuppet(ref)) == party, range, mFarPlayersLand);
        }
        mFarPlayers.choose(Settings::game().mFarPlayers);
    }

    namespace
    {
        // OT3-3383: whoever serves a player that is too many to be shown here is not shown either. A body on the ground is.
        // Never on the simulator or in single player: nobody is left out there (MWMP::setUnshownMasters).
        bool offStage(const MWWorld::Ptr& ptr)
        {
            return MWMP::masterUnshown(ptr.getCellRef().getRefNum())
                && !ptr.getClass().getCreatureStats(ptr).isDead();
        }
    }

    void Actors::updateVisibility(const MWWorld::Ptr& ptr, CharacterController& ctrl)
    {
        MWWorld::Ptr player = MWMechanics::getPlayer();
        if (ptr == player)
            return;

        if (offStage(ptr))
        {
            ptr.getRefData().getBaseNode()->setNodeMask(0);
            return;
        }

        // An actor in an interior the server is holding ALWAYS processes. Distance is
        // meaningless across a door — the room may be a mile from the peer's avatar in world
        // units — so a range check would cull exactly the NPCs the server asked to simulate.
        // This is what lets an indoor quest advance while the peer stands somewhere else.
        const bool heldInterior
            = MWBase::Environment::get().getWorld()->isAnchoredInterior(ptr.getCell());

        // NEAREST ANCHOR, not just the player — one shared reduction (actorutil), because the
        // pasted-per-site version is exactly how the animation gate got missed and froze NPCs
        // under a healthy holder.
        const osg::Vec3f actorPos = ptr.getRefData().getPosition().asVec3();
        const float dist = std::sqrt(nearestSimDistanceSqr(actorPos));
        float actorsProcessingRange = actorProcessingRange(ptr); // OT3-3717
        const float bodiesEnd = actorsProcessingRange;
        // Finding 1512: another player who has one of the far places is drawn as far as the land is.
        if (mFarPlayers.shows(ptr.getCellRef().getRefNum()))
            actorsProcessingRange = std::max(actorsProcessingRange, mFarPlayersLand);
        // OT3-3725: ...and who has lost it, until they have faded out.
        const int friendId = MWMP::playerOfPuppet(ptr.getCellRef().getRefNum());
        const bool leaves = friendId != 0 && Settings::game().mWebFarPlayersLeave;
        const float place = leaves
            ? mFarFade.place(friendId, mFarPlayers.shows(ptr.getCellRef().getRefNum()), dist > bodiesEnd)
            : 0.f;
        if (place > 0.f)
            actorsProcessingRange = std::max(actorsProcessingRange, mFarPlayersLand);
        if (!heldInterior && dist > actorsProcessingRange)
        {
            ptr.getRefData().getBaseNode()->setNodeMask(0);
            return;
        }
        else
            ptr.getRefData().getBaseNode()->setNodeMask(MWRender::Mask_Actor);

        // Fade away actors on large distance (>90% of actor's processing distance)
        float visibilityRatio = 1.0;
        const float fadeStartDistance = actorsProcessingRange * 0.9f;
        const float fadeEndDistance = actorsProcessingRange;
        // A held interior is never faded: `dist` to it is meaningless, and fading would make
        // the peer's own view of those actors wrong without changing whether they simulate.
        const float fadeRatio
            = heldInterior ? 0.f : (dist - fadeStartDistance) / (fadeEndDistance - fadeStartDistance);
        if (fadeRatio > 0)
            visibilityRatio -= std::max(0.f, fadeRatio);

        visibilityRatio = std::min(1.f, visibilityRatio);

        if (leaves && !heldInterior) // the fade at the bodies' own end, or as much of the land's as the place counts
            visibilityRatio = std::max(
                std::clamp((bodiesEnd - dist) / (bodiesEnd * 0.1f), 0.f, 1.f), visibilityRatio * place);
        // OT3-3299: another player who comes into view out there does so in half a second, not in one picture.
        else if (!leaves && friendId != 0)
            visibilityRatio *= mFarFade.drawn(friendId, dist > bodiesEnd);

        ctrl.setVisibility(visibilityRatio);
    }

    void Actors::removeActor(const MWWorld::Ptr& ptr, bool keepActive)
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
        {
            if (!keepActive)
                removeTemporaryEffects(iter->second->getPtr());
            iter->second->invalidate();
            mIndex.erase(iter);
        }
    }

    void Actors::castSpell(const MWWorld::Ptr& ptr, const ESM::RefId& spellId, bool scriptedSpell) const
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
            iter->second->getCharacterController().castSpell(spellId, scriptedSpell);
    }

    bool Actors::isActorDetected(const MWWorld::Ptr& actor, const MWWorld::Ptr& observer) const
    {
        if (!actor.getClass().isActor())
            return false;

        // If an observer is NPC, check if he detected an actor
        if (!observer.isEmpty() && observer.getClass().isNpc())
        {
            return MWBase::Environment::get().getWorld()->getLOS(observer, actor)
                && MWBase::Environment::get().getMechanicsManager()->awarenessCheck(actor, observer);
        }

        // Otherwise check if any actor in AI processing range sees the target actor
        std::vector<MWWorld::Ptr> neighbors;
        osg::Vec3f position(actor.getRefData().getPosition().asVec3());
        getObjectsInRange(position, static_cast<float>(Settings::game().mActorsProcessingRange), neighbors);
        for (const MWWorld::Ptr& neighbor : neighbors)
        {
            if (neighbor == actor)
                continue;
            // Finding 1300: a figure from somebody else's story sees nothing (canReportCrime).
            if (!MWMP::phasesMeet(neighbor.getCellRef().getRefNum(), actor.getCellRef().getRefNum()))
                continue;

            const bool result = MWBase::Environment::get().getWorld()->getLOS(neighbor, actor)
                && MWBase::Environment::get().getMechanicsManager()->awarenessCheck(actor, neighbor);

            if (result)
                return true;
        }

        return false;
    }

    void Actors::updateActor(const MWWorld::Ptr& old, const MWWorld::Ptr& ptr) const
    {
        const auto iter = mIndex.find(old.mRef);
        if (iter != mIndex.end())
            iter->second->updatePtr(ptr);
    }

    void Actors::dropActors(const MWWorld::CellStore* cellStore, const MWWorld::Ptr& ignore)
    {
        for (Actor& actor : mActors)
        {
            if (!actor.isInvalid() && actor.getPtr().isInCell() && actor.getPtr().getCell() == cellStore
                && actor.getPtr() != ignore)
            {
                // Finding 3849: on the simulator a room goes the moment its last player is out, and their body may still be
                // listed in it, its move by script (count 0) not carried out yet. It is not gone: it keeps its spells, and so
                // does whoever goes along. One deleted meanwhile ends them there (World::deleteObject).
                const MWWorld::CellRef& left = actor.getPtr().getCellRef();
                if (!MWMP::isSimPeer() || (left.getCount() != 0 && !MWMP::isAvatar(left.getRefNum())))
                    removeTemporaryEffects(actor.getPtr());
                mIndex.erase(actor.getPtr().mRef);
                actor.invalidate();
            }
        }
    }

    void Actors::predictAndAvoidCollisions(float duration) const
    {
        if (!MWBase::Environment::get().getMechanicsManager()->isAIActive())
            return;

        const float minGap = 10.f;
        const float maxDistForPartialAvoiding = 200.f;
        const float maxDistForStrictAvoiding = 100.f;
        const float maxTimeToCheck = 2.0f;
        const bool giveWayWhenIdle = Settings::game().mNPCsGiveWay;

        const MWWorld::Ptr player = getPlayer();
        const MWBase::World* const world = MWBase::Environment::get().getWorld();

        struct CacheEntry
        {
            MWWorld::Ptr mPtr;
            float mMaxSpeed;
            osg::Vec3f mHalfExtents;
            Movement& mMovement;
        };

        // OT3-656, SIM PEER ONLY (0 on clients and in single player: the vanilla loop below).
        const int farTick = simFarActorTick();

        std::vector<CacheEntry> cache;
        cache.reserve(mActors.size());
        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            // OT3-656: an asleep actor neither steers nor is steered round. Its character
            // controller does not run (Actors::update), so a correction written into its
            // movement only sat there until it woke; and it stands outside every player's
            // processing range, where nothing walks up to it.
            if (farTick > 0 && actor.isSimAsleep())
                continue;
            const MWWorld::Ptr& ptr = actor.getPtr();
            const MWWorld::Class& cls = ptr.getClass();
            cache.push_back({ ptr, cls.getMaxSpeed(ptr), world->getHalfExtents(ptr), cls.getMovementSettings(ptr) });
        }

        // OT3-656: on the peer, with more than a handful of actors, each one is checked against
        // the actors near it (AvoidanceGrid) and not against every actor in every loaded cell.
        const bool useGrid = farTick > 0 && cache.size() > 32;
        AvoidanceGrid grid;
        std::vector<std::size_t> nearby;
        if (useGrid)
        {
            for (std::size_t i = 0; i < cache.size(); ++i)
                grid.add(cache[i].mPtr.getRefData().getPosition().asVec3(), i);
            grid.build();
        }

        for (const CacheEntry& cached : cache)
        {
            const MWWorld::Ptr& ptr = cached.mPtr;
            if (ptr == player)
                continue; // Don't interfere with player controls.
            // OT3-1063 finding 292 (the sim peer turns this on): an avatar moves by its player's
            // input and a puppet by its holder's stream; a correction here would steer them off the
            // pose their owner sees. Both are still actors the others steer round.
            if (MWMP::isAvatar(ptr.getCellRef().getRefNum()) || MWMP::isPuppet(ptr.getCellRef().getRefNum()))
                continue;

            const float maxSpeed = cached.mMaxSpeed;
            if (maxSpeed == 0.0)
                continue; // Can't move, so there is no sense to predict collisions.

            Movement& movement = cached.mMovement;
            const osg::Vec2f origMovement(movement.mPosition[0], movement.mPosition[1]);
            const bool isMoving = origMovement.length2() > 0.01;
            if (movement.mPosition[1] < 0)
                continue; // Actors can not see others when move backward.

            // Moving NPCs always should avoid collisions.
            // Standing NPCs give way to moving ones if they are not in combat (or pursue) mode and either
            // follow player or have a AIWander package with non-empty wander area.
            bool shouldAvoidCollision = isMoving;
            bool shouldGiveWay = false;
            bool shouldTurnToApproachingActor = !isMoving;
            MWWorld::Ptr currentTarget; // Combat or pursue target (NPCs should not avoid collision with their targets).
            const auto& aiSequence = ptr.getClass().getCreatureStats(ptr).getAiSequence();
            if (!aiSequence.isEmpty())
            {
                const auto& package = aiSequence.getActivePackage();
                if (package.getTypeId() == AiPackageTypeId::Follow)
                {
                    shouldAvoidCollision = true;
                }
                else if (package.getTypeId() == AiPackageTypeId::Wander && giveWayWhenIdle)
                {
                    if (!static_cast<const AiWander&>(package).isStationary())
                        shouldGiveWay = true;
                }
                else if (package.getTypeId() == AiPackageTypeId::Combat
                    || package.getTypeId() == AiPackageTypeId::Pursue)
                {
                    currentTarget = package.getTarget();
                    shouldAvoidCollision = isMoving;
                    shouldTurnToApproachingActor = false;
                }
            }

            if (!shouldAvoidCollision && !shouldGiveWay)
                continue;

            const osg::Vec2f baseSpeed = origMovement * maxSpeed;
            const osg::Vec3f basePos = ptr.getRefData().getPosition().asVec3();
            const float baseRotZ = ptr.getRefData().getPosition().rot[2];
            const osg::Vec3f& halfExtents = cached.mHalfExtents;
            const float maxDistToCheck = isMoving ? maxDistForPartialAvoiding : maxDistForStrictAvoiding;

            float timeToCheck = maxTimeToCheck;
            if (!shouldGiveWay && !aiSequence.isEmpty())
                timeToCheck = std::min(
                    timeToCheck, getTimeToDestination(**aiSequence.begin(), basePos, maxSpeed, duration, halfExtents));

            // Finding 1232: it has gone round people for long enough, and walks past them now.
            const bool heldUp = MWMP::isSimPeer() && MWMP::isHeldUp(ptr.getCellRef().getRefNum());

            float timeToCollision = timeToCheck;
            osg::Vec2f movementCorrection(0, 0);
            float angleToApproachingActor = 0;

            // Predict a collision with one other actor (the loop below runs it for each).
            const auto considerOther = [&](const CacheEntry& otherCached) {
                const MWWorld::Ptr& otherPtr = otherCached.mPtr;
                if (otherPtr == ptr || otherPtr == currentTarget)
                    return;
                if (heldUp
                    && (MWMP::isAvatar(otherPtr.getCellRef().getRefNum()) || walksWithPlayer(otherPtr)
                        || playerSide(otherPtr) != 0))
                    return;

                const osg::Vec3f& otherHalfExtents = otherCached.mHalfExtents;
                const osg::Vec3f deltaPos = otherPtr.getRefData().getPosition().asVec3() - basePos;
                const osg::Vec2f relPos = Misc::rotateVec2f(osg::Vec2f(deltaPos.x(), deltaPos.y()), baseRotZ);
                const float dist = deltaPos.length();

                // Ignore actors which are not close enough or come from behind.
                if (dist > maxDistToCheck || relPos.y() < 0)
                    return;

                // OT3-1063 finding 293 (sim peer): only actors this one can meet. The peer holds every
                // phase side by side and a phase's variant copy stands where its original stands;
                // physics lets them pass (phasefilter.hpp), so steering round one is swerving round
                // nothing. Held interiors share coordinates (OT3-874). Both inert off the peer.
                if (!MWMP::phasesMeet(ptr.getCellRef().getRefNum(), otherPtr.getCellRef().getRefNum())
                    || !MWMP::roomsMeet(ptr, otherPtr))
                    return;

                // Don't check for a collision if vertical distance is greater then the actor's height.
                if (deltaPos.z() > halfExtents.z() * 2 || deltaPos.z() < -otherHalfExtents.z() * 2)
                    return;

                const osg::Vec3f speed = otherCached.mMovement.asVec3() * otherCached.mMaxSpeed;
                const float rotZ = otherPtr.getRefData().getPosition().rot[2];
                const osg::Vec2f relSpeed
                    = Misc::rotateVec2f(osg::Vec2f(speed.x(), speed.y()), baseRotZ - rotZ) - baseSpeed;

                float collisionDist = minGap + halfExtents.x() + otherHalfExtents.x();
                collisionDist = std::min(collisionDist, relPos.length());

                // Find the earliest `t` when |relPos + relSpeed * t| == collisionDist.
                const float vr = relPos.x() * relSpeed.x() + relPos.y() * relSpeed.y();
                const float v2 = relSpeed.length2();
                const float dh = vr * vr - v2 * (relPos.length2() - collisionDist * collisionDist);
                if (dh <= 0 || v2 == 0)
                    return; // No solution; distance is always >= collisionDist.
                const float t = (-vr - std::sqrt(dh)) / v2;

                if (t < 0 || t > timeToCollision)
                    return;

                // Check visibility and awareness last as it's expensive.
                if (!MWBase::Environment::get().getWorld()->getLOS(otherPtr, ptr))
                    return;
                if (!MWBase::Environment::get().getMechanicsManager()->awarenessCheck(otherPtr, ptr))
                    return;

                timeToCollision = t;
                angleToApproachingActor = std::atan2(deltaPos.x(), deltaPos.y());
                const osg::Vec2f posAtT = relPos + relSpeed * t;
                const float coef = (posAtT.x() * relSpeed.x() + posAtT.y() * relSpeed.y())
                    / (collisionDist * collisionDist * maxSpeed)
                    * std::clamp(
                        (maxDistForPartialAvoiding - dist) / (maxDistForPartialAvoiding - maxDistForStrictAvoiding),
                        0.f, 1.f);
                movementCorrection = posAtT * coef;
                if (otherPtr.getClass().getCreatureStats(otherPtr).isDead())
                    // In case of dead body still try to go around (it looks natural), but reduce the correction twice.
                    movementCorrection.y() *= 0.5f;
            };

            // Iterate through all other actors and predict collisions.
            if (useGrid)
            {
                grid.nearby(basePos, nearby);
                for (const std::size_t index : nearby)
                    considerOther(cache[index]);
            }
            else
            {
                for (const CacheEntry& otherCached : cache)
                    considerOther(otherCached);
            }

            if (timeToCollision < timeToCheck)
            {
                // Try to evade the nearest collision.
                osg::Vec2f newMovement = origMovement + movementCorrection;
                // Step to the side rather than backward. Otherwise player will be able to push the NPC far away from
                // it's original location.
                newMovement.y() = std::max(newMovement.y(), 0.f);
                newMovement.normalize();
                if (isMoving)
                    newMovement *= origMovement.length(); // Keep the original speed.
                // Finding 528: not over an edge, into deep water or onto lava. A player who walked at somebody
                // on a bridge walked them off it. Then it keeps to its own way, or stands.
                if (MWMP::isSimPeer() && !isMovementSafe(ptr, osg::Vec3f(newMovement.x(), newMovement.y(), 0.f)))
                    continue;
                movement.mPosition[0] = newMovement.x();
                movement.mPosition[1] = newMovement.y();
                if (shouldTurnToApproachingActor)
                    zTurn(ptr, angleToApproachingActor);
            }
        }
    }

    bool Actors::farAiEnabled() const
    {
        return farAiSettings().mEnabled;
    }

    void Actors::collectFarAiBodies()
    {
        // The players' bodies on this peer, from the actors themselves: they move every frame,
        // where the server's anchor list is resent every few seconds. Avatars are a handful.
        mFarAiScratch.clear();
        mFarAiBodyRooms.clear();
        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            const MWWorld::Ptr& ptr = actor.getPtr();
            if (!ptr.isInCell() || !MWMP::isAvatar(ptr.getCellRef().getRefNum()))
                continue;
            const MWWorld::CellStore* cell = ptr.getCell();
            if (cell->isExterior())
                mFarAiScratch.push_back(ptr.getRefData().getPosition().asVec3());
            else if (std::find(mFarAiBodyRooms.begin(), mFarAiBodyRooms.end(), cell) == mFarAiBodyRooms.end())
                mFarAiBodyRooms.push_back(cell);
        }
        mFarAiBodies.assign(mFarAiScratch);
    }

    bool Actors::isFarAiCandidate(const MWWorld::Ptr& ptr, bool luaDisablesAi) const
    {
        // Only ambient AI is ever decimated: an actor standing about or wandering. Everything a
        // player or a quest is waiting on stays full rate:
        //  - a player's body (avatar) and any puppet: never AI-driven here;
        //  - combat or pursuit with anyone: attack timing, blocking, fleeing and the target choice
        //    are frame-sensitive, and an NPC-vs-NPC fight ends in deaths players see;
        //  - any other active package (Travel, Escort, Follow, Activate, AvoidDoor, Face, Breathe,
        //    InternalTravel, Cast): scripted walks and quest escorts, whose arrival scripts wait
        //    on them, and transient packages that exist to get out of a player's way;
        //  - a follower or escort of a player anywhere in its sequence (getPlayerLeader);
        //  - knocked down or dead (no AI anyway), or AI disabled by Lua.
        if (luaDisablesAi || !ptr.isInCell())
            return false;
        const ESM::RefNum ref = ptr.getCellRef().getRefNum();
        if (MWMP::isAvatar(ref) || MWMP::isPuppet(ref) || MWMP::isPlayerPuppet(ref))
            return false;
        if (!isConscious(ptr))
            return false;
        const AiSequence& seq = ptr.getClass().getCreatureStats(ptr).getAiSequence();
        if (seq.isInCombat() || seq.isInPursuit())
            return false;
        const AiPackageTypeId type = seq.getTypeId();
        if (type != AiPackageTypeId::None && type != AiPackageTypeId::Wander)
            return false;
        return getPlayerLeader(ptr).isEmpty();
    }

    bool Actors::isFarFromPlayers(const MWWorld::Ptr& ptr, float distance) const
    {
        // Interiors: far unless a player's body is in the same room (distance across a door means
        // nothing; a held room with nobody in it is far).
        const MWWorld::CellStore* cell = ptr.getCell();
        if (!cell->isExterior())
            return std::find(mFarAiBodyRooms.begin(), mFarAiBodyRooms.end(), cell) == mFarAiBodyRooms.end();
        // Exteriors: horizontal distance to the nearest player body, and to the nearest live
        // anchor too (a player whose body has not spawned yet, or a body a few frames behind its
        // owner's last report). The peer's own player is a parked dummy and does not count.
        const osg::Vec3f pos = ptr.getRefData().getPosition().asVec3();
        const float limit2 = distance * distance;
        const bool wide = distance > MWWorld::SimAnchorGrid::sCellSize;
        const float body2 = wide ? mFarAiBodies.nearestAllSqr(pos) : mFarAiBodies.nearestNearbySqr(pos);
        if (body2 <= limit2)
            return false;
        const MWWorld::SimAnchorGrid& anchors = MWBase::Environment::get().getWorld()->getSimAnchorGrid();
        const float anchor2 = wide ? anchors.nearestAllSqr(pos) : anchors.nearestNearbySqr(pos);
        return anchor2 > limit2;
    }

    void Actors::reportFarAi(int farThisFrame, int skippedThisFrame)
    {
        mFarAiFarLastFrame = farThisFrame;
        mFarAiSkippedLastFrame = skippedThisFrame;
        const double now
            = std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
        if (mFarAiWindowStart < 0)
            mFarAiWindowStart = now;
        ++mFarAiWindowFrames;
        mFarAiWindowFar += farThisFrame;
        mFarAiWindowSkipped += skippedThisFrame;
        mFarAiWindowActors += static_cast<long long>(mActors.size());
        const double elapsed = now - mFarAiWindowStart;
        if (elapsed < sFarAiReportSec)
            return;
        // THE SOAK READS THIS LINE (simpeer.ts forwards "[mp]" lines to the world log at info):
        // skipped/s is the AI work saved; far and actors are per-frame averages over the window.
        const double frames = static_cast<double>(mFarAiWindowFrames);
        const FarAiSettings& settings = farAiSettings();
        Log(Debug::Info) << "[mp] far AI: " << std::llround(static_cast<double>(mFarAiWindowSkipped) / elapsed)
                         << " actor AI runs skipped/s, far " << std::llround(static_cast<double>(mFarAiWindowFar) / frames)
                         << " of " << std::llround(static_cast<double>(mFarAiWindowActors) / frames)
                         << " actors per frame, " << mFarAiWindowFrames << " frames in " << std::llround(elapsed)
                         << " s (every " << settings.mEvery << " beyond " << std::lround(settings.mDistance) << " u)";
        mFarAiWindowStart = now;
        mFarAiWindowFrames = 0;
        mFarAiWindowFar = 0;
        mFarAiWindowSkipped = 0;
        mFarAiWindowActors = 0;
    }

    void Actors::update(float duration, bool paused)
    {
        if (!paused)
        {
            const float updateEquippedLightInterval = 1.0f;

            if (mTimerUpdateHeadTrack >= 0.3f)
                mTimerUpdateHeadTrack = 0;

            if (mTimerUpdateHello >= sUpdateHelloInterval)
                mTimerUpdateHello = 0;

            if (mTimerDisposeSummonsCorpses >= 0.2f)
                mTimerDisposeSummonsCorpses = 0;

            if (mTimerUpdateEquippedLight >= updateEquippedLightInterval)
                mTimerUpdateEquippedLight = 0;

            // show torches only when there are darkness and no precipitations
            MWBase::World* const world = MWBase::Environment::get().getWorld();
            const bool showTorches = world->useTorches();
            // OT3-2669: the peer's own player stands at one spot for the whole world (mwmp/torchlight.hpp).
            const auto showsTorch = [&, simPeer = MWMP::isSimPeer()](const MWWorld::Ptr& ptr) {
                return simPeer && ptr.isInCell() ? world->useTorchesIn(*ptr.getCell()) : showTorches;
            };

            const MWWorld::Ptr player = getPlayer();

            /// \todo move update logic to Actor class where appropriate

            SidingCache cachedAllies{ *this, true }; // will be filled as engageCombat iterates

            const bool aiActive = MWBase::Environment::get().getMechanicsManager()->isAIActive();
            tickFallen(duration); // finding 2430

            // OT3-656, SIM PEER ONLY: 0 on clients and in single player, where everything below
            // that reads it is the vanilla path.
            const int farTick = simFarActorTick();
            SimTierCounts& tiers = simTierCounts();
            if (farTick > 0)
            {
                ++mSimTickFrame;
                tiers.mActors = tiers.mInRange = tiers.mAsleep = tiers.mAsleepTicked = 0;
            }
            const ESM::RefNum attackedByPlayerNum = player.getClass().getCreatureStats(player).getHitAttemptActor();
            if (attackedByPlayerNum.isSet())
            {
                const MWWorld::Ptr playerHitAttemptActor
                    = MWBase::Environment::get().getWorldModel()->getPtr(attackedByPlayerNum);

                if (!playerHitAttemptActor.isInCell())
                    player.getClass().getCreatureStats(player).setHitAttemptActor({});
            }
            // OT3-698: far-actor AI decimation (sim peer only, off unless [simPeer] farAi).
            const FarAiSettings& farAi = farAiSettings();
            int farThisFrame = 0;
            int skippedThisFrame = 0;
            if (farAi.mEnabled)
            {
                ++mFarAiFrame;
                collectFarAiBodies();
            }

            // AI and magic effects update
            for (Actor& actor : mActors)
            {
                if (actor.isInvalid())
                    continue;
                const bool isPlayer = actor.getPtr() == player;
                CharacterController& ctrl = actor.getCharacterController();
                MWBase::LuaManager::ActorControls* luaControls
                    = MWBase::Environment::get().getLuaManager()->getActorControls(actor.getPtr());

                // NEAREST ANCHOR, not just the player — one shared reduction (actorutil).
                //
                // This gate decides whether an actor gets AI AT ALL. On a normal client there
                // are no anchors and it is exactly the vanilla check. On a headless sim peer
                // the "player" is its own parked avatar, so measuring only from that meant
                // every NPC near a REAL player got no AI. A held interior always processes:
                // distance across a door is meaningless, and the server asked for that room.
                // OT3-3714: whoever serves a player who is not shown here is out of range, wherever it stands (offStage).
                const bool inProcessingRange = !offStage(actor.getPtr()) && inSimProcessingRange(actor.getPtr());

                // OT3-656, SIM PEER ONLY: AN ACTOR NOBODY IS NEAR TICKS EVERY Nth FRAME. Out of
                // every player's processing range its AI, animation and physics are already
                // off (the gates below); what still ran for it every frame is the rest of this
                // loop body: awareness, magic effects, fatigue, the engage timer. An asleep
                // actor (actorutil isSimAsleep: idle, alive, not fighting, not following) pays
                // that once in farTick frames with the skipped time added, so a spell's
                // duration and a fatigue bar advance by the same total. The answer is
                // recomputed every frame: it wakes the frame a player comes in range, a fight
                // starts or a script gives it a package, and pays what it skipped first.
                float actorDuration = duration;
                if (farTick > 0)
                {
                    const bool asleep = !isPlayer && isSimAsleep(actor.getPtr(), inProcessingRange);
                    actor.setSimAsleep(asleep);
                    ++tiers.mActors;
                    if (inProcessingRange)
                        ++tiers.mInRange;
                    if (asleep)
                    {
                        ++tiers.mAsleep;
                        // Staggered by the ref's own number, so the ticks spread over frames.
                        const unsigned slot = actor.getPtr().getCellRef().getRefNum().mIndex;
                        if ((mSimTickFrame + slot) % static_cast<unsigned>(farTick) != 0)
                        {
                            actor.addSimSleepDt(duration);
                            // The one piece on its own clock: a carried light burns by the second.
                            if (mTimerUpdateEquippedLight == 0
                                && actor.getPtr().getClass().hasInventoryStore(actor.getPtr()))
                                updateEquippedLight(
                                    actor.getPtr(), updateEquippedLightInterval, showsTorch(actor.getPtr()));
                            continue;
                        }
                        ++tiers.mAsleepTicked;
                    }
                    actorDuration += actor.takeSimSleepDt();
                }

                // If dead or no longer in combat, no longer store any actors who attempted to hit us. Also remove for
                // the player.
                // OT3-914: an AVATAR is a player body here too (mwmechanics/hitattempt.hpp). Its AI is
                // off, so it is never "in combat", and the old !isPlayer test wiped its memory of the
                // actor it struck the next frame: its follower's 1 s engage check missed it and never
                // joined the fight. It keeps the memory while that actor fights, as the player does.
                CreatureStats& ownStats = actor.getPtr().getClass().getCreatureStats(actor.getPtr());
                const bool playerBody = isPlayer || MWMP::isAvatar(actor.getPtr().getCellRef().getRefNum());
                if (dropsOwnHitAttempt(
                        playerBody, ownStats.isDead(), ownStats.getAiSequence().isInCombat(), inProcessingRange))
                {
                    ownStats.setHitAttemptActor({});
                    ESM::RefNum playerHitNum = player.getClass().getCreatureStats(player).getHitAttemptActor();
                    if (playerHitNum.isSet() && playerHitNum == actor.getPtr().getCellRef().getRefNum())
                        player.getClass().getCreatureStats(player).setHitAttemptActor({});
                }
                else if (!isPlayer && playerBody)
                {
                    // The avatar's side of the player's two clears: the foe-side one above (the foe
                    // dropped its own memory) and the not-in-cell one before this loop. Looked up from
                    // here, once per avatar per frame, so no avatar list is walked per actor.
                    const ESM::RefNum foeNum = ownStats.getHitAttemptActor();
                    if (ownStats.isDead())
                        ownStats.setHitAttemptActor({});
                    else if (foeNum.isSet())
                    {
                        const MWWorld::Ptr foe = MWBase::Environment::get().getWorldModel()->getPtr(foeNum);
                        const bool found = !foe.isEmpty() && foe.getClass().isActor();
                        const bool inCell = found && foe.isInCell();
                        const CreatureStats* foeStats = found ? &foe.getClass().getCreatureStats(foe) : nullptr;
                        // OT3-1063 (finding 525): the foe may be another player's body (a duel), which
                        // holds no Combat package: it fights while the two exchange blows. And a foe
                        // this player may not fight (the duel is over, they partied up) is forgotten.
                        const ESM::RefNum ownNum = actor.getPtr().getCellRef().getRefNum();
                        const bool foeFights = MWMP::isAvatar(foeNum)
                            ? MWMP::lastAvatarAttacker(foeNum, MWMP::kPlayerBlowMemorySec) == ownNum
                                || MWMP::lastAvatarAttacker(ownNum, MWMP::kPlayerBlowMemorySec) == foeNum
                            : foeStats != nullptr && foeStats->getAiSequence().isInCombat();
                        if (playerBodyHitAttemptStale(found, inCell, foeStats != nullptr && foeStats->isDead(),
                                foeFights, inCell && inSimProcessingRange(foe))
                            || !playerSidesMayFight(actor.getPtr(), foe))
                            ownStats.setHitAttemptActor({});
                    }
                }

                // OT3-698: an actor far from every player body (and only doing ambient AI) runs its
                // AI every farAi.mEvery-th frame with the skipped frames' time banked (farai.hpp):
                // aiDuration is that run's dt (OT3-656's actorDuration plus the frames it skipped),
                // negative on a skipped frame. Everything else below (magic effects, awareness,
                // drowning, lights, movement, physics) still takes actorDuration every frame.
                float aiDuration = actorDuration;
                if (farAi.mEnabled && !isPlayer)
                {
                    const bool isFar = aiActive && inProcessingRange
                        && isFarAiCandidate(actor.getPtr(), luaControls != nullptr && luaControls->mDisableAI)
                        && isFarFromPlayers(actor.getPtr(), farAi.mDistance);
                    aiDuration = actor.getFarAi().step(isFar, actorDuration, mFarAiFrame, farAi.mEvery);
                    if (isFar)
                        ++farThisFrame;
                    if (aiDuration < 0.f)
                        ++skippedThisFrame;
                }
                const bool aiSkipped = aiDuration < 0.f;

                // A skipped frame does not advance the aggression check's timer; the next AI run
                // advances it by the whole banked time, so it fires at the same rate in real time.
                const Misc::TimerStatus engageCombatTimerStatus
                    = aiSkipped ? Misc::TimerStatus::Waiting : actor.updateEngageCombatTimer(aiDuration);
                // Finding 1146: a summon, hireling or escort does not wall off its master's friends.
                if (engageCombatTimerStatus == Misc::TimerStatus::Elapsed)
                    world->refreshBodyMaster(actor.getPtr());

                // For dead actors we need to update looping spell particles
                if (actor.getPtr().getClass().getCreatureStats(actor.getPtr()).isDead())
                {
                    // They can be added during the death animation
                    if (!actor.getPtr().getClass().getCreatureStats(actor.getPtr()).isDeathAnimationFinished())
                        adjustMagicEffects(actor.getPtr(), actorDuration);
                    ctrl.updateContinuousVfx();
                }
                else
                {
                    MWWorld::Scene* worldScene = MWBase::Environment::get().getWorldScene();
                    const bool cellChanged = worldScene->hasCellChanged();
                    const MWWorld::Ptr actorPtr = actor.getPtr(); // make a copy of the map key to avoid it being
                                                                  // invalidated when the player teleports
                    updateActor(actorPtr, actorDuration);

                    // Looping magic VFX update
                    // Note: we need to do this before any of the animations are updated.
                    // Reaching the text keys may trigger Hit / Spellcast (and as such, particles),
                    // so updating VFX immediately after that would just remove the particle effects instantly.
                    // There needs to be a magic effect update in between.
                    ctrl.updateContinuousVfx();

                    if (!cellChanged && worldScene->hasCellChanged())
                    {
                        return; // for now abort update of the old cell when cell changes by teleportation magic effect
                                // a better solution might be to apply cell changes at the end of the frame
                    }
                    if (aiActive && inProcessingRange && aiSkipped)
                    {
                        // OT3-698: no AI this frame. Keep walking where the last AI run pointed:
                        // CharacterController::update zeroed the movement after the last frame, and
                        // a zero here would stop (and, with smooth movement, stutter) every far
                        // walker. No rotation is replayed: the next run turns for the banked time
                        // (ScopedSteeringTimeScale below).
                        Movement& movement = actor.getPtr().getClass().getMovementSettings(actor.getPtr());
                        movement.mPosition[0] = actor.getFarAi().side();
                        movement.mPosition[1] = actor.getFarAi().forward();
                    }
                    else if (aiActive && inProcessingRange)
                    {
                        // ...and never AS an aggressor: its AI is off, so a combat package
                        // stacked on it would never execute but would still read as "in
                        // combat" to everything that asks (retaliation, guards, greetings).
                        // The template record's Fight rating must not make players hostile.
                        const bool actorIsAvatar = MWMP::isAvatar(actor.getPtr().getCellRef().getRefNum());
                        if (engageCombatTimerStatus == Misc::TimerStatus::Elapsed && !actorIsAvatar)
                        {
                            if (!isPlayer)
                                adjustCommandedActor(actor.getPtr());
                            // OT3-1063 (finding 525): after the Command check above.
                            const bool actorOnSide = playerSide(actor.getPtr()) > 0;
                            // Finding 2430: is it done with a player who died fighting it?
                            const bool done = MWMP::anyDoneWith(actor.getPtr().getCellRef().getRefNum());
                            // Finding 1433: a page's copy fights whom the simulator says (mwmp/pagefight.hpp).
                            const bool judges = MWMP::judgesItsFights(actor.getPtr());

                            for (const Actor& otherActor : mActors)
                            {
                                if (!judges)
                                    break;
                                if (otherActor.isInvalid())
                                    continue;
                                if (otherActor.getPtr() == actor.getPtr() || isPlayer) // player is not AI-controlled
                                    continue;
                                // AN AVATAR IS A PLAYER FOR AGGRESSION. engageCombat only runs the
                                // fight-rating check when the other actor is the player, and on the
                                // sim peer the player is its own idle dummy -- so no creature or
                                // hostile NPC ever attacked a connected player unprovoked: cliff
                                // racers, rats and bandits all stood and watched. Retaliation
                                // (mechanicsmanagerimp.cpp actorAttacked) had the same blind
                                // spot and is fixed beside this. See mwmp/puppets.hpp.
                                const MWWorld::Ptr& other = otherActor.getPtr();
                                // Finding 2658: the simulator's own idle body is nobody to fall upon. It is never
                                // hidden and nobody likes it, and companion.lua turned each such fight on the
                                // nearest player up to 8192 units away, seen or not.
                                if (other == player && MWMP::isSimPeer())
                                    continue;
                                // Finding 613: engageCombat does nothing past this distance, and on
                                // the peer nearly every pair is past it; asked before the lookups.
                                if (beyondEngageRange(actor.getPtr(), other))
                                    continue;
                                // A protected avatar (a revive's window) is not picked as a fresh
                                // target (a fight already running carries on). A player in a menu
                                // is (OT3-535 decision 4: busy is social only).
                                if (MWMP::isAvatarBusy(other.getCellRef().getRefNum()))
                                    continue;
                                if (done && doneWithSide(actor.getPtr(), other))
                                    continue;
                                // OT3-208: an actor only sees, and so only picks, actors in its
                                // own phase (mwmp/phases.hpp); untagged actors see everyone.
                                if (!MWMP::phasesMeet(
                                        actor.getPtr().getCellRef().getRefNum(), other.getCellRef().getRefNum()))
                                    continue;
                                // OT3-1063 (finding 525): nor another player's side while the two may
                                // not hurt each other, whatever an ally's memory says of it (a
                                // friend's stray blow turned every later summon on the friend).
                                if (actorOnSide && !playerSidesMayFight(actor.getPtr(), other))
                                    continue;
                                // OT3-875: nor actors in another held interior, which share its
                                // coordinates on the sim peer (mwmp/puppets.hpp roomsMeet).
                                if (!MWMP::roomsMeet(actor.getPtr(), other))
                                    continue;
                                engageCombat(actor.getPtr(), other, cachedAllies,
                                    other == player || MWMP::isAvatar(other.getCellRef().getRefNum()));
                            }
                        }
                        // OT3-656: not on the sim peer. Head tracking only turns a head bone,
                        // which nothing on a headless peer reads, and finding the target is a
                        // scan of every loaded actor for every actor in range.
                        if (mTimerUpdateHeadTrack == 0 && farTick == 0)
                            updateHeadTracking(actor.getPtr(), mActors, isPlayer, ctrl);

                        if (actor.getPtr().getClass().isNpc() && !isPlayer)
                            updateCrimePursuit(actor.getPtr(), aiDuration, cachedAllies);

                        if (!isPlayer)
                        {
                            // Before the greeting, which plays its own idle2: a gesture makes room for it.
                            updatePuppetGesture(actor, actorDuration);
                            CreatureStats& stats = actor.getPtr().getClass().getCreatureStats(actor.getPtr());
                            if (isConscious(actor.getPtr()) && !(luaControls && luaControls->mDisableAI))
                            {
                                {
                                    // OT3-698: a run that covers banked frames may turn that much
                                    // further (1 = vanilla, every frame and everywhere off the peer).
                                    const ScopedSteeringTimeScale turnScale(
                                        actorDuration > 0.f ? aiDuration / actorDuration : 1.f);
                                    stats.getAiSequence().execute(actor.getPtr(), ctrl, aiDuration);
                                }
                                updateGreetingState(actor.getPtr(), actor, mTimerUpdateHello > 0);
                                playIdleDialogue(actor.getPtr());
                                updateMovementSpeed(actor.getPtr());
                                if (farAi.mEnabled)
                                {
                                    const Movement& movement
                                        = actor.getPtr().getClass().getMovementSettings(actor.getPtr());
                                    actor.getFarAi().rememberMovement(movement.mPosition[0], movement.mPosition[1]);
                                }
                            }
                            else if (isConscious(actor.getPtr())
                                && MWMP::isPuppet(actor.getPtr().getCellRef().getRefNum()))
                            {
                                // A PUPPET IS STILL A PERSON TO TALK TO. On a client every NPC in
                                // a held cell is a puppet with its AI off, and greetings and idle
                                // chatter lived inside the AI block -- so nobody ever turned to a
                                // player or said a word to them: a whole town of shop mannequins.
                                // Motion stays the holder's; a greeting is a look and a voice line.
                                updateGreetingState(actor.getPtr(), actor, mTimerUpdateHello > 0);
                                playIdleDialogue(actor.getPtr());
                            }
                        }
                    }
                    else if (aiActive && !isPlayer && isConscious(actor.getPtr())
                        && !(luaControls && luaControls->mDisableAI))
                    {
                        CreatureStats& stats = actor.getPtr().getClass().getCreatureStats(actor.getPtr());
                        stats.getAiSequence().execute(actor.getPtr(), ctrl, actorDuration, /*outOfRange*/ true);
                    }

                    if (inProcessingRange && actor.getPtr().getClass().isNpc())
                    {
                        // We can not update drowning state for actors outside of AI distance - they can not resurface
                        // to breathe
                        updateDrowning(actor.getPtr(), actorDuration, ctrl.isKnockedOut(), isPlayer);
                    }
                    if (mTimerUpdateEquippedLight == 0 && actor.getPtr().getClass().hasInventoryStore(actor.getPtr()))
                        updateEquippedLight(actor.getPtr(), updateEquippedLightInterval, showsTorch(actor.getPtr()));

                    if (luaControls != nullptr && isConscious(actor.getPtr()))
                        updateLuaControls(actor.getPtr(), isPlayer, *luaControls);
                }
            }

            if (farAi.mEnabled)
                reportFarAi(farThisFrame, skippedThisFrame);

            if (Settings::game().mNPCsAvoidCollisions)
                predictAndAvoidCollisions(duration);

            // OT3-656: the peer's own line for the soak, once in 600 frames (30 s at 20 fps). The
            // server log carries it (simpeer.output); the object counts are the previous frame's.
            if (farTick > 0 && mSimTickFrame % 600 == 0)
                Log(Debug::Info) << "[mp] sim tiers: actors=" << tiers.mActors << " inRange=" << tiers.mInRange
                                 << " asleep=" << tiers.mAsleep << " asleepTicked=" << tiers.mAsleepTicked
                                 << " objects=" << tiers.mObjects << " objectsSkipped=" << tiers.mObjectsSkipped
                                 << " farActorTick=" << farTick;

            mTimerUpdateHeadTrack += duration;
            mTimerUpdateEquippedLight += duration;
            mTimerUpdateHello += duration;
            mTimerDisposeSummonsCorpses += duration;

            chooseFarPlayers();
            mFarFade.advance(duration);

            // Animation/movement update
            CharacterController* playerCharacter = nullptr;
            for (Actor& actor : mActors)
            {
                if (actor.isInvalid())
                    continue;
                const bool isPlayer = actor.getPtr() == player;
                CreatureStats& stats = actor.getPtr().getClass().getCreatureStats(actor.getPtr());
                // Actors with active AI should be able to move.
                bool alwaysActive = false;
                if (!isPlayer && isConscious(actor.getPtr()) && !stats.isParalyzed())
                {
                    MWMechanics::AiSequence& seq = stats.getAiSequence();
                    alwaysActive = !seq.isEmpty() && seq.getActivePackage().alwaysActive();
                }
                // NEAREST ANCHOR, not just the player. THIS was the missed half of the
                // 2026-08-25 fix: the AI gate above went anchor-aware while this one kept
                // measuring from the player only, so an actor in an anchored cell DECIDED to
                // attack and then `ctrl.update()` never ran — setNodeMask(0),
                // setActorActive(false), continue. AI that plans and a character controller
                // that never moves anyone is exactly the "frozen NPCs under a healthy holder"
                // the one-peer-per-cell fan-out was deployed to paper over.
                // Backlog 348: another player's body is never out of range. The gate below
                // also hides the actor (setNodeMask(0)), so a friend walked out of the
                // actors processing range while the server still streamed them at mid/far
                // LOD. A player puppet runs no AI here, so keeping its controller live costs an
                // animation tick, not a brain. Only a player's (finding 522): a levelled creature
                // is a runtime puppet too, and out there its holder's copy sleeps at the marker.
                const bool playerPuppet = MWMP::isPlayerPuppet(actor.getPtr().getCellRef().getRefNum());
                // OT3-3714: ...and a servant that is not drawn does not move its legs either: no animation, no movement, no
                // physics, as out of range. Its place is set by its next pose when it is seen again (actors.lua seenAgain).
                const bool unseen = !isPlayer && offStage(actor.getPtr());
                const bool inRange = isPlayer
                    || (!unseen && (alwaysActive || playerPuppet || inSimProcessingRange(actor.getPtr())));
                // It stands where its last pose left it, not where it is: solid, it would be a wall nobody sees. Given back by
                // hand, for setActorCollisionMode below does nothing while the other half of the mode stays as it is.
                if (unseen)
                    world->setActorCollisionBody(actor.getPtr(), false); // every frame: the body may have been made anew
                else if (actor.isBodiless())
                    world->setActorCollisionBody(actor.getPtr(),
                        !actor.getPtr().getClass().getCreatureStats(actor.getPtr()).isDeathAnimationFinished());
                actor.setBodiless(unseen);
                const int activeFlag = isPlayer ? 2 : 1; // Can be changed back to '2' to keep updating bounding boxes
                                                         // off screen (more accurate, but slower)
                const int active = inRange ? activeFlag : 0;

                CharacterController& ctrl = actor.getCharacterController();
                ctrl.setActive(active);

                if (!inRange)
                {
                    actor.getPtr().getRefData().getBaseNode()->setNodeMask(0);
                    world->setActorActive(actor.getPtr(), false);
                    continue;
                }

                world->setActorActive(actor.getPtr(), true);

                const bool isDead = actor.getPtr().getClass().getCreatureStats(actor.getPtr()).isDead();
                if (!isDead && actor.getPtr().getClass().getCreatureStats(actor.getPtr()).isParalyzed())
                    ctrl.skipAnim();

                // Handle player last, in case a cell transition occurs by casting a teleportation spell
                // (would invalidate the iterator)
                if (isPlayer)
                {
                    playerCharacter = &ctrl;
                    // THE SIM PEER'S OWN PLAYER IS A DUMMY that follows players to keep their cells
                    // loaded -- so it stands where they are, solid, and nobody can see it. It blocked
                    // an avatar for a whole run leg while the owner's client ran on (s172 #170:
                    // axis 1, run, 0-9 u/s on the peer; the owner corrected by 64 u throughout).
                    // Its body collides with nothing; it still stands on the ground.
                    static const bool sHeadlessPeer = std::getenv("OPENMW_HEADLESS") != nullptr;
                    if (sHeadlessPeer)
                        world->setActorCollisionBody(actor.getPtr(), false);
                    continue;
                }

                actor.getPtr().getRefData().getBaseNode()->setNodeMask(MWRender::Mask_Actor);
                world->setActorCollisionMode(actor.getPtr(), true,
                    !actor.getPtr().getClass().getCreatureStats(actor.getPtr()).isDeathAnimationFinished());

                if (!actor.getPositionAdjusted())
                {
                    actor.getPtr().getClass().adjustPosition(actor.getPtr(), false);
                    actor.setPositionAdjusted(true);
                }

                ctrl.update(duration);

                updateVisibility(actor.getPtr(), ctrl);
            }

            if (playerCharacter)
            {
                MWBase::Environment::get().getWorld()->applyDeferredPreviewRotationToPlayer(duration);
                playerCharacter->update(duration);
                playerCharacter->setVisibility(1.f);
                MWBase::LuaManager::ActorControls* luaControls
                    = MWBase::Environment::get().getLuaManager()->getActorControls(player);
                if (luaControls && player.getClass().getMovementSettings(player).mPosition[2] < 1)
                    luaControls->mJump = false;
            }

            const bool keepsTrails = MWMP::keepsTrails();
            for (auto it = mActors.begin(); it != mActors.end();)
            {
                if (it->isInvalid())
                {
                    it = mActors.erase(it);
                    mAvatarIndex.listChanged();
                    continue;
                }
                const Actor& actor = *it;
                it++;
                if (keepsTrails && actor.getPtr().isInCell()) // finding 1919 (mwmp/lagrewind.hpp)
                {
                    const ESM::Position& at = actor.getPtr().getRefData().getPosition();
                    MWMP::noteTrail(actor.getPtr().getCellRef().getRefNum(), at.pos[0], at.pos[1], at.pos[2]);
                }
                const MWWorld::Class& cls = actor.getPtr().getClass();
                CreatureStats& stats = cls.getCreatureStats(actor.getPtr());

                // KnockedOutOneFrameLogic
                // Used for "OnKnockedOut" command
                // Put here to ensure that it's run for PRECISELY one frame.
                if (stats.getKnockedDown() && !stats.getKnockedDownOneFrame() && !stats.getKnockedDownOverOneFrame())
                { // Start it for one frame if necessary
                    stats.setKnockedDownOneFrame(true);
                    // OT3-451: a knockout this peer simulates is forwarded, so OnKnockout reaches
                    // the clients of those who fought it, not every client that watched.
                    if (MWMP::isSimPeer() && actor.getPtr().isInCell())
                    {
                        const ESM::RefNum ref = actor.getPtr().getCellRef().getRefNum();
                        if (!MWMP::isAvatar(ref) && !MWMP::isPuppet(ref) && !MWMP::isPlayerPuppet(ref))
                            MWMP::recordKnockout(ref);
                    }
                }
                else if (stats.getKnockedDownOneFrame() && !stats.getKnockedDownOverOneFrame())
                { // Turn off KnockedOutOneframe
                    stats.setKnockedDownOneFrame(false);
                    stats.setKnockedDownOverOneFrame(true);
                }
            }

            killDeadActors();
            updateSneaking(playerCharacter, duration);
        }
    }

    void Actors::notifyDied(const MWWorld::Ptr& actor)
    {
        actor.getClass().getCreatureStats(actor).notifyDied();

        // Finding 1465: the server's number came with the death, before the end of the fall, and holds it already. One more
        // here stood until actors.lua took it back, and a script that waits for the last of several (OnDeath, then
        // GetDeadCount >= 2) read it in this very frame: the Skaal village was saved after one of its two werewolves.
        // OnDeath is read once only, so a death the server has not spoken for yet does count here.
        if (mCountedBodies.erase(actor.getCellRef().getRefNum()) == 0)
            ++mDeathCount[actor.getCellRef().getRefId()];

        MWBase::Environment::get().getLuaManager()->actorDied(actor);
    }

    void Actors::resurrect(const MWWorld::Ptr& ptr)
    {
        mCountedBodies.erase(ptr.getCellRef().getRefNum()); // its next death is another one
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
        {
            if (iter->second->getCharacterController().isDead())
            {
                // Actor has been resurrected. Notify the CharacterController and re-enable collision.
                MWBase::Environment::get().getWorld()->enableActorCollision(iter->second->getPtr(), true);
                iter->second->getCharacterController().resurrect();
            }
        }
    }

    void Actors::killDeadActors()
    {
        for (Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            const MWWorld::Class& cls = actor.getPtr().getClass();
            CreatureStats& stats = cls.getCreatureStats(actor.getPtr());

            if (!stats.isDead())
                continue;

            MWBase::Environment::get().getWorld()->removeActorPath(actor.getPtr());
            CharacterController::KillResult killResult = actor.getCharacterController().kill();
            if (killResult == CharacterController::Result_DeathAnimStarted)
            {
                // Play dying words
                // Note: It's not known whether the soundgen tags scream, roar, and moan are reliable
                // for NPCs since some of the npc death animation files are missing them.
                MWBase::Environment::get().getDialogueManager()->say(actor.getPtr(), ESM::RefId::stringRefId("hit"));

                // Apply soultrap
                if (actor.getPtr().getType() == ESM::Creature::sRecordId)
                    soulTrap(actor.getPtr());

                if (cls.isEssential(actor.getPtr()))
                    MWBase::Environment::get().getWindowManager()->messageBox("#{sKilledEssential}");
            }
            else if (killResult == CharacterController::Result_DeathAnimJustFinished)
            {
                const bool isPlayer = actor.getPtr() == getPlayer();
                notifyDied(actor.getPtr());

                // Reset magic effects and recalculate derived effects
                // One case where we need this is to make sure bound items are removed upon death
                const float vampirism
                    = stats.getMagicEffects().getOrDefault(ESM::MagicEffect::Vampirism).getMagnitude();
                stats.getActiveSpells().clear(actor.getPtr());
                // Make sure spell effects are removed
                purgeSpellEffects(actor.getPtr().getCellRef().getRefNum());

                stats.getMagicEffects().add(EffectKey(ESM::MagicEffect::Vampirism), vampirism);

                if (isPlayer)
                {
                    // player's death animation is over
                    MWBase::Environment::get().getStateManager()->askLoadRecent();
                }
                else
                {
                    // NPC death animation is over, disable actor collision
                    MWBase::Environment::get().getWorld()->enableActorCollision(actor.getPtr(), false);
                }
            }
        }
    }

    void Actors::cleanupSummonedCreature(ESM::RefNum creature) const
    {
        const MWWorld::Ptr ptr = MWBase::Environment::get().getWorldModel()->getPtr(creature);
        if (!ptr.isEmpty())
        {
            MWBase::Environment::get().getWorld()->deleteObject(ptr);

            const ESM::Static* fx = MWBase::Environment::get().getESMStore()->get<ESM::Static>().search(
                ESM::RefId::stringRefId("VFX_Summon_End"));
            if (fx)
                MWBase::Environment::get().getWorld()->spawnEffect(
                    Misc::ResourceHelpers::correctMeshPath(fx->mModel.getNormalized()), "",
                    ptr.getRefData().getPosition().asVec3());

            // Remove the summoned creature's summoned creatures as well
            auto& creatureMap = ptr.getClass().getCreatureStats(ptr).getSummonedCreatureMap();
            for (const auto& [_, refNum] : creatureMap)
                cleanupSummonedCreature(refNum);
            creatureMap.clear();
        }

        purgeSpellEffects(creature);
    }

    void Actors::purgeSpellEffects(ESM::RefNum creature) const
    {
        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            MWMechanics::ActiveSpells& spells
                = actor.getPtr().getClass().getCreatureStats(actor.getPtr()).getActiveSpells();
            spells.purge(actor.getPtr(), creature);
        }
    }

    int Actors::nearestAvatarLevel(const osg::Vec3f& pos, const MWWorld::CellStore* cell) const
    {
        // OT3-146: the world-wide party level is gone (one world, nothing sets it any more); the
        // level is read per cell. Avatars in the spawn's own cell win (lowest level, OT3-97); only when none is there
        // does the nearest avatar anywhere stand in.
        //
        // OT3-598: READ THE CELL'S OWN REFS FIRST, not only mActors. A levelled list rolls while its
        // cell is being inserted (Scene::insertCell -> insertObjectRendering), and the avatar whose
        // arrival made the peer load that cell is not in mActors yet: a follow-teleport (door, fast
        // travel, snap) into a cell the peer does not hold moves the body into the CellStore but
        // out of the scene (World::moveObject, active -> inactive), and insertCell adds the cell's
        // CreatureLevList refs before its NPCs (CellStoreTuple order; moved-here refs come last).
        // So the arriving player was never seen: the roll fell to the nearest avatar ELSEWHERE, or
        // with nobody else in the world to 0 and the vanilla getPlayer() fallback, the peer's idle
        // level-1 dummy (s199: no roll line at all). The body is already in the cell's NPC list.
        if (cell != nullptr)
        {
            int cellLevel = 0;
            const_cast<MWWorld::CellStore*>(cell)->forEachType<ESM::NPC>([&](const MWWorld::Ptr& body) {
                if (body.getCellRef().getCount() <= 0 || !MWMP::isAvatar(body.getCellRef().getRefNum()))
                    return true;
                const int lvl = body.getClass().getCreatureStats(body).getLevel();
                if (lvl > 0 && (cellLevel == 0 || lvl < cellLevel))
                    cellLevel = lvl; // OT3-97: the lowest level present
                return true;
            });
            if (cellLevel > 0)
                return cellLevel;
        }
        // OT3-663: NOBODY IN THE CELL. The peer loads the 3x3 around every player, so most lists
        // roll in a NEIGHBOUR of the cell a player is in. This used to take the nearest avatar in
        // mActors, at any distance: a body follow-teleported into a cell the peer does not hold
        // yet is out of mActors until that cell is inserted, and the ring loads in order of
        // distance from the peer's dummy, so the ring cells on the dummy's side rolled before the
        // arrival cell at someone else's level (a veteran three cells away) or, with nobody else
        // online, at the dummy's 1. And a L2 and a L20 walking in together gave each list
        // whoever stood nearer, not the lowest. Now (DECISIONS-V2, OT3-663): the avatar REGISTRY
        // (every body, loaded cell or not); the LOWEST level among the avatars in the 3x3 around
        // the list's exterior cell (the ring that loads it, as OT3-97 does for the cell itself);
        // only when none is there, the nearest avatar anywhere.
        const bool ext = cell != nullptr && cell->isExterior();
        const int gx = ext ? cell->getCell()->getGridX() : 0;
        const int gy = ext ? cell->getCell()->getGridY() : 0;
        const ESM::RefId ws = ext ? cell->getCell()->getWorldSpace() : ESM::RefId();
        int ringLevel = 0;
        int nearLevel = 0;
        float bestDist2 = std::numeric_limits<float>::max();
        MWWorld::WorldModel* model = MWBase::Environment::get().getWorldModel();
        for (const ESM::RefNum& ref : MWMP::avatarRefs())
        {
            const MWWorld::Ptr body = model->getPtr(ref);
            if (body.isEmpty() || !body.isInCell() || body.getCellRef().getCount() <= 0)
                continue;
            const int lvl = body.getClass().getCreatureStats(body).getLevel();
            if (lvl <= 0)
                continue;
            const MWWorld::CellStore* at = body.getCell();
            if (ext && at->isExterior() && at->getCell()->getWorldSpace() == ws
                && std::abs(at->getCell()->getGridX() - gx) <= 1 && std::abs(at->getCell()->getGridY() - gy) <= 1)
            {
                if (ringLevel == 0 || lvl < ringLevel)
                    ringLevel = lvl;
                continue;
            }
            const float d2 = (body.getRefData().getPosition().asVec3() - pos).length2();
            if (d2 < bestDist2)
            {
                bestDist2 = d2;
                nearLevel = lvl;
            }
        }
        return ringLevel > 0 ? ringLevel : nearLevel;
    }

    void Actors::rest(double hours, bool sleep) const
    {
        float duration = static_cast<float>(hours * 3600);
        const float timeScale = MWBase::Environment::get().getWorld()->getTimeManager()->getGameTimeScale();
        if (timeScale != 0.f)
            duration /= timeScale;

        const MWWorld::Ptr player = MWBase::Environment::get().getWorld()->getPlayerPtr();

        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            // Finding 592: on a multiplayer client every other body is a copy of somebody the hours did
            // not pass for: a friend's Invisibility must not run out on the sleeper's screen, nor an
            // NPC's wound close there. A follower who did sleep heals on the peer (finding 591).
            if (MWMP::isPuppet(actor.getPtr().getCellRef().getRefNum()))
                continue;
            if (actor.getPtr().getClass().getCreatureStats(actor.getPtr()).isDead())
            {
                adjustMagicEffects(actor.getPtr(), duration);
                continue;
            }

            if (!sleep || actor.getPtr() == player)
                restoreDynamicStats(actor.getPtr(), hours, sleep);

            // Nearest anchor + held interiors, not just the player (actorutil): a rest on
            // the sim peer must tick every actor it simulates, not just its own cell.
            if ((!actor.getPtr().getRefData().getBaseNode()) || !inSimProcessingRange(actor.getPtr()))
                continue;

            // Get rid of effects pending removal so they are not applied when resting
            updateMagicEffects(actor.getPtr());

            adjustMagicEffects(actor.getPtr(), duration);

            MWRender::Animation* animation = MWBase::Environment::get().getWorld()->getAnimation(actor.getPtr());
            if (animation)
            {
                animation->removeEffects();
                MWBase::Environment::get().getWorld()->applyLoopingParticles(actor.getPtr());
            }
        }

        fastForwardAi();
    }

    void Actors::updateSneaking(CharacterController* ctrl, float duration)
    {
        if (!ctrl)
        {
            MWBase::Environment::get().getWindowManager()->setSneakVisibility(false);
            return;
        }

        const MWWorld::Ptr player = getPlayer();

        if (!MWBase::Environment::get().getMechanicsManager()->isSneaking(player))
        {
            MWBase::Environment::get().getWindowManager()->setSneakVisibility(false);
            return;
        }

        MWBase::World* const world = MWBase::Environment::get().getWorld();
        const MWWorld::Store<ESM::GameSetting>& gmst = world->getStore().get<ESM::GameSetting>();
        static const float fSneakUseDist = gmst.find("fSneakUseDist")->mValue.getFloat();
        static const float fSneakUseDelay = gmst.find("fSneakUseDelay")->mValue.getFloat();

        if (mSneakTimer >= fSneakUseDelay)
            mSneakTimer = 0.f;

        if (mSneakTimer == 0.f)
        {
            // Set when an NPC is within line of sight and distance, but is still unaware. Used for skill progress.
            bool avoidedNotice = false;
            bool detected = false;

            std::vector<MWWorld::Ptr> observers;
            const osg::Vec3f position(player.getRefData().getPosition().asVec3());
            const float radius = std::min(fSneakUseDist, static_cast<float>(Settings::game().mActorsProcessingRange));
            getObjectsInRange(position, radius, observers);

            std::set<MWWorld::Ptr> sidingActors;
            getActorsSidingWith(player, sidingActors);
            addPartyFollowersOf(player, observers, sidingActors); // finding 1526: a friend's companion is one of us

            for (const MWWorld::Ptr& observer : observers)
            {
                if (observer == player || observer.getClass().getCreatureStats(observer).isDead())
                    continue;

                if (sidingActors.find(observer) != sidingActors.cend())
                    continue;

                // Backlog 258: another player's body is not an observer (the #143 predicate,
                // mechanicsmanagerimp.cpp canReportCrime). A friend's puppet beside you hid
                // the eye and Sneak never trained.
                const ESM::RefNum observerRef = observer.getCellRef().getRefNum();
                if (MWMP::isAvatar(observerRef) || MWMP::isPlayerPuppet(observerRef))
                    continue;
                // Finding 1300: nor is a figure from somebody else's story (canReportCrime).
                if (!MWMP::phasesMeet(observerRef, player.getCellRef().getRefNum()))
                    continue;

                if (world->getLOS(player, observer))
                {
                    if (MWBase::Environment::get().getMechanicsManager()->awarenessCheck(player, observer))
                    {
                        detected = true;
                        avoidedNotice = false;
                        MWBase::Environment::get().getWindowManager()->setSneakVisibility(false);
                        break;
                    }
                    else
                    {
                        avoidedNotice = true;
                    }
                }
            }

            if (mSneakSkillTimer >= fSneakUseDelay)
                mSneakSkillTimer = 0.f;

            if (avoidedNotice && mSneakSkillTimer == 0.f)
                player.getClass().skillUsageSucceeded(player, ESM::Skill::Sneak, ESM::Skill::Sneak_AvoidNotice);

            if (!detected)
                MWBase::Environment::get().getWindowManager()->setSneakVisibility(true);
        }

        mSneakTimer += duration;
        mSneakSkillTimer += duration;
    }

    int Actors::getHoursToRest(const MWWorld::Ptr& ptr) const
    {
        const auto [healthPerHour, magickaPerHour] = getRestorationPerHourOfSleep(ptr);

        CreatureStats& stats = ptr.getClass().getCreatureStats(ptr);
        const bool stunted = stats.getMagicEffects().getOrDefault(ESM::MagicEffect::StuntedMagicka).getMagnitude() > 0;

        const float healthHours = healthPerHour > 0
            ? (stats.getHealth().getModified() - stats.getHealth().getCurrent()) / healthPerHour
            : 1.0f;
        const float magickaHours = magickaPerHour > 0 && !stunted
            ? (stats.getMagicka().getModified() - stats.getMagicka().getCurrent()) / magickaPerHour
            : 1.0f;

        return static_cast<int>(std::ceil(std::max(1.f, std::max(healthHours, magickaHours))));
    }

    int Actors::countDeaths(const ESM::RefId& id) const
    {
        const auto iter = mDeathCount.find(id);
        if (iter != mDeathCount.end())
            return iter->second;
        return 0;
    }

    void Actors::forceStateUpdate(const MWWorld::Ptr& ptr) const
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
            iter->second->getCharacterController().forceStateUpdate();
    }

    bool Actors::playAnimationGroup(
        const MWWorld::Ptr& ptr, std::string_view groupName, int mode, uint32_t number, bool scripted) const
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
        {
            return iter->second->getCharacterController().playGroup(groupName, mode, number, scripted);
        }
        else
        {
            Log(Debug::Warning) << "Warning: Actors::playAnimationGroup: Unable to find "
                                << ptr.getCellRef().getRefId();
            return false;
        }
    }

    bool Actors::playAnimationGroupLua(const MWWorld::Ptr& ptr, std::string_view groupName, uint32_t loops, float speed,
        std::string_view startKey, std::string_view stopKey, bool forceLoop)
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
            return iter->second->getCharacterController().playGroupLua(
                groupName, speed, startKey, stopKey, loops, forceLoop);
        return false;
    }

    void Actors::enableLuaAnimations(const MWWorld::Ptr& ptr, bool enable)
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
            iter->second->getCharacterController().enableLuaAnimations(enable);
    }

    void Actors::skipAnimation(const MWWorld::Ptr& ptr) const
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
            iter->second->getCharacterController().skipAnim();
    }

    bool Actors::checkAnimationPlaying(const MWWorld::Ptr& ptr, std::string_view groupName) const
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
            return iter->second->getCharacterController().isAnimPlaying(groupName);
        return false;
    }

    bool Actors::checkScriptedAnimationPlaying(const MWWorld::Ptr& ptr) const
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
            return iter->second->getCharacterController().isScriptedAnimPlaying();
        return false;
    }

    void Actors::persistAnimationStates() const
    {
        for (const Actor& actor : mActors)
        {
            if (!actor.isInvalid())
                actor.getCharacterController().persistAnimationState();
        }
    }

    void Actors::clearAnimationQueue(const MWWorld::Ptr& ptr, bool clearScripted)
    {
        const auto iter = mIndex.find(ptr.mRef);
        if (iter != mIndex.end())
            iter->second->getCharacterController().clearAnimQueue(clearScripted);
    }

    const std::vector<const Actor*>& Actors::avatarBodies() const
    {
        return mAvatarIndex.bodies(mActors, MWMP::avatarGeneration(),
            [](const Actor& actor) { return MWMP::isAvatar(actor.getPtr().getCellRef().getRefNum()); });
    }

    void Actors::getObjectsInRange(const osg::Vec3f& position, float radius, std::vector<MWWorld::Ptr>& out) const
    {
        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            if ((actor.getPtr().getRefData().getPosition().asVec3() - position).length2() <= radius * radius)
                out.push_back(actor.getPtr());
        }
    }

    bool Actors::isAnyObjectInRange(const osg::Vec3f& position, float radius) const
    {
        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            if ((actor.getPtr().getRefData().getPosition().asVec3() - position).length2() <= radius * radius)
                return true;
        }

        return false;
    }

    std::vector<MWWorld::Ptr> Actors::getActorsSidingWith(const MWWorld::Ptr& actorPtr, bool excludeInfighting) const
    {
        std::vector<MWWorld::Ptr> list;
        list.push_back(actorPtr);
        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            const MWWorld::Ptr& iteratedActor = actor.getPtr();
            if (iteratedActor == getPlayer())
                continue;

            const bool sameActor = (iteratedActor == actorPtr);

            const CreatureStats& stats = iteratedActor.getClass().getCreatureStats(iteratedActor);
            if (stats.isDead())
                continue;

            // An actor counts as siding with this actor if Follow or Escort is the current AI package, or there are
            // only Wander packages before the Follow/Escort package Actors that are targeted by this actor's Follow or
            // Escort packages also side with them
            for (const auto& package : stats.getAiSequence())
            {
                if (excludeInfighting && !sameActor && package->getTypeId() == AiPackageTypeId::Combat
                    && package->targetIs(actorPtr))
                    break;
                if (package->sideWithTarget() && !package->getTarget().isEmpty())
                {
                    if (sameActor)
                    {
                        if (excludeInfighting)
                        {
                            MWWorld::Ptr ally = package->getTarget();
                            std::vector<MWWorld::Ptr> enemies;
                            if (ally.getClass().getCreatureStats(ally).getAiSequence().getCombatTargets(enemies)
                                && std::find(enemies.begin(), enemies.end(), actorPtr) != enemies.end())
                                break;
                            enemies.clear();
                            if (actorPtr.getClass().getCreatureStats(actorPtr).getAiSequence().getCombatTargets(enemies)
                                && std::find(enemies.begin(), enemies.end(), ally) != enemies.end())
                                break;
                        }
                        list.push_back(package->getTarget());
                    }
                    else if (package->targetIs(actorPtr))
                    {
                        list.push_back(iteratedActor);
                    }
                    break;
                }
                else if (package->getTypeId() > AiPackageTypeId::Wander
                    && package->getTypeId() <= AiPackageTypeId::Activate) // Don't count "fake" package types
                    break;
            }
        }
        return list;
    }

    std::vector<MWWorld::Ptr> Actors::getActorsFollowing(const MWWorld::Ptr& actorPtr) const
    {
        std::vector<MWWorld::Ptr> list;
        forEachFollowingPackage(
            mActors, actorPtr, getPlayer(), [&](const Actor& actor, const std::shared_ptr<AiPackage>& package) {
                if (package->followTargetThroughDoors() && package->targetIs(actorPtr))
                    list.push_back(actor.getPtr());
                else if (package->getTypeId() != AiPackageTypeId::Combat
                    && package->getTypeId() != AiPackageTypeId::Wander)
                    return false;
                return true;
            });
        return list;
    }

    void Actors::getActorsFollowing(const MWWorld::Ptr& actor, std::set<MWWorld::Ptr>& out) const
    {
        auto followers = getActorsFollowing(actor);
        for (const MWWorld::Ptr& follower : followers)
            if (out.insert(follower).second)
                getActorsFollowing(follower, out);
    }

    void Actors::getActorsSidingWith(
        const MWWorld::Ptr& actor, std::set<MWWorld::Ptr>& out, bool excludeInfighting) const
    {
        auto followers = getActorsSidingWith(actor, excludeInfighting);
        for (const MWWorld::Ptr& follower : followers)
            if (out.insert(follower).second && follower != actor)
                getActorsSidingWith(follower, out, excludeInfighting);
    }

    std::vector<int> Actors::getActorsFollowingIndices(const MWWorld::Ptr& actor) const
    {
        std::vector<int> list;
        forEachFollowingPackage(
            mActors, actor, getPlayer(), [&](const Actor&, const std::shared_ptr<AiPackage>& package) {
                if (package->followTargetThroughDoors() && package->targetIs(actor))
                {
                    list.push_back(static_cast<const AiFollow*>(package.get())->getFollowIndex());
                    return false;
                }
                else if (package->getTypeId() != AiPackageTypeId::Combat
                    && package->getTypeId() != AiPackageTypeId::Wander)
                    return false;
                return true;
            });
        return list;
    }

    std::map<int, MWWorld::Ptr> Actors::getActorsFollowingByIndex(const MWWorld::Ptr& actor) const
    {
        std::map<int, MWWorld::Ptr> map;
        forEachFollowingPackage(
            mActors, actor, getPlayer(), [&](const Actor& otherActor, const std::shared_ptr<AiPackage>& package) {
                if (package->followTargetThroughDoors() && package->targetIs(actor))
                {
                    const int index = static_cast<const AiFollow*>(package.get())->getFollowIndex();
                    map[index] = otherActor.getPtr();
                    return false;
                }
                else if (package->getTypeId() != AiPackageTypeId::Combat
                    && package->getTypeId() != AiPackageTypeId::Wander)
                    return false;
                return true;
            });
        return map;
    }

    std::vector<MWWorld::Ptr> Actors::getActorsFighting(const MWWorld::Ptr& actor) const
    {
        std::vector<MWWorld::Ptr> list;
        std::vector<MWWorld::Ptr> neighbors;
        const osg::Vec3f position(actor.getRefData().getPosition().asVec3());
        getObjectsInRange(position, static_cast<float>(Settings::game().mActorsProcessingRange), neighbors);
        for (const MWWorld::Ptr& neighbor : neighbors)
        {
            if (neighbor == actor)
                continue;

            const CreatureStats& stats = neighbor.getClass().getCreatureStats(neighbor);
            if (stats.isDead())
                continue;

            if (stats.getAiSequence().isInCombat(actor))
                list.push_back(neighbor);
        }
        return list;
    }

    // Finding 1292: on a multiplayer client, does this body serve another player (their summon, companion or
    // commanded creature)? The game knows one player whose followers are no enemies; a friend's summoned bear
    // (Fight 90) follows somebody else. One that has turned on its own master serves nobody.
    static bool servesAnotherPlayer(const MWWorld::Ptr& neighbor)
    {
        if (!MWMP::isClient())
            return false;
        const AiSequence& ai = neighbor.getClass().getCreatureStats(neighbor).getAiSequence();
        for (const auto& package : ai)
        {
            if (!package->sideWithTarget())
                continue;
            const MWWorld::Ptr master = package->getTarget();
            if (!master.isEmpty() && MWMP::isPlayerPuppet(master.getCellRef().getRefNum()) && !ai.isInCombat(master))
                return true;
        }
        return false;
    }

    std::vector<MWWorld::Ptr> Actors::getEnemiesNearby(const MWWorld::Ptr& actor) const
    {
        std::vector<MWWorld::Ptr> list;
        std::vector<MWWorld::Ptr> neighbors;
        osg::Vec3f position(actor.getRefData().getPosition().asVec3());
        getObjectsInRange(position, static_cast<float>(Settings::game().mActorsProcessingRange), neighbors);

        std::set<MWWorld::Ptr> followers;
        getActorsFollowing(actor, followers);
        for (const MWWorld::Ptr& neighbor : neighbors)
        {
            const CreatureStats& stats = neighbor.getClass().getCreatureStats(neighbor);
            if (stats.isDead() || neighbor == actor || neighbor.getClass().isPureWaterCreature(neighbor))
                continue;
            // OT3-875: an actor in another held interior is not nearby, whatever its coordinates.
            if (!MWMP::roomsMeet(actor, neighbor))
                continue;

            const bool isFollower = followers.find(neighbor) != followers.end() || servesAnotherPlayer(neighbor);

            if (stats.getAiSequence().isInCombat(actor) || (MWMechanics::isAggressive(neighbor, actor) && !isFollower))
                list.push_back(neighbor);
        }
        return list;
    }

    void Actors::write(ESM::ESMWriter& writer, Loading::Listener& listener) const
    {
        writer.startRecord(ESM::REC_DCOU);
        for (const auto& [id, count] : mDeathCount)
        {
            writer.writeHNRefId("ID__", id);
            writer.writeHNT("COUN", count);
        }
        writer.endRecord(ESM::REC_DCOU);
    }

    void Actors::readRecord(ESM::ESMReader& reader, uint32_t type)
    {
        if (type == ESM::REC_DCOU)
        {
            while (reader.isNextSub("ID__"))
            {
                ESM::RefId id = reader.getRefId();
                int count;
                reader.getHNT(count, "COUN");
                if (MWBase::Environment::get().getESMStore()->find(id))
                    mDeathCount[id] = count;
            }
        }
    }

    void Actors::clear()
    {
        mIndex.clear();
        mActors.clear();
        mAvatarIndex.listChanged();
        mDeathCount.clear();
        mCountedBodies.clear();
    }

    void Actors::updateMagicEffects(const MWWorld::Ptr& ptr) const
    {
        adjustMagicEffects(ptr, 0.f);
    }

    bool Actors::isReadyToBlock(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return false;

        return it->second->getCharacterController().isReadyToBlock();
    }

    bool Actors::isCastingSpell(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return false;

        return it->second->getCharacterController().isCastingSpell();
    }

    bool Actors::isAttackingOrSpell(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return false;

        return it->second->getCharacterController().isAttackingOrSpell();
    }

    int Actors::getGreetingTimer(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return 0;

        return it->second->getGreetingTimer();
    }

    float Actors::getAngleToPlayer(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return 0.f;

        return it->second->getAngleToPlayer();
    }

    GreetingState Actors::getGreetingState(const MWWorld::Ptr& ptr) const
    {
        const auto it = mIndex.find(ptr.mRef);
        if (it == mIndex.end())
            return GreetingState::None;

        return it->second->getGreetingState();
    }

    void Actors::fastForwardAi() const
    {
        if (!MWBase::Environment::get().getMechanicsManager()->isAIActive())
            return;

        for (const Actor& actor : mActors)
        {
            if (actor.isInvalid())
                continue;
            const MWWorld::Ptr ptr = actor.getPtr();
            if (ptr == getPlayer() || !isConscious(ptr) || ptr.getClass().getCreatureStats(ptr).isParalyzed())
                continue;
            // Finding 592: a copy stands where its holder has it. A rest threw every wanderer in the
            // room to a random spot, from which the pose stream dragged it back.
            if (MWMP::isPuppet(ptr.getCellRef().getRefNum()))
                continue;
            MWMechanics::AiSequence& seq = ptr.getClass().getCreatureStats(ptr).getAiSequence();
            seq.fastForward(ptr);
        }
    }

    const std::set<MWWorld::Ptr>& SidingCache::getActorsSidingWith(const MWWorld::Ptr& actor)
    {
        // If we have already found actor's allies, use the cache
        auto search = mCache.find(actor);
        if (search != mCache.end())
            return search->second;
        std::set<MWWorld::Ptr>& out = mCache[actor];
        for (const MWWorld::Ptr& follower : mActors.getActorsSidingWith(actor, mExcludeInfighting))
        {
            if (out.insert(follower).second && follower != actor)
            {
                const auto& allies = getActorsSidingWith(follower);
                out.insert(allies.begin(), allies.end());
            }
        }

        // Cache ptrs and their sets of allies
        for (const MWWorld::Ptr& iter : out)
        {
            if (iter == actor)
                continue;
            search = mCache.find(iter);
            if (search == mCache.end())
                mCache.emplace(iter, out);
        }
        return out;
    }
}
