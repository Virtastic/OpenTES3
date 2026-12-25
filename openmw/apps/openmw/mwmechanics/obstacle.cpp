#include "obstacle.hpp"

#include <algorithm>
#include <array>
#include <functional>
#include <limits>
#include <map>
#include <span>
#include <utility>

#include <components/detournavigator/agentbounds.hpp>
#include <components/esm3/loaddoor.hpp>
#include <components/esm3/loadscpt.hpp>
#include <components/misc/strings/algorithm.hpp>
#include <components/sceneutil/positionattitudetransform.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/world.hpp"
#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"

#include "../mwworld/esmstore.hpp"

#include "../mwphysics/raycasting.hpp"

#include "../mwmp/blockedwalk.hpp"

#include "movement.hpp"

namespace MWMechanics
{
    namespace
    {
        // NOTE: determined empirically but probably need further tweaking
        constexpr float distanceSameSpot = 0.5f;
        constexpr float durationSameSpot = 1.5f;

        struct EvadeDirection
        {
            float mMovementX;
            float mMovementY;
            MWWorld::MovementDirectionFlag mRequiredAnimation;
        };

        constexpr EvadeDirection evadeDirections[] = {
            { 1.0f, 1.0f, MWWorld::MovementDirectionFlag_Forward }, // move to right and forward
            { 1.0f, 0.0f, MWWorld::MovementDirectionFlag_Right }, // move to right
            { 1.0f, -1.0f, MWWorld::MovementDirectionFlag_Back }, // move to right and backwards
            { 0.0f, -1.0f, MWWorld::MovementDirectionFlag_Back }, // move backwards
            { -1.0f, -1.0f, MWWorld::MovementDirectionFlag_Back }, // move to left and backwards
            { -1.0f, 0.0f, MWWorld::MovementDirectionFlag_Left }, // move to left
            { -1.0f, 1.0f, MWWorld::MovementDirectionFlag_Forward }, // move to left and forward
        };

        /// Finding 523: does whoever stands on it get hurt (lava, hot oil)? By its script, looked at once.
        bool hurtsToStandOn(const MWWorld::Ptr& object)
        {
            if (object.isEmpty())
                return false;
            const ESM::RefId script = object.getClass().getScript(object);
            if (script.empty())
                return false;
            static std::map<ESM::RefId, bool> known;
            const auto [found, added] = known.try_emplace(script, false);
            if (added)
                if (const ESM::Script* record
                    = MWBase::Environment::get().getESMStore()->get<ESM::Script>().search(script))
                    found->second = Misc::StringUtils::ciFind(record->mScriptText, "HurtStandingActor") != std::string_view::npos;
            return found->second;
        }

        /// Finding 523: may a walker step that way (any length) for the next `reach` units? The rules are
        /// mwmp/blockedwalk.hpp's.
        bool isSafeAside(const MWWorld::Ptr& actor, const osg::Vec3f& step, float reach)
        {
            const MWBase::World* world = MWBase::Environment::get().getWorld();
            if (world->isFlying(actor) || world->isSwimming(MWWorld::ConstPtr(actor)))
                return true;
            const MWWorld::CellStore* cell = actor.getCell();
            const bool wet = cell->getCell()->hasWater();
            const float water = wet ? cell->getWaterLevel() : 0.f;
            const auto ground = [&](float x, float y, float zTop, float depth) -> MWMP::StepGround {
                // OT3-875: cast for the actor, so the ray stays in its own room on the sim peer
                const MWPhysics::RayCastingResult hit
                    = world->getRayCasting()->castRay(osg::Vec3f(x, y, zTop), osg::Vec3f(x, y, zTop - depth), { actor },
                        {}, MWPhysics::CollisionType_World | MWPhysics::CollisionType_HeightMap);
                if (!hit.mHit)
                    return { std::numeric_limits<float>::quiet_NaN() };
                return { hit.mHitPos.z(), wet ? std::max(0.f, water - hit.mHitPos.z()) : 0.f,
                    hurtsToStandOn(hit.mHitObject) };
            };
            const osg::Vec3f at = actor.getRefData().getPosition().asVec3();
            const float waist = world->getHalfExtents(actor).z();
            return MWMP::isBesideSafe(at.x(), at.y(), at.z(), step.x(), step.y(), reach, waist, ground);
        }

        /// How far it gets in two frames, and a little: what a step has to know to stop in time.
        float nextReach(const MWWorld::Ptr& actor)
        {
            return 4.f + 2.f * actor.getClass().getMaxSpeed(actor) * MWBase::Environment::get().getFrameDuration();
        }

        /// A direction relative to where the actor faces, in the world, `length` units long.
        osg::Vec3f towards(const MWWorld::Ptr& actor, const EvadeDirection& direction, float length)
        {
            osg::Vec3f way(direction.mMovementX, direction.mMovementY, 0.f);
            way.normalize();
            return osg::Quat(actor.getRefData().getPosition().rot[2], -osg::Z_AXIS) * way * length;
        }
    }

    bool isMovementSafe(const MWWorld::Ptr& actor, const osg::Vec3f& movement)
    {
        return isSafeAside(
            actor, osg::Quat(actor.getRefData().getPosition().rot[2], -osg::Z_AXIS) * movement, nextReach(actor));
    }

    bool proximityToDoor(const MWWorld::Ptr& actor, float minDist)
    {
        if (getNearbyDoor(actor, minDist).isEmpty())
            return false;
        else
            return true;
    }

    struct GetNearbyDoorVisitor
    {
        MWWorld::Ptr mResult;

        GetNearbyDoorVisitor(
            const MWWorld::Ptr& actor, const float minDist, const std::function<bool(const MWWorld::Ptr&)>& wanted)
            : mWanted(wanted)
            , mPos(actor.getRefData().getPosition().asVec3())
            , mDir(actor.getRefData().getBaseNode()->getAttitude() * osg::Vec3f(0, 1, 0))
            , mMinDist(minDist)
        {
            mPos.z() = 0;
            mDir.normalize();
        }

        bool operator()(const MWWorld::Ptr& ptr)
        {
            MWWorld::LiveCellRef<ESM::Door>& ref = *static_cast<MWWorld::LiveCellRef<ESM::Door>*>(ptr.getBase());
            if (!ptr.getRefData().isEnabled() || ref.isDeleted())
                return true;

            if (ptr.getClass().getDoorState(ptr) != MWWorld::DoorState::Idle)
                return true;

            const float doorRot = ref.mData.getPosition().rot[2] - ptr.getCellRef().getPosition().rot[2];
            if (doorRot != 0)
                return true;

            osg::Vec3f doorPos(ref.mData.getPosition().asVec3());
            doorPos.z() = 0;

            osg::Vec3f actorToDoor = doorPos - mPos;
            // Door is not close enough
            if (actorToDoor.length2() > mMinDist * mMinDist)
                return true;

            actorToDoor.normalize();
            const float angle = std::acos(mDir * actorToDoor);

            // Allow 60 degrees angle between actor and door
            if (angle < -osg::PI / 3 || angle > osg::PI / 3)
                return true;

            if (mWanted && !mWanted(ptr))
                return true;

            mResult = ptr;
            return false; // found, stop searching
        }

    private:
        const std::function<bool(const MWWorld::Ptr&)>& mWanted;
        osg::Vec3f mPos, mDir;
        float mMinDist;
    };

    const MWWorld::Ptr getNearbyDoor(
        const MWWorld::Ptr& actor, float minDist, const std::function<bool(const MWWorld::Ptr&)>& wanted)
    {
        GetNearbyDoorVisitor visitor(actor, minDist, wanted);
        actor.getCell()->forEachType<ESM::Door>(visitor);
        return visitor.mResult;
    }

    ObstacleCheck::ObstacleCheck()
        : mEvadeDirectionIndex(std::size(evadeDirections) - 1)
    {
    }

    void ObstacleCheck::clear()
    {
        mWalkState = WalkState::Initial;
        mSteppedAside = false;
        mStepsInVain = 0;
        mHeadway = 0;
    }

    bool ObstacleCheck::takeSteppedAside()
    {
        return std::exchange(mSteppedAside, false);
    }

    bool ObstacleCheck::isEvading() const
    {
        return mWalkState == WalkState::Evade;
    }

    /*
     * input   - actor, duration (time since last check)
     * output  - true if evasive action needs to be taken
     *
     * Walking state transitions (player greeting check not shown):
     *
     * Initial ----> Norm  <--------> CheckStuck -------> Evade ---+
     *               ^ ^ | f             ^   |       t    ^   |    |
     *               | | |               |   |            |   |    |
     *               | +-+               +---+            +---+    | u
     *               | any                < t              < u     |
     *               +---------------------------------------------+
     *
     * f = one reaction time
     * t = how long before considered stuck
     * u = how long to move sideways
     *
     */
    void ObstacleCheck::update(const MWWorld::Ptr& actor, const osg::Vec3f& destination, float duration,
        MWWorld::MovementDirectionFlags supportedMovementDirection,
        const std::function<bool(const osg::Vec3f&)>& mayStepTo)
    {
        const auto position = actor.getRefData().getPosition().asVec3();

        if (mWalkState == WalkState::Initial)
        {
            mWalkState = WalkState::Norm;
            mStateDuration = 0;
            mPrev = position;
            mInitialDistance = (destination - position).length();
            mDestination = destination;
            return;
        }

        if (mWalkState != WalkState::Evade)
        {
            if (mDestination != destination)
            {
                mInitialDistance = (destination - mPrev).length();
                mDestination = destination;
            }

            const float distSameSpot = distanceSameSpot * actor.getClass().getCurrentSpeed(actor) * duration;
            const float prevDistance = (destination - mPrev).length();
            const float currentDistance = (destination - position).length();
            const float maxSpeed = actor.getClass().getMaxSpeed(actor);
            const float movedDistance = prevDistance - currentDistance;
            const float movedFromInitialDistance = mInitialDistance - currentDistance;

            mPrev = position;

            if (movedDistance >= distSameSpot && movedFromInitialDistance >= distSameSpot)
            {
                mWalkState = WalkState::Norm;
                mStateDuration = 0;
                mHeadway += duration;
                if (MWMP::hasGotRound(mHeadway, mStepsInVain, maxSpeed))
                    mStepsInVain = 0;
                return;
            }

            if (mWalkState == WalkState::Norm)
            {
                mWalkState = WalkState::CheckStuck;
                mStateDuration = duration;
                mInitialDistance = (destination - position).length();
                return;
            }

            mStateDuration += duration;
            if (mStateDuration < durationSameSpot)
            {
                return;
            }

            mWalkState = WalkState::Evade;
            mStateDuration = 0;
            // Finding 523: the direction found here was never kept, so every walker only ever stepped left and
            // forward. A step over an edge, into deep water, onto lava or away from home is no way round.
            // The whole step need not be free: it stops at a brink (takeEvasiveAction), which may be far enough.
            // Finding 1231: nor is one second enough before something wide: see MWMP::stepAsideSeconds.
            mHeadway = 0;
            mEvadeDuration = MWMP::stepAsideSeconds(mStepsInVain++, maxSpeed);
            const float length = maxSpeed * mEvadeDuration;
            const std::size_t next
                = MWMP::nextEvadeDirection(mEvadeDirectionIndex, std::size(evadeDirections), [&](std::size_t i) {
                      if ((evadeDirections[i].mRequiredAnimation & supportedMovementDirection) == 0)
                          return false;
                      const osg::Vec3f step = towards(actor, evadeDirections[i], length);
                      return (!mayStepTo || mayStepTo(position + step)) && isSafeAside(actor, step, nextReach(actor));
                  });
            mCanEvade = next != std::size(evadeDirections);
            if (mCanEvade)
                mEvadeDirectionIndex = next;
            return;
        }

        mStateDuration += duration;
        if (mStateDuration >= mEvadeDuration)
        {
            // tried to evade, assume all is ok and start again
            mSteppedAside = true;
            mWalkState = WalkState::Norm;
            mStateDuration = 0;
            mPrev = position;
        }
    }

    void ObstacleCheck::takeEvasiveAction(const MWWorld::Ptr& actor, MWMechanics::Movement& actorMovement) const
    {
        if (!mCanEvade)
            return;
        const EvadeDirection& direction = evadeDirections[mEvadeDirectionIndex];
        // It turns with its path and slides along what it meets, so the way that was safe when it was picked is
        // looked at again in every frame. At a brink it stands until the step is over.
        const bool safe = isSafeAside(actor, towards(actor, direction, 1.f), nextReach(actor));
        actorMovement.mPosition[0] = safe ? direction.mMovementX : 0.f;
        actorMovement.mPosition[1] = safe ? direction.mMovementY : 0.f;
    }
}
