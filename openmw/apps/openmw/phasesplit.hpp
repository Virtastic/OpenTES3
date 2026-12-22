#ifndef OPENMW_PHASESPLIT_H
#define OPENMW_PHASESPLIT_H

#include <chrono>

// OT3-1825: where the main thread's frame goes, for the page's [telemetry] line (phases=). The
// engine's ScopedProfile scopes and the two viewer traversals add to running totals, always on: two
// clock reads per scope, about ten scopes a frame. Main thread only (the web build has no Lua thread).
// Not per frame and not osg::Stats: ?perfstats=1 keeps doing that, and costs what it measures.
namespace OMW::PhaseSplit
{
    enum Phase
    {
        Input,
        Sound,
        Lua, // the synchronized update and the inline worker update
        Script,
        Mechanics,
        Physics,
        World,
        Gui,
        Update, // event + update traversal: animation, particles, controllers
        Focus,
        Render, // rendering traversals: cull + draw (the WebGPU frameMs is inside this)
        Gc, // the Lua collector's step of the frame, a part of Lua's time (left out of a frame's sum)
        PhaseCount
    };

    using Clock = std::chrono::steady_clock;

    struct Totals
    {
        double mMs[PhaseCount] = {};
        unsigned mFrames = 0;
        double mPublished = 0.0;
        double mBefore[PhaseCount] = {}; // mMs when the last frame ended
        double mLong[PhaseCount] = {}; // the longest frame of LongFrameMs or more since takeLongFrame
        double mLongMs = 0.0;
    };

    // An average over seconds hides one frame of a second, which is what a player feels as a hitch.
    constexpr double LongFrameMs = 100.0;

    inline Totals& totals()
    {
        static Totals t;
        return t;
    }

    inline void add(Phase phase, double ms)
    {
        totals().mMs[phase] += ms;
    }

    // Once per frame, after everything; true about once a second, when the totals should be published.
    // By the clock, not by a frame count: the slowest machines draw the fewest frames.
    inline bool endFrame(double nowSeconds)
    {
        Totals& t = totals();
        ++t.mFrames;
        double frame = 0.0;
        for (int i = 0; i < PhaseCount; ++i)
            if (i != Gc)
                frame += t.mMs[i] - t.mBefore[i];
        const bool longest = frame >= LongFrameMs && frame > t.mLongMs;
        for (int i = 0; i < PhaseCount; ++i)
        {
            if (longest)
                t.mLong[i] = t.mMs[i] - t.mBefore[i];
            t.mBefore[i] = t.mMs[i];
        }
        if (longest)
            t.mLongMs = frame;
        if (nowSeconds - t.mPublished < 1.0)
            return false;
        t.mPublished = nowSeconds;
        return true;
    }

    // The longest frame since the last call: its parts into `parts`, its ms returned (0: none was long).
    inline double takeLongFrame(double (&parts)[PhaseCount])
    {
        Totals& t = totals();
        const double ms = t.mLongMs;
        for (int i = 0; i < PhaseCount; ++i)
            parts[i] = ms > 0.0 ? t.mLong[i] : 0.0;
        t.mLongMs = 0.0;
        return ms;
    }

    inline double nowSeconds()
    {
        return std::chrono::duration<double>(Clock::now().time_since_epoch()).count();
    }

    class Scope
    {
    public:
        explicit Scope(Phase phase)
            : mPhase(phase)
            , mStart(Clock::now())
        {
        }
        ~Scope() { add(mPhase, std::chrono::duration<double, std::milli>(Clock::now() - mStart).count()); }
        Scope(const Scope&) = delete;
        Scope& operator=(const Scope&) = delete;

    private:
        const Phase mPhase;
        const Clock::time_point mStart;
    };
}

#endif
