#include "aipackage.hpp"

#include <cstring>
#include <limits>

#include <components/debug/debuglog.hpp>
#include <components/detournavigator/agentbounds.hpp>
#include <components/detournavigator/navigator.hpp>
#include <components/esm/util.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/esm3/loadland.hpp>
#include <components/misc/coordinateconverter.hpp>
#include <components/settings/values.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/luamanager.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/containerstore.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/worldmodel.hpp"

#include "../mwmp/ledgeguard.hpp"
#include "../mwmp/puppets.hpp"

#include "../mwphysics/raycasting.hpp"

#include "actorutil.hpp"
#include "creaturestats.hpp"
#include "movement.hpp"
#include "pathgrid.hpp"
#include "steering.hpp"

#include <osg/Quat>

#include <cmath>
#include <cstdio>
#include <vector>

namespace
{
    float divOrMax(float dividend, float divisor)
    {
        return divisor == 0 ? std::numeric_limits<float>::max() * std::numeric_limits<float>::epsilon()
                            : dividend / divisor;
    }

    float getPointTolerance(float speed, float duration, const osg::Vec3f& halfExtents)
    {
        const float actorTolerance = 2 * speed * duration + 1.2f * std::max(halfExtents.x(), halfExtents.y());
        return std::max(MWMechanics::MIN_TOLERANCE, actorTolerance);
    }

    bool canOpenDoors(const MWWorld::Ptr& ptr)
    {
        return ptr.getClass().isBipedal(ptr) || ptr.getClass().hasInventoryStore(ptr);
    }
}

MWMechanics::AiPackage::AiPackage(AiPackageTypeId typeId, const Options& options)
    : mTypeId(typeId)
    , mOptions(options)
    , mReaction(MWBase::Environment::get().getWorld()->getPrng())
{
}

MWWorld::Ptr MWMechanics::AiPackage::getTarget() const
{
    if (mTargetActor.isSet())
        return MWBase::Environment::get().getWorldModel()->getPtr(mTargetActor);
    if (mTargetActorRefId.empty() || mTargetNotFound)
        return {};
    MWWorld::Ptr ptr = MWBase::Environment::get().getWorld()->searchPtr(mTargetActorRefId, false);
    if (ptr.isEmpty())
        mTargetNotFound = true;
    else
    {
        MWBase::Environment::get().getWorldModel()->registerPtr(ptr);
        mTargetActor = ptr.getCellRef().getRefNum();
    }
    return ptr;
}

bool MWMechanics::AiPackage::targetIs(const MWWorld::Ptr& ptr) const
{
    if (ptr.isEmpty())
        return getTarget() == ptr;
    if (mTargetActor.isSet())
        return ptr.getCellRef().getRefNum() == mTargetActor;
    if (ptr.getCellRef().getRefId() != mTargetActorRefId)
        return false;
    return getTarget() == ptr;
}

void MWMechanics::AiPackage::reset()
{
    // reset all members
    mReaction.reset();
    mIsShortcutting = false;
    mShortcutProhibited = false;
    mShortcutFailPos = osg::Vec3f();
    mTargetNotFound = false;
    mLegCut = false;
    mLegDrop = 0.f;
    mCutStand.clear();
    mCutWait.clear();
    mLegYield = false;

    mPathFinder.clearPath();
    mObstacleCheck.clear();
}

namespace
{
    // OT3-1611 (finding 144): a walker's straight leg from `from` toward `to`, cut at the first
    // cliff (mwmp/ledgeguard.hpp); `from` itself when not one step is safe.
    osg::Vec3f clampWalk(const MWWorld::Ptr& actor, const osg::Vec3f& from, const osg::Vec3f& to, float& drop)
    {
        // Finding 1091: on the server's simulator only. In single player the original walks on.
        if (!MWMP::isSimPeer())
            return to;
        MWBase::World* world = MWBase::Environment::get().getWorld();
        const auto ground = [&](float x, float y, float zTop, float depth) -> float {
            const float d = world->getDistToNearestRayHit(actor, osg::Vec3f(x, y, zTop), -osg::Z_AXIS, depth, true);
            // the water's surface is a floor: a walker still wades in after its target, as in vanilla
            return d >= depth ? std::numeric_limits<float>::quiet_NaN() : zTop - d;
        };
        bool cut = false, none = false;
        const MWMP::LedgeGuard::Point p = MWMP::LedgeGuard::clampLeg(
            { from.x(), from.y(), from.z() }, { to.x(), to.y(), to.z() }, ground, cut, none, {}, &drop);
        if (!cut)
            return to;
        if (none)
            return from;
        return osg::Vec3f(p.x, p.y, p.z);
    }
}

bool MWMechanics::AiPackage::pathTo(const MWWorld::Ptr& actor, const osg::Vec3f& dest, float duration,
    MWWorld::MovementDirectionFlags supportedMovementDirections, float destTolerance, float endTolerance,
    PathType pathType)
{
    const Misc::TimerStatus timerStatus = mReaction.update(duration);

    const osg::Vec3f position = actor.getRefData().getPosition().asVec3(); // position of the actor
    MWBase::World* world = MWBase::Environment::get().getWorld();
    const DetourNavigator::AgentBounds agentBounds = world->getPathfindingAgentBounds(actor);

    /// Stops the actor when it gets too close to a unloaded cell or when the actor is playing a scripted animation
    //... At current time, the first test is unnecessary. AI shuts down when actor is more than
    //... "actors processing range" setting value units from player, and exterior cells are 8192 units long and wide.
    //... But AI processing distance may increase in the future.
    if (isNearInactiveCell(actor, position)
        || MWBase::Environment::get().getMechanicsManager()->checkScriptedAnimationPlaying(actor))
    {
        actor.getClass().getMovementSettings(actor).mPosition[0] = 0;
        actor.getClass().getMovementSettings(actor).mPosition[1] = 0;
        world->updateActorPath(actor, mPathFinder.getPath(), agentBounds, position, dest);
        return false;
    }

    mLastDestinationTolerance = destTolerance;

    const float distToTarget = distance(position, dest);
    const bool isDestReached = (distToTarget <= destTolerance);
    const bool actorCanMoveByZ = canActorMoveByZAxis(actor);

    if (!isDestReached && timerStatus == Misc::TimerStatus::Elapsed)
    {
        if (canOpenDoors(actor))
            openDoors(actor);

        const bool wasShortcutting = mIsShortcutting;
        bool destInLOS = false;

        // Prohibit shortcuts for AiWander, if the actor can not move in 3 dimensions.
        mIsShortcutting = actorCanMoveByZ
            && shortcutPath(position, dest, actor, &destInLOS, actorCanMoveByZ); // try to shortcut first

        if (!mIsShortcutting)
        {
            bool rebuilt = false;
            bool losStraight = false; // the plan was replaced by a straight leg to a destination in sight
            if (wasShortcutting || doesPathNeedRecalc(dest, actor)) // if need to rebuild path
            {
                const ESM::Pathgrid* pathgrid
                    = world->getStore().get<ESM::Pathgrid>().search(*actor.getCell()->getCell());
                const DetourNavigator::Flags navigatorFlags = getNavigatorFlags(actor);
                const DetourNavigator::AreaCosts areaCosts = getAreaCosts(actor, navigatorFlags);
                const PathgridGraph& pathgridGraph = getPathGridGraph(pathgrid);
#ifdef __EMSCRIPTEN__
                // OT3-761: NOT ON A NAVMESH STILL BEING BUILT. Desktop OpenMW holds the loading screen
                // until the navmesh around the player is generated; the web build never waits
                // (AsyncNavMeshUpdater::wait is a no-op there) and builds tiles on one background
                // thread, nearest the player first. So an actor sent walking in the first seconds of a
                // cell (the prison ship's escort: CharGenWalkNPC's AiTravel 8 s into a new game, its
                // AiEscort right after) planned over a navmesh with tiles still missing or about to be
                // rebuilt, could set off along that plan, and turned round only when a later plan saw
                // the finished tiles (live report: the escort walked the wrong way, then led right). While tiles between the actor and its destination are pending, the
                // cell's own pathgrid (the route its author laid; what Morrowind itself walked) is
                // the plan, marked provisional, and doesPathNeedRecalc plans again by the navmesh as
                // soon as those tiles are built. Interiors only: one is loaded whole and its tiles
                // settle, where an exterior's keep streaming in around a moving player (and its
                // pathgrid ends at the cell's edge). A cell without a pathgrid plans as before.
                const bool provisional = pathgrid != nullptr && !pathgrid->mPoints.empty()
                    && !actor.getCell()->getCell()->isExterior()
                    && world->getNavigator()->hasPendingTiles(agentBounds, position, dest)
                    && mPathFinder.buildProvisionalPath(actor, position, dest, pathgridGraph);
                if (!provisional)
#endif
                    mPathFinder.buildLimitedPath(actor, position, dest, pathgridGraph, agentBounds, navigatorFlags,
                        areaCosts, endTolerance, pathType);
                mRotateOnTheRunChecks = 3;
                rebuilt = true;
                mLegCut = false;

                // give priority to go directly on target if there is minimal opportunity
                if (destInLOS && mPathFinder.getPath().size() > 1)
                {
                    // get point just before dest
                    auto pPointBeforeDest = mPathFinder.getPath().rbegin() + 1;

                    // if start point is closer to the target then last point of path (excluding target itself) then go
                    // straight on the target
                    if (distance(position, dest) <= distance(dest, *pPointBeforeDest))
                    {
                        mPathFinder.clearPath();
                        mPathFinder.addPointToPath(dest);
                        losStraight = true;
                    }
                }
            }

            if (!mPathFinder.getPath().empty()) // Path has points in it
            {
                const osg::Vec3f& lastPos = mPathFinder.getPath().back(); // Get the end of the proposed path

                // OT3-1611 (finding 144): the straight legs a plan may end with (the fallback when no
                // navmesh plan could be made, and the leg added below from a partial plan's end to the
                // destination) are cut at the first cliff for a walker: Dagoth Ur walked off
                // Akulakhan's walkway into the lava after a player standing at the Heart.
                // Review (finding 145): the guard casts up to 64 rays, so it runs once per plan (when
                // the path was just rebuilt, or the first time a partial plan is extended), never on
                // every reaction tick of a walker already on its way; and mLegCut makes the edge the
                // end of the walk, not an arrival (see the completion check below).
                // The leg straight to a destination in sight (just above) is one too: "in sight" is a
                // ray at eye height, and a player across a chasm is in sight.
                const bool straight = mPathFinder.getPath().size() == 1
                    && (losStraight || std::strcmp(mPathFinder.getLastPathSource(), "straight") == 0);
                if (straight && !actorCanMoveByZ && !mLegYield)
                {
                    if (rebuilt)
                    {
                        const osg::Vec3f end = clampWalk(actor, position, lastPos, mLegDrop);
                        if ((end - lastPos).length() > 1.f)
                        {
                            mLegCut = true;
                            mPathFinder.clearPath();
                            if ((end - position).length() > 1.f)
                                mPathFinder.addPointToPath(end);
                        }
                    }
                }
                else if (distance(dest, lastPos) > 100) // End of the path is far from the destination
                {
                    // Adds the final destination to the path, to try to get to where you want to go
                    if (actorCanMoveByZ)
                        mPathFinder.addPointToPath(dest);
                    else if (!mLegCut && !mLegYield)
                    {
                        const osg::Vec3f end = clampWalk(actor, lastPos, dest, mLegDrop);
                        if ((end - dest).length() > 1.f)
                            mLegCut = true;
                        if ((end - lastPos).length() > 1.f)
                            mPathFinder.addPointToPath(end);
                    }
                }
            }
        }
    }

    const float pointTolerance
        = getPointTolerance(actor.getClass().getMaxSpeed(actor), duration, world->getHalfExtents(actor));

    const bool smoothMovement = Settings::game().mSmoothMovement;

    PathFinder::UpdateFlags updateFlags{};

    if (actorCanMoveByZ)
        updateFlags |= PathFinder::UpdateFlag_CanMoveByZ;
    if (timerStatus == Misc::TimerStatus::Elapsed && smoothMovement)
        updateFlags |= PathFinder::UpdateFlag_ShortenIfAlmostStraight;
    if (timerStatus == Misc::TimerStatus::Elapsed)
        updateFlags |= PathFinder::UpdateFlag_RemoveLoops;

    mPathFinder.update(position, pointTolerance, DEFAULT_TOLERANCE, updateFlags, agentBounds, getNavigatorFlags(actor));

    // OT3-1611 review (finding 145): a walk cut at a cliff ends at the edge, but the walker has NOT
    // arrived: reporting it would finish an AiTravel or AiEscort (GetAIPackageDone) or a pursuit at
    // the brink. It stands there facing its destination and plans again on the next reaction tick.
    // OT3-1611 give-up: a straight leg cut at the walker's own feet leaves the path empty and never
    // "constructed", so checkPathCompleted() missed that stand (no line, no give-up): an empty path
    // is the stand too.
    if (!isDestReached && mLegCut && mPathFinder.getPath().empty())
    {
        actor.getClass().getMovementSettings(actor).mPosition[0] = 0;
        actor.getClass().getMovementSettings(actor).mPosition[1] = 0;
        zTurn(actor, getZAngleToPoint(position, dest));
        world->removeActorPath(actor);
        // OT3-1611 give-up (s1570): after giveUpSecs at the edge, a drop vanilla may take (ground found,
        // at most maxYieldDrop below) gets the vanilla leg back; the void and a deep fall (Akulakhan's
        // lava, 3000 u) never do.
        if (mCutWait.update({ position.x(), position.y(), position.z() }, duration, mLegDrop))
        {
            if (MWMP::isSimPeer())
                Log(Debug::Info) << "[mp] cliff yield on peer: " << actor.getCellRef().getRefId().toDebugString()
                                 << " stood " << static_cast<int>(mCutWait.stood) << " s, drop "
                                 << static_cast<int>(mLegDrop) << " u, package " << static_cast<int>(getTypeId());
            mLegYield = true;
            mLegCut = false;
            mCutWait.clear();
            mCutStand.clear();
            mPathFinder.clearPath();
            return false;
        }
        // OT3-1611 observability: the guard has no give-up, so a walker whose last leg is cut the
        // same way on every replan stands here as long as its target is out of reach. Say so on the
        // peer after 20 s, at most once a minute per walker (server: opentes3_cliff_stands_total).
        if (MWMP::isSimPeer() && mCutStand.update({ position.x(), position.y(), position.z() }, duration))
            Log(Debug::Info) << "[mp] cliff stand on peer: " << actor.getCellRef().getRefId().toDebugString()
                             << " stood " << static_cast<int>(mCutStand.stood) << " s at ("
                             << static_cast<int>(position.x()) << "," << static_cast<int>(position.y()) << ","
                             << static_cast<int>(position.z()) << "), target " << static_cast<int>(distToTarget)
                             << " u, drop " << static_cast<int>(mLegDrop) << " u, package "
                             << static_cast<int>(getTypeId());
        return false;
    }
    mCutStand.clear();
    mCutWait.clear();
    if (isDestReached)
        mLegYield = false;
    if (isDestReached || mPathFinder.checkPathCompleted()) // if path is finished
    {
        // turn to destination point
        zTurn(actor, getZAngleToPoint(position, dest));
        smoothTurn(actor, getXAngleToPoint(position, dest), 0);
        world->removeActorPath(actor);
        return true;
    }
    else if (mPathFinder.getPath().empty())
        return false;

    world->updateActorPath(actor, mPathFinder.getPath(), agentBounds, position, dest);

    if (mRotateOnTheRunChecks == 0
        || isReachableRotatingOnTheRun(
            actor, *mPathFinder.getPath().begin())) // to prevent circling around a path point
    {
        actor.getClass().getMovementSettings(actor).mPosition[1] = 1; // move to the target
        if (mRotateOnTheRunChecks > 0)
            mRotateOnTheRunChecks--;
    }

    // turn to next path point by X,Z axes
    float zAngleToNext = mPathFinder.getZAngleToNext(position.x(), position.y());
    zTurn(actor, zAngleToNext);
    smoothTurn(actor, mPathFinder.getXAngleToNext(position.x(), position.y(), position.z()), 0);

    const auto destination = getNextPathPoint(dest);
    mObstacleCheck.update(actor, destination, duration, supportedMovementDirections,
        [&](const osg::Vec3f& to) { return mayStepAsideTo(position, to); });

    // Finding 1232: people who stand in a doorway do not keep it there for good (mwmp/bodypass.hpp). Whoever fights
    // somebody is stopped by them, as in the original. Finding 1755: a guard on the way to an arrest is not: the
    // original has nobody whose friends could stand round them.
    if (MWMP::isSimPeer() && mObstacleCheck.isHeldUp() && getTypeId() != AiPackageTypeId::Combat)
        MWMP::noteHeldUp(actor.getCellRef().getRefNum());

    // Finding 523: it has stepped aside, or has stood before something for as long: from here on a new plan (on the
    // next reaction tick), not a straight line to the next point of the old one, which may lead over an edge. A
    // wanderer makes its own plans, and gives this one up while it steps aside (AiWander::evadeObstacles).
    if (mObstacleCheck.takeSteppedAside() && getTypeId() != AiPackageTypeId::Wander)
    {
        mPathFinder.clearPath();
        mLegCut = false;
        actor.getClass().getMovementSettings(actor).mPosition[0] = 0;
        actor.getClass().getMovementSettings(actor).mPosition[1] = 0;
        return false;
    }

    if (smoothMovement)
    {
        const float smoothTurnReservedDist = 150;
        auto& movement = actor.getClass().getMovementSettings(actor);
        float distToNextSqr = osg::Vec2f(destination.x() - position.x(), destination.y() - position.y()).length2();
        float diffAngle = zAngleToNext - actor.getRefData().getPosition().rot[2];
        if (std::cos(diffAngle) < -0.1)
            movement.mPosition[0] = movement.mPosition[1] = 0;
        else if (distToNextSqr > smoothTurnReservedDist * smoothTurnReservedDist)
        { // Go forward (and slowly turn towards the next path point)
            movement.mPosition[0] = 0;
            movement.mPosition[1] = 1;
        }
        else
        { // Next path point is near, so use diagonal movement to follow the path precisely.
            movement.mPosition[0] = std::sin(diffAngle);
            movement.mPosition[1] = std::max(std::cos(diffAngle), 0.f);
        }
    }

    // handle obstacles on the way
    evadeObstacles(actor);

    return false;
}

namespace
{
    bool isDoorOnTheWay(const MWWorld::Ptr& actor, const MWWorld::Ptr& door, const osg::Vec3f& nextPathPoint)
    {
        const auto world = MWBase::Environment::get().getWorld();
        const auto halfExtents = world->getHalfExtents(actor);
        const auto position = actor.getRefData().getPosition().asVec3() + osg::Vec3f(0, 0, halfExtents.z());
        const auto destination = nextPathPoint + osg::Vec3f(0, 0, halfExtents.z());

        return world->hasCollisionWithDoor(door, position, destination);
    }

    // Finding 523: the closed swinging door between the actor and its next path point. The first door of the
    // cell's list within reach was taken for it: next to a second door (100 of the game's 1,128) the one in the
    // way was never opened, and beside a house door nobody who was blocked ever stepped aside.
    MWWorld::Ptr getDoorOnTheWay(const MWWorld::Ptr& actor, const osg::Vec3f& nextPathPoint)
    {
        const float distance = MWBase::Environment::get().getWorld()->getMaxActivationDistance();
        return MWMechanics::getNearbyDoor(actor, distance, [&](const MWWorld::Ptr& door) {
            return !door.getCellRef().getTeleport() && isDoorOnTheWay(actor, door, nextPathPoint);
        });
    }

    // Finding 524: has somebody this actor follows, escorts or fights opened that locked or trapped door? The
    // lock they opened is theirs alone (OT3-381) and stays on the sim peer's door, which stopped a companion or
    // an escort for good once it was shut again. In the original it was open to them from then on.
    bool isOpenToCompany(const MWWorld::Ptr& actor, const MWWorld::Ptr& door)
    {
        if (!MWMP::isSimPeer())
            return false;
        const MWWorld::CellRef& ref = door.getCellRef();
        const int lock = ref.isLocked() ? ref.getLockLevel() : 0;
        for (const auto& package : actor.getClass().getCreatureStats(actor).getAiSequence())
        {
            const MWWorld::Ptr target = package->getTarget();
            if (!target.isEmpty() && MWMP::doorOpenedBy(ref.getRefNum(), target.getCellRef().getRefNum(), lock))
                return true;
        }
        return false;
    }
}

void MWMechanics::AiPackage::evadeObstacles(const MWWorld::Ptr& actor)
{
    // check if stuck due to obstacles
    if (!mObstacleCheck.isEvading())
        return;

    // first check if obstacle is a door
    if (canOpenDoors(actor) && mPathFinder.getPathSize() != 0
        && !getDoorOnTheWay(actor, mPathFinder.getPath().front()).isEmpty())
    {
        openDoors(actor);
    }
    else
    {
        mObstacleCheck.takeEvasiveAction(actor, actor.getClass().getMovementSettings(actor));
    }
}

void MWMechanics::AiPackage::openDoors(const MWWorld::Ptr& actor)
{
    // note: AiWander currently does not open doors
    if (getTypeId() == AiPackageTypeId::Wander)
        return;

    if (mPathFinder.getPathSize() == 0)
        return;

    const MWWorld::Ptr door = getDoorOnTheWay(actor, mPathFinder.getPath().front());
    if (door.isEmpty())
        return;

    if (door.getCellRef().getTrap().empty() && !door.getCellRef().isLocked())
    {
        MWBase::Environment::get().getLuaManager()->objectActivated(door, actor);
        return;
    }

    const ESM::RefId& keyId = door.getCellRef().getKey();
    if (!keyId.empty() && !actor.getClass().getContainerStore(actor).search(keyId).isEmpty())
    {
        MWBase::Environment::get().getLuaManager()->objectActivated(door, actor);
        return;
    }

    // Not by an activation: that would find it locked. The lock stays for everybody else.
    if (isOpenToCompany(actor, door))
        MWBase::Environment::get().getWorld()->activateDoor(door, MWWorld::DoorState::Opening);
}

const MWMechanics::PathgridGraph& MWMechanics::AiPackage::getPathGridGraph(const ESM::Pathgrid* pathgrid) const
{
    if (!pathgrid || pathgrid->mPoints.empty())
        return PathgridGraph::sEmpty;
    // static cache is OK for now, pathgrids can never change during runtime
    static std::map<const ESM::Pathgrid*, std::unique_ptr<MWMechanics::PathgridGraph>> cache;
    auto found = cache.find(pathgrid);
    if (found == cache.end())
        found = cache.emplace(pathgrid, std::make_unique<MWMechanics::PathgridGraph>(*pathgrid)).first;
    return *found->second.get();
}

bool MWMechanics::AiPackage::shortcutPath(const osg::Vec3f& startPoint, const osg::Vec3f& endPoint,
    const MWWorld::Ptr& actor, bool* destInLOS, bool isPathClear)
{
    if (!mShortcutProhibited || (mShortcutFailPos - startPoint).length() >= PATHFIND_SHORTCUT_RETRY_DIST)
    {
        // check if target is clearly visible
        isPathClear
            = !MWBase::Environment::get()
                   .getWorld()
                   ->getRayCasting()
                   ->castRay(startPoint, endPoint, { actor }, {},
                       MWPhysics::CollisionType_World | MWPhysics::CollisionType_Door) // OT3-875: its room
                   .mHit;

        if (destInLOS != nullptr)
            *destInLOS = isPathClear;

        if (!isPathClear)
            return false;

        // check if an actor can move along the shortcut path
        isPathClear = checkWayIsClearForActor(startPoint, endPoint, actor);
    }

    if (isPathClear) // can shortcut the path
    {
        mPathFinder.clearPath();
        mPathFinder.addPointToPath(endPoint);
        return true;
    }

    return false;
}

bool MWMechanics::AiPackage::checkWayIsClearForActor(
    const osg::Vec3f& startPoint, const osg::Vec3f& endPoint, const MWWorld::Ptr& actor)
{
    if (canActorMoveByZAxis(actor))
        return true;

    const float actorSpeed = actor.getClass().getMaxSpeed(actor);
    const float maxAvoidDist
        = AI_REACTION_TIME * actorSpeed + actorSpeed / getAngularVelocity(actorSpeed) * 2; // *2 - for reliability
    const float distToTarget = osg::Vec2f(endPoint.x(), endPoint.y()).length();

    const float offsetXY = distToTarget > maxAvoidDist * 1.5 ? maxAvoidDist : maxAvoidDist / 2;

    // update shortcut prohibit state
    if (checkWayIsClear(actor, startPoint, endPoint, offsetXY))
    {
        if (mShortcutProhibited)
        {
            mShortcutProhibited = false;
            mShortcutFailPos = osg::Vec3f();
        }
        return true;
    }
    else
    {
        if (mShortcutFailPos == osg::Vec3f())
        {
            mShortcutProhibited = true;
            mShortcutFailPos = startPoint;
        }
    }

    return false;
}

bool MWMechanics::AiPackage::doesPathNeedRecalc(const osg::Vec3f& newDest, const MWWorld::Ptr& actor) const
{
    if (mPathFinder.getPath().empty() || getPathDistance(actor, mPathFinder.getPath().back(), newDest) > 10
        || mPathFinder.getPathCell() != actor.getCell())
        return true;
    // OT3-761: a pathgrid plan made while the navmesh was being built is replaced by a navmesh plan
    // once the tiles between the actor and its destination are there (never true on a build that
    // waits for the navmesh: only pathTo's web branch makes provisional paths).
    if (mPathFinder.isProvisional())
    {
        MWBase::World* world = MWBase::Environment::get().getWorld();
        return !world->getNavigator()->hasPendingTiles(
            world->getPathfindingAgentBounds(actor), actor.getRefData().getPosition().asVec3(), newDest);
    }
    return false;
}

std::string MWMechanics::AiPackage::describePathState(const MWWorld::Ptr& actor, const osg::Vec3f& dest)
{
    const osg::Vec3f pos = actor.getRefData().getPosition().asVec3();
    const float rotZ = actor.getRefData().getPosition().rot[2];
    const auto& path = mPathFinder.getPath();
    char buf[640];
    std::string out;
    std::snprintf(buf, sizeof buf, "path n=%zu built=%s nav=%s", path.size(), mPathFinder.getLastPathSource(),
        DetourNavigator::getMessage(mPathFinder.getLastNavigatorStatus()));
    out += buf;
    if (!path.empty())
    {
        const osg::Vec3f& next = path.front();
        const float turn = osg::RadiansToDegrees(
            std::remainder(getZAngleToPoint(pos, next) - rotZ, static_cast<float>(2 * osg::PI)));
        std::snprintf(buf, sizeof buf, " next=(%.0f,%.0f,%.0f) %.0f u, turn %.0f deg; last=(%.0f,%.0f,%.0f) %.0f u off dest",
            next.x(), next.y(), next.z(), (next - pos).length(), turn, path.back().x(), path.back().y(),
            path.back().z(), (path.back() - dest).length());
        out += buf;
    }
    const auto& movement = actor.getClass().getMovementSettings(actor);
    std::snprintf(buf, sizeof buf,
        "; completed=%d provisional=%d shortcut=%d nearInactive=%d scriptedAnim=%d evading=%d move=(%.2f,%.2f)"
        " speed=%.0f",
        mPathFinder.checkPathCompleted() ? 1 : 0, mPathFinder.isProvisional() ? 1 : 0, mIsShortcutting ? 1 : 0,
        isNearInactiveCell(actor, pos) ? 1 : 0,
        MWBase::Environment::get().getMechanicsManager()->checkScriptedAnimationPlaying(actor) ? 1 : 0,
        mObstacleCheck.isEvading() ? 1 : 0, movement.mPosition[0], movement.mPosition[1],
        actor.getClass().getCurrentSpeed(actor));
    out += buf;
    // The nearest actor ahead (within 90 degrees of its facing) and within 200 u.
    std::vector<MWWorld::Ptr> near;
    MWBase::Environment::get().getMechanicsManager()->getActorsInRange(pos, 200.f, near);
    const osg::Vec3f facing(std::sin(rotZ), std::cos(rotZ), 0.f);
    MWWorld::Ptr ahead;
    float aheadDist = 0.f;
    for (const MWWorld::Ptr& other : near)
    {
        if (other == actor)
            continue;
        osg::Vec3f d = other.getRefData().getPosition().asVec3() - pos;
        d.z() = 0;
        const float len = d.length();
        if (d * facing <= 0.f || (!ahead.isEmpty() && len >= aheadDist))
            continue;
        ahead = other;
        aheadDist = len;
    }
    if (ahead.isEmpty())
        out += "; nobody ahead";
    else
    {
        std::snprintf(buf, sizeof buf, "; ahead: %s at %.0f u%s", ahead.getCellRef().getRefId().toDebugString().c_str(),
            aheadDist, MWMP::isAvatar(ahead.getCellRef().getRefNum()) ? " (avatar)" : "");
        out += buf;
    }
    return out;
}

bool MWMechanics::AiPackage::isNearInactiveCell(const MWWorld::Ptr& actor, const osg::Vec3f& position)
{
    // MP: the ACTOR's cell, not the player's — an anchored interior or a far anchored exterior
    // has no player nearby, and the old dummy-frame test froze every actor two cells out and
    // every interior actor while the dummy stood outdoors (backlog 285). An interior is loaded
    // whole; an exterior actor stops 200 units short of any cell outside the active grids,
    // which with no anchors is the player's own 3 x 3 grid — vanilla behaviour.
    const MWWorld::CellStore* cell = actor.getCell();
    if (cell == nullptr || !cell->getCell()->isExterior())
        return false;

    const MWBase::World* world = MWBase::Environment::get().getWorld();
    const ESM::RefId worldspace = cell->getCell()->getWorldSpace();
    const float distanceFromEdge = 200.0f;
    for (float dx : { -distanceFromEdge, distanceFromEdge })
        for (float dy : { -distanceFromEdge, distanceFromEdge })
        {
            const ESM::ExteriorCellLocation loc
                = ESM::positionToExteriorCellLocation(position.x() + dx, position.y() + dy, worldspace);
            if (!world->isWithinActiveGrids(loc.mX, loc.mY))
                return true;
        }
    return false;
}

bool MWMechanics::AiPackage::isReachableRotatingOnTheRun(const MWWorld::Ptr& actor, const osg::Vec3f& dest)
{
    // get actor's shortest radius for moving in circle
    float speed = actor.getClass().getMaxSpeed(actor);
    speed += speed * 0.1f; // 10% real speed inaccuracy
    float radius = speed / getAngularVelocity(speed);

    // get radius direction to the center
    const float* rot = actor.getRefData().getPosition().rot;
    osg::Quat quatRot(rot[0], -osg::X_AXIS, rot[1], -osg::Y_AXIS, rot[2], -osg::Z_AXIS);
    osg::Vec3f dir = quatRot * osg::Y_AXIS; // actor's orientation direction is a tangent to circle
    osg::Vec3f radiusDir = dir ^ osg::Z_AXIS; // radius is perpendicular to a tangent
    radiusDir.normalize();
    radiusDir *= radius;

    // pick up the nearest center candidate
    osg::Vec3f pos = actor.getRefData().getPosition().asVec3();
    osg::Vec3f center1 = pos - radiusDir;
    osg::Vec3f center2 = pos + radiusDir;
    osg::Vec3f center = (center1 - dest).length2() < (center2 - dest).length2() ? center1 : center2;

    float distToDest = (center - dest).length();

    // if pathpoint is reachable for the actor rotating on the run:
    // no points of actor's circle should be farther from the center than destination point
    return (radius <= distToDest);
}

DetourNavigator::Flags MWMechanics::AiPackage::getNavigatorFlags(const MWWorld::Ptr& actor) const
{
    const MWWorld::Class& actorClass = actor.getClass();
    DetourNavigator::Flags result = DetourNavigator::Flag_none;

    if ((actorClass.isPureWaterCreature(actor)
            || (getTypeId() != AiPackageTypeId::Wander
                && ((Settings::game().mAllowActorsToFollowOverWaterSurface && getTypeId() == AiPackageTypeId::Follow)
                    || actorClass.canSwim(actor) || hasWaterWalking(actor))))
        && actorClass.getSwimSpeed(actor) > 0)
        result |= DetourNavigator::Flag_swim;

    if (actorClass.canWalk(actor) && actor.getClass().getWalkSpeed(actor) > 0)
    {
        result |= DetourNavigator::Flag_walk;
        if (getTypeId() != AiPackageTypeId::Wander)
            result |= DetourNavigator::Flag_usePathgrid;
    }

    if (canOpenDoors(actor) && getTypeId() != AiPackageTypeId::Wander)
        result |= DetourNavigator::Flag_openDoor;

    return result;
}

DetourNavigator::AreaCosts MWMechanics::AiPackage::getAreaCosts(
    const MWWorld::Ptr& actor, DetourNavigator::Flags flags) const
{
    DetourNavigator::AreaCosts costs;
    const MWWorld::Class& actorClass = actor.getClass();

    const float walkSpeed = [&] {
        if ((flags & DetourNavigator::Flag_walk) == 0)
            return 0.0f;
        if (getTypeId() == AiPackageTypeId::Wander)
            return actorClass.getWalkSpeed(actor);
        return actorClass.getRunSpeed(actor);
    }();

    const float swimSpeed = [&] {
        if ((flags & DetourNavigator::Flag_swim) == 0)
            return 0.0f;
        if (hasWaterWalking(actor))
            return walkSpeed;
        return actorClass.getSwimSpeed(actor);
    }();

    const float maxSpeed = std::max(swimSpeed, walkSpeed);

    if (maxSpeed == 0)
        return costs;

    const float swimFactor = swimSpeed / maxSpeed;
    const float walkFactor = walkSpeed / maxSpeed;

    costs.mWater = divOrMax(costs.mWater, swimFactor);
    costs.mDoor = divOrMax(costs.mDoor, walkFactor);
    costs.mPathgrid = divOrMax(costs.mPathgrid, walkFactor);
    costs.mGround = divOrMax(costs.mGround, walkFactor);

    return costs;
}

osg::Vec3f MWMechanics::AiPackage::getNextPathPoint(const osg::Vec3f& destination) const
{
    return mPathFinder.getPath().empty() ? destination : mPathFinder.getPath().front();
}

float MWMechanics::AiPackage::getNextPathPointTolerance(
    float speed, float duration, const osg::Vec3f& halfExtents) const
{
    if (mPathFinder.getPathSize() <= 1)
        return std::max(DEFAULT_TOLERANCE, mLastDestinationTolerance);
    return getPointTolerance(speed, duration, halfExtents);
}
