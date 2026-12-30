#ifndef OPENMW_MECHANICS_ACTOR_H
#define OPENMW_MECHANICS_ACTOR_H

#include <memory>

#include "character.hpp"
#include "creaturestats.hpp"
#include "farai.hpp"
#include "greetingstate.hpp"

#include "../mwbase/environment.hpp"
#include "../mwbase/world.hpp"
#include "../mwworld/class.hpp"

#include <components/misc/timer.hpp>

namespace MWRender
{
    class Animation;
}
namespace MWWorld
{
    class Ptr;
}

namespace MWMechanics
{
    /// @brief Holds temporary state for an actor that will be discarded when the actor leaves the scene.
    class Actor
    {
    public:
        Actor(const MWWorld::Ptr& ptr, MWRender::Animation& animation)
            : mCharacterController(ptr, animation)
            , mPositionAdjusted(ptr.getClass().getCreatureStats(ptr).getFallHeight() > 0)
        {
        }

        const MWWorld::Ptr& getPtr() const { return mCharacterController.getPtr(); }

        /// Notify this actor of its new base object Ptr, use when the object changed cells
        void updatePtr(const MWWorld::Ptr& newPtr) { mCharacterController.updatePtr(newPtr); }

        CharacterController& getCharacterController() { return mCharacterController; }
        const CharacterController& getCharacterController() const { return mCharacterController; }

        int getGreetingTimer() const { return mGreetingTimer; }
        void setGreetingTimer(int timer) { mGreetingTimer = timer; }

        float getAngleToPlayer() const { return mTargetAngleRadians; }
        void setAngleToPlayer(float angle) { mTargetAngleRadians = angle; }

        GreetingState getGreetingState() const { return mGreetingState; }
        void setGreetingState(GreetingState state) { mGreetingState = state; }

        bool isTurningToPlayer() const { return mIsTurningToPlayer; }
        void setTurningToPlayer(bool turning) { mIsTurningToPlayer = turning; }

        Misc::TimerStatus updateEngageCombatTimer(float duration)
        {
            return mEngageCombat.update(duration, MWBase::Environment::get().getWorld()->getPrng());
        }

        /// OT3-698: the far-actor AI clock (sim peer only; untouched everywhere else).
        FarAiClock& getFarAi() { return mFarAi; }

        void setPositionAdjusted(bool adjusted) { mPositionAdjusted = adjusted; }
        bool getPositionAdjusted() const { return mPositionAdjusted; }

        /// OT3-3714: not drawn here because its master is not (Actors::update), so nothing may bump into it either.
        void setBodiless(bool bodiless) { mBodiless = bodiless; }
        bool isBodiless() const { return mBodiless; }

        void invalidate()
        {
            mInvalid = true;
            mCharacterController.detachAnimation();
        }
        bool isInvalid() const { return mInvalid; }

        /// OT3-656, sim peer only (MWMechanics::isSimAsleep): set by Actors::update every frame.
        bool isSimAsleep() const { return mSimAsleep; }
        void setSimAsleep(bool asleep) { mSimAsleep = asleep; }

        /// OT3-656: the frame time an asleep actor skipped, paid in one piece on its next tick.
        void addSimSleepDt(float duration) { mSimSleepDt += duration; }
        float takeSimSleepDt()
        {
            const float skipped = mSimSleepDt;
            mSimSleepDt = 0.f;
            return skipped;
        }

        /// OT3-1065 pass 333: a copy's gestures (Actors::updatePuppetGesture).
        struct Gesture
        {
            float mStood{ 0.f };
            bool mPlaying{ false };
        };
        Gesture& getGesture() { return mGesture; }

    private:
        CharacterController mCharacterController;
        int mGreetingTimer{ 0 };
        float mTargetAngleRadians{ 0.f };
        GreetingState mGreetingState{ GreetingState::None };
        Misc::DeviatingPeriodicTimer mEngageCombat{ 1.0f, 0.25f,
            Misc::Rng::deviate(0, 0.25f, MWBase::Environment::get().getWorld()->getPrng()) };
        FarAiClock mFarAi;
        bool mIsTurningToPlayer{ false };
        bool mInvalid{ false };
        bool mPositionAdjusted;
        bool mBodiless{ false };
        bool mSimAsleep{ false };
        float mSimSleepDt{ 0.f };
        Gesture mGesture;
    };

}

#endif
