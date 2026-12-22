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
        PhaseCount
    };

    using Clock = std::chrono::steady_clock;

    struct Totals
    {
        double mMs[PhaseCount] = {};
        unsigned mFrames = 0;
        double mPublished = 0.0;
    };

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
        if (nowSeconds - t.mPublished < 1.0)
            return false;
        t.mPublished = nowSeconds;
        return true;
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
