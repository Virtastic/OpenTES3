#ifndef OPENMW_MECHANICS_STEERING_H
#define OPENMW_MECHANICS_STEERING_H

#include <osg/Math>

#include <algorithm>

namespace MWWorld
{
    class Ptr;
}

namespace MWMechanics
{

    // Max rotating speed, radian/sec
    inline float getAngularVelocity(const float actorSpeed)
    {
        constexpr float degreesPerFrame = 15.f;
        constexpr int framesPerSecond = 60;
        const float baseAngularVelocity = osg::DegreesToRadians(degreesPerFrame * framesPerSecond);
        const float baseSpeed = 200;
        return baseAngularVelocity * std::max(actorSpeed / baseSpeed, 1.0f);
    }

    /// configure rotation settings for an actor to reach this target angle (eventually)
    /// @return have we reached the target angle?
    bool zTurn(const MWWorld::Ptr& actor, float targetAngleRadians, float epsilonRadians = osg::DegreesToRadians(0.5));

    bool smoothTurn(const MWWorld::Ptr& actor, float targetAngleRadians, int axis,
        float epsilonRadians = osg::DegreesToRadians(0.5));

    /// OT3-698 (sim peer far-actor AI, mwmechanics/farai.hpp): while one of these is alive,
    /// smoothTurn's turn limit (angular velocity x frame duration) is multiplied by `scale`. A far
    /// actor's AI runs once for `scale` frames' worth of time, so it may turn that much further in
    /// the one frame its rotation is applied; the skipped frames apply no rotation at all. Scopes
    /// do not nest across actors: Actors::update holds one around a single AiSequence::execute.
    class ScopedSteeringTimeScale
    {
    public:
        explicit ScopedSteeringTimeScale(float scale);
        ~ScopedSteeringTimeScale();
        ScopedSteeringTimeScale(const ScopedSteeringTimeScale&) = delete;
        ScopedSteeringTimeScale& operator=(const ScopedSteeringTimeScale&) = delete;

    private:
        float mPrevious;
    };

}

#endif
