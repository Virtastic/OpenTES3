#ifndef OPENMW_PHASESPLIT_H
#define OPENMW_PHASESPLIT_H

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string>

// OT3-1825: where the main thread's frame goes, for the page's [telemetry] line (phases=). The
// engine's ScopedProfile scopes and the two viewer traversals add to running totals, always on: two
// clock reads per scope, about ten scopes a frame. Main thread only (the web build has no Lua thread).
// Finding 2032: the sim peer keeps them too, and the parts of its Lua frame (LuaPart, SimFrame below).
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

    // The page and the sim peer; a desktop game measures nothing.
    inline bool enabled()
    {
#ifdef __EMSCRIPTEN__
        return true;
#else
        static const bool simPeer = std::getenv("OPENMW_MP_SYSTEM") != nullptr;
        return simPeer;
#endif
    }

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

    // Finding 2032: WHERE THE SIM PEER'S FRAME GOES, one log line in 600 frames beside "[mp] sim tiers".
    // Its Lua runs on a thread of its own, which the main thread waits for: each writes only its own numbers,
    // and SimFrame::end reads them after that wait (Worker::finishUpdate), so nothing is shared at once.
    enum LuaPart
    {
        LuaGc,
        LuaLists, // object lists, script bookkeeping
        LuaInbound, // frames from the server turned into events
        LuaTimers,
        LuaEvents, // every event handler, global and local
        LuaEngine, // callbacks and engine handlers (onActive, onActivate...)
        LuaLocal, // onUpdate of every object's own scripts
        LuaGlobal, // onUpdate of the global scripts
        LuaSend,
        LuaPartCount
    };

    inline double (&luaParts())[LuaPartCount]
    {
        static double ms[LuaPartCount] = {};
        return ms;
    }

    // The rest of Lua's time: the synchronized update (input, onFrame, actions), which is no part of LuaManager::update.
    inline double luaSyncMs()
    {
        double ms = totals().mMs[Lua];
        for (const double part : luaParts())
            ms -= part;
        return std::max(ms, 0.0);
    }

    // Adds the time since the last call to the part that has just ended. In the browser too (OT3-3484): nine clock
    // reads a frame.
    class LuaLap
    {
    public:
        void ended(LuaPart part)
        {
            if (!enabled())
                return;
            const Clock::time_point now = Clock::now();
            luaParts()[part] += std::chrono::duration<double, std::milli>(now - mLast).count();
            mLast = now;
        }

    private:
        Clock::time_point mLast = Clock::now();
    };

    // The line of the last `Every` frames, in ms per frame; empty on every other frame.
    class SimFrame
    {
    public:
        static constexpr unsigned Every = 600;
        // Finding 2213: everybody's NPCs stand still for such a frame, so it is said at once, with its parts.
        static constexpr double StoodStillMs = 2000.0;

        std::string end()
        {
            const Totals& t = totals();
            double frame = 0.0;
            for (int i = 0; i < PhaseCount; ++i)
                if (i != Gc)
                    frame += t.mMs[i];
            const double last = frame - mLastFrame;
            mWorst = std::max(mWorst, last);
            mLastFrame = frame;
            mStoodStill = last >= StoodStillMs ? "all=" + number(last) : std::string();
            for (int i = 0; i < PhaseCount; ++i)
            {
                if (const double ms = t.mMs[i] - mLastMs[i]; !mStoodStill.empty() && ms >= 1.0)
                    mStoodStill += std::string(" ") + phases[i] + "=" + number(ms);
                mLastMs[i] = t.mMs[i];
            }
            if (++mFrames < Every)
                return {};
            static constexpr const char* parts[LuaPartCount]
                = { "gc", "lists", "inbound", "timers", "events", "engine", "local", "global", "send" };
            std::string out = "all=" + number((frame - mFrameBefore) / mFrames) + " worst=" + number(mWorst);
            for (int i = 0; i < PhaseCount; ++i)
            {
                if (const double ms = (t.mMs[i] - mBefore[i]) / mFrames; ms >= 0.01)
                    out += std::string(" ") + phases[i] + "=" + number(ms);
                mBefore[i] = t.mMs[i];
            }
            out += " | lua:";
            for (int i = 0; i < LuaPartCount; ++i)
            {
                out += std::string(" ") + parts[i] + "=" + number((luaParts()[i] - mPartsBefore[i]) / mFrames);
                mPartsBefore[i] = luaParts()[i];
            }
            mFrameBefore = frame;
            mWorst = 0.0;
            mFrames = 0;
            return out;
        }

        // The parts of the frame `end` was just called for, if it took StoodStillMs or more; else empty.
        const std::string& stoodStill() const { return mStoodStill; }

    private:
        static constexpr const char* phases[PhaseCount]
            = { "input", "sound", "lua", "script", "mech", "phys", "world", "gui", "update", "focus", "render", "gc" };

        static std::string number(double ms)
        {
            char text[32];
            std::snprintf(text, sizeof(text), "%.2f", ms);
            return text;
        }

        unsigned mFrames = 0;
        double mWorst = 0.0;
        double mLastFrame = 0.0;
        double mLastMs[PhaseCount] = {};
        std::string mStoodStill;
        double mFrameBefore = 0.0;
        double mBefore[PhaseCount] = {};
        double mPartsBefore[LuaPartCount] = {};
    };
}

#endif
