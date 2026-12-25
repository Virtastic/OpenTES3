#include "aiescort.hpp"

#include <components/esm/util.hpp>
#include <components/esm3/aisequence.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/misc/algorithm.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/datetimemanager.hpp"

#include "../mwmp/puppets.hpp"

#include <components/debug/debuglog.hpp>

#include "character.hpp"
#include "creaturestats.hpp"
#include "movement.hpp"

/*
    TODO: Different behavior for AIEscort a d x y z and AIEscortCell a c d x y z.
    TODO: Take account for actors being in different cells.
*/

namespace MWMechanics
{
    AiEscort::AiEscort(ESM::RefNum actor, std::string_view cellId, int duration, float x, float y, float z, bool repeat)
        : TypedAiPackage<AiEscort>(repeat)
        , mCellId(cellId)
        , mX(x)
        , mY(y)
        , mZ(z)
        , mDuration(static_cast<float>(duration))
        , mRemainingDuration(static_cast<float>(duration))
    {
        mTargetActor = actor;
    }

    AiEscort::AiEscort(
        const ESM::RefId& actorId, std::string_view cellId, int duration, float x, float y, float z, bool repeat)
        : TypedAiPackage<AiEscort>(repeat)
        , mCellId(cellId)
        , mX(x)
        , mY(y)
        , mZ(z)
        , mDuration(static_cast<float>(duration))
        , mRemainingDuration(static_cast<float>(duration))
    {
        mTargetActorRefId = actorId;
    }

    AiEscort::AiEscort(const ESM::AiSequence::AiEscort* escort)
        : TypedAiPackage<AiEscort>(escort->mRepeat)
        , mCellId(escort->mCellId)
        , mX(escort->mData.mX)
        , mY(escort->mData.mY)
        , mZ(escort->mData.mZ)
        , mDuration(escort->mData.mDuration)
        , mRemainingDuration(escort->mRemainingDuration)
    {
        mTargetActorRefId = escort->mTargetId;
        mTargetActor = escort->mTargetActor;
    }

    namespace
    {
        bool isInEscortRange(const MWWorld::Ptr& follower, const MWWorld::Ptr& actor, float maxDist)
        {
            // Finding 1882: nor is one near who stands in another room the sim peer holds.
            if (follower.isEmpty() || !MWMP::roomsMeet(follower, actor))
                return false;
            const osg::Vec3f leaderPos = actor.getRefData().getPosition().asVec3();
            const osg::Vec3f followerPos = follower.getRefData().getPosition().asVec3();
            return (leaderPos - followerPos).length2() <= maxDist * maxDist;
        }
    }

    bool AiEscort::execute(
        const MWWorld::Ptr& actor, CharacterController& characterController, AiState& state, float duration)
    {
        // If AiEscort has ran for as long or longer then the duration specified
        // and the duration is not infinite, the package is complete.
        if (mDuration > 0)
        {
            mRemainingDuration
                -= ((duration * MWBase::Environment::get().getWorld()->getTimeManager()->getGameTimeScale()) / 3600);
            if (mRemainingDuration <= 0)
            {
                mRemainingDuration = mDuration;
                return true;
            }
        }

        if (!mCellId.empty() && !Misc::StringUtils::ciEqual(mCellId, actor.getCell()->getCell()->getNameId()))
            return false; // Not in the correct cell, pause and rely on the player to go back through a teleport door

        actor.getClass().getCreatureStats(actor).setDrawState(DrawState::Nothing);
        actor.getClass().getCreatureStats(actor).setMovementFlag(CreatureStats::Flag_Run, false);

        const osg::Vec3f halfExtents = MWBase::Environment::get().getWorld()->getHalfExtents(actor);
        const float maxHalfExtent = std::max(halfExtents.x(), std::max(halfExtents.y(), halfExtents.z()));

        if (isInEscortRange(getTarget(), actor, mMaxDist))
        {
            // TESCS allows the creation of Escort packages without a specific destination
            constexpr float nowhere = std::numeric_limits<float>::max();
            if (mX == nowhere || mY == nowhere)
                return true;
            if (mZ == nowhere)
            {
                if (mCellId.empty()
                    && ESM::positionToExteriorCellLocation(mX, mY)
                        == actor.getCell()->getCell()->getExteriorCellLocation())
                    return false;
                return true;
            }

            const osg::Vec3f dest(mX, mY, mZ);
            if (pathTo(actor, dest, duration, characterController.getSupportedMovementDirections(), maxHalfExtent))
            {
                mRemainingDuration = mDuration;
                return true;
            }
            mMaxDist = maxHalfExtent + 450.0f;
            if (MWMP::isSimPeer())
                noteStall(actor, dest, duration);
        }
        else
        {
            mStallTracking = false; // waiting for the charge is the package working
            // Stop moving if the player is too far away
            MWBase::Environment::get().getMechanicsManager()->playAnimationGroup(actor, "idle3", 0, 1);
            actor.getClass().getMovementSettings(actor).mPosition[1] = 0;
            mMaxDist = maxHalfExtent + 250.0f;
        }

        return false;
    }

    // OT3-894: THE GUIDE THAT STANDS WITH ITS CHARGE BESIDE IT. On 2771453d (s340) teleri helvi
    // escorted A's avatar on the peer, walked 130 u once A was in range, then stood 45 s with A 81 u
    // off, the destination 1948 u away, no hold and no fight, and nothing said why: pathTo stops an
    // actor without a word for an empty path, an inactive cell near, a scripted animation, a turn
    // towards a path point behind it, or a steer round an actor dead ahead. On the sim peer only,
    // an escort that has not left a 32 u circle for 5 s while its charge is in range says, every
    // 5 s (12 times, then every 30 s), what its path and its stops are (AiPackage::describePathState).
    void AiEscort::noteStall(const MWWorld::Ptr& actor, const osg::Vec3f& dest, float duration)
    {
        const osg::Vec3f pos = actor.getRefData().getPosition().asVec3();
        if (!mStallTracking || (pos - mStallFrom).length() > 32.f)
        {
            mStallTracking = true;
            mStallFrom = pos;
            mStallSecs = 0;
            mStallSaidAt = 0;
            mStallLines = 0;
            return;
        }
        mStallSecs += duration;
        if (mStallSecs < 5.f)
            return;
        const float every = mStallLines < 12 ? 5.f : 30.f;
        if (mStallLines > 0 && mStallSecs - mStallSaidAt < every)
            return;
        mStallSaidAt = mStallSecs;
        ++mStallLines;
        const MWWorld::Ptr leader = getTarget();
        float leaderDist = -1.f;
        if (!leader.isEmpty())
            leaderDist = (leader.getRefData().getPosition().asVec3() - pos).length();
        Log(Debug::Info) << "[mp] escort stall on peer: " << actor.getCellRef().getRefId().toDebugString()
                         << " stood " << static_cast<int>(mStallSecs) << " s at (" << static_cast<int>(pos.x()) << ","
                         << static_cast<int>(pos.y()) << "," << static_cast<int>(pos.z()) << "), leader "
                         << (leader.isEmpty() ? std::string("none") : leader.getCellRef().getRefId().toDebugString())
                         << " at " << static_cast<int>(leaderDist) << " u (range " << static_cast<int>(mMaxDist)
                         << "), dest " << static_cast<int>((dest - pos).length()) << " u; "
                         << describePathState(actor, dest);
    }

    void AiEscort::writeState(ESM::AiSequence::AiSequence& sequence) const
    {
        auto escort = std::make_unique<ESM::AiSequence::AiEscort>();
        escort->mData.mX = mX;
        escort->mData.mY = mY;
        escort->mData.mZ = mZ;
        escort->mData.mDuration = static_cast<int16_t>(mDuration);
        escort->mTargetId = mTargetActorRefId;
        escort->mTargetActor = mTargetActor;
        escort->mRemainingDuration = mRemainingDuration;
        escort->mCellId = mCellId;
        escort->mRepeat = getRepeat();

        ESM::AiSequence::AiPackageContainer package;
        package.mType = ESM::AiSequence::Ai_Escort;
        package.mPackage = std::move(escort);
        sequence.mPackages.push_back(std::move(package));
    }

    void AiEscort::fastForward(const MWWorld::Ptr& actor, AiState& state)
    {
        // Update duration counter if this package has a duration
        if (mDuration > 0)
            mRemainingDuration--;
    }
}
