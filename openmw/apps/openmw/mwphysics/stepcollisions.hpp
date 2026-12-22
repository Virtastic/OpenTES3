#ifndef OPENMW_MWPHYSICS_STEPCOLLISIONS_H
#define OPENMW_MWPHYSICS_STEPCOLLISIONS_H

#include <atomic>
#include <cstdint>

namespace MWPhysics
{
    // OT3-1063 (finding 619): WHAT TOUCHED A COLLISION OBJECT IN THE CURRENT PHYSICS STEP.
    //
    // Scripts ask it (GetCollidingPC, GetCollidingActor). The flags used to be cleared on every
    // collision object of every loaded cell at each step, for the few an actor had walked into: on
    // the sim peer that is some 115 objects per held cell. Now the flags carry the number of the step
    // they were set in, so flags of an earlier step read as not set and nobody has to clear them.
    //
    // One count for the process: there is one PhysicsSystem. Flags and step share one atomic word,
    // because the movement solver's worker threads add flags. 56 bits of steps do not run out.
    class StepCollisions
    {
    public:
        /// The flags of every object are gone from here on.
        static void nextStep() { sStep.fetch_add(1); }

        void add(char flags)
        {
            const std::uint64_t step = sStep.load();
            std::uint64_t old = mState.load();
            std::uint64_t now;
            do
                now = ((old >> 8) == step ? old : step << 8) | static_cast<unsigned char>(flags);
            while (!mState.compare_exchange_weak(old, now));
        }

        bool has(char flags) const
        {
            const std::uint64_t state = mState.load();
            return (state >> 8) == sStep.load() && (state & static_cast<unsigned char>(flags)) != 0;
        }

    private:
        inline static std::atomic<std::uint64_t> sStep{ 1 };
        std::atomic<std::uint64_t> mState{ 0 };
    };
}

#endif
