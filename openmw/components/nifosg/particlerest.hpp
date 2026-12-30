#ifndef OPENMW_COMPONENTS_NIFOSG_PARTICLEREST_H
#define OPENMW_COMPONENTS_NIFOSG_PARTICLEREST_H

#include <string_view>

namespace NifOsg
{
    /// OT3-1720: a fire, a chimney or a candle that no camera sees is stepped five times a second instead of every frame.
    /// It never stands still: a step takes in all of the time since the last one, so the smoke is where it would be, and
    /// nothing has to be started again when somebody turns round. The rules only, no OSG, so that they can be tested.
    class ParticleRest
    {
    public:
        /// Seconds between two steps of a system nobody sees.
        static constexpr double sStep = 0.2;
        /// Seen from this many units outside the picture on: the system runs in full before it comes into it.
        static constexpr float sMargin = 100.f;
        /// A step longer than this is no rest but a wait (the cell was not drawn at all), left as it always was.
        static constexpr double sLongest = 1.0;

        /// Whether the emitter, the modifiers and the updater of the system run in this frame. The same answer all through
        /// a frame, whichever of them and whichever camera asks first: they have to take the same step.
        bool run(unsigned int frame, double time)
        {
            if (frame == mFrame)
                return mRun;
            // Nobody has looked in the last frame: nothing is known, so it runs.
            const bool unseen = mLooked && frame - mLookedAt <= 1 && !(mSeen && frame - mSeenAt <= 1);
            const bool skipped = mFrame != sNever && !mRun;
            mFrame = frame;
            mRun = !unseen || time - mLast >= sStep || time < mLast;
            mLong = mRun && skipped && time >= mLast && time - mLast <= sLongest;
            if (mRun)
                mLast = time;
            return mRun;
        }

        /// What a camera found, in every frame and for every camera that comes by.
        void look(unsigned int frame, bool visible)
        {
            mLooked = true;
            mLookedAt = frame;
            if (visible)
            {
                mSeen = true;
                mSeenAt = frame;
            }
        }

        /// The step of this frame makes up for skipped ones.
        bool isLongStep() const { return mLong; }

        /// The updater has aged the particles of this frame already (it stands behind the emitter, nearly always).
        void setAged() { mAgedAt = mFrame; }
        bool isAged() const { return mAgedAt == mFrame; }

        /// In a long step the i-th of n new particles was born somewhere in it, the youngest first (the number of
        /// particles is limited). This is its age at the end of the step; random is from 0 to 1.
        static double newbornAge(int i, int n, double random, double dt) { return (i + random) / n * dt; }

        /// It dies in the course of a long step, so it must not keep a new one out.
        static bool isOver(double age, double lifeTime, double dt) { return lifeTime > 0 && age + dt > lifeTime; }

        /// Spells and blood are short and fast, and are left alone.
        static bool mayRest(std::string_view model)
        {
            return !model.starts_with("meshes/e/") && model.find("blood") == std::string_view::npos;
        }

    private:
        static constexpr unsigned int sNever = ~0u;

        unsigned int mFrame = sNever;
        unsigned int mLookedAt = 0;
        unsigned int mSeenAt = 0;
        unsigned int mAgedAt = sNever - 1;
        double mLast = 0;
        bool mRun = true;
        bool mLong = false;
        bool mLooked = false;
        bool mSeen = false;
    };
}

#endif
