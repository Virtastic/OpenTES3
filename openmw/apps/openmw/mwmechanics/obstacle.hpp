#ifndef OPENMW_MECHANICS_OBSTACLE_H
#define OPENMW_MECHANICS_OBSTACLE_H

#include "apps/openmw/mwworld/movementdirection.hpp"

#include <osg/Vec3f>

#include <functional>

namespace MWWorld
{
    class Ptr;
    class ConstPtr;
}

namespace MWMechanics
{
    struct Movement;

    /// tests actor's proximity to a closed door by default
    bool proximityToDoor(const MWWorld::Ptr& actor, float minDist);

    /// Returns door pointer within range. No guarantee is given as to which one
    /** \param wanted Finding 523: only a door it accepts (none: any door)
        \return Pointer to the door, or empty pointer if none exists **/
    const MWWorld::Ptr getNearbyDoor(
        const MWWorld::Ptr& actor, float minDist, const std::function<bool(const MWWorld::Ptr&)>& wanted = {});

    /// Finding 528: may a walker take the next frames of this movement (relative to where it faces, as in
    /// Movement), or is there an edge, deep water or lava?
    bool isMovementSafe(const MWWorld::Ptr& actor, const osg::Vec3f& movement);

    class ObstacleCheck
    {
    public:
        ObstacleCheck();

        // Clear the timers and set the state machine to default
        void clear();

        bool isEvading() const;

        // Finding 523: true once after an evasion is over: the plan it was following began somewhere else
        bool takeSteppedAside();

        // Finding 1232: it has stepped aside, and stands before the same thing again
        bool isHeldUp() const { return mStepsInVain >= 2; }

        // Updates internal state, call each frame for moving actor
        // mayStepTo: finding 523, where the package lets the actor step aside to (none: anywhere)
        void update(const MWWorld::Ptr& actor, const osg::Vec3f& destination, float duration,
            MWWorld::MovementDirectionFlags supportedMovementDirection,
            const std::function<bool(const osg::Vec3f&)>& mayStepTo = {});

        // change direction to try to fix "stuck" actor
        void takeEvasiveAction(const MWWorld::Ptr& actor, Movement& actorMovement) const;

    private:
        enum class WalkState
        {
            Initial,
            Norm,
            CheckStuck,
            Evade,
        };

        WalkState mWalkState = WalkState::Initial;
        float mStateDuration = 0;
        float mInitialDistance = 0;
        std::size_t mEvadeDirectionIndex;
        bool mSteppedAside = false;
        unsigned mStepsInVain = 0; // finding 1231: since it last got anywhere
        float mEvadeDuration = 1; // seconds, of the step it is on
        float mHeadway = 0; // seconds it has walked freely since that step
        bool mCanEvade = true; // finding 523: false when there is no safe way to step
        osg::Vec3f mPrev;
        osg::Vec3f mDestination;
    };
}

#endif
