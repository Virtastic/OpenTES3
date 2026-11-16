#include "steering.hpp"

#include <components/misc/mathutil.hpp>
#include <components/settings/values.hpp>

#include "../mwworld/class.hpp"
#include "../mwworld/ptr.hpp"

#include "../mwbase/environment.hpp"

#include "movement.hpp"

namespace MWMechanics
{
    namespace
    {
        // OT3-698: 1 everywhere except inside a far actor's decimated AI run (ScopedSteeringTimeScale).
        float sSteeringTimeScale = 1.f;
    }

    ScopedSteeringTimeScale::ScopedSteeringTimeScale(float scale)
        : mPrevious(sSteeringTimeScale)
    {
        sSteeringTimeScale = scale > 1.f ? scale : 1.f;
    }

    ScopedSteeringTimeScale::~ScopedSteeringTimeScale()
    {
        sSteeringTimeScale = mPrevious;
    }

    bool smoothTurn(const MWWorld::Ptr& actor, float targetAngleRadians, int axis, float epsilonRadians)
    {
        MWMechanics::Movement& movement = actor.getClass().getMovementSettings(actor);
        float diff
            = static_cast<float>(Misc::normalizeAngle(targetAngleRadians - actor.getRefData().getPosition().rot[axis]));
        float absDiff = std::abs(diff);

        // The turning animation actually moves you slightly, so the angle will be wrong again.
        // Use epsilon to prevent jerkiness.
        if (absDiff < epsilonRadians)
            return true;

        float limit = getAngularVelocity(actor.getClass().getMaxSpeed(actor))
            * MWBase::Environment::get().getFrameDuration() * sSteeringTimeScale;
        if (Settings::game().mSmoothMovement)
            limit *= std::min(absDiff / osg::PIf + 0.1f, 0.5f);

        if (absDiff > limit)
            diff = osg::sign(diff) * limit;

        movement.mRotation[axis] = diff;
        return false;
    }

    bool zTurn(const MWWorld::Ptr& actor, float targetAngleRadians, float epsilonRadians)
    {
        return smoothTurn(actor, targetAngleRadians, 2, epsilonRadians);
    }

}
