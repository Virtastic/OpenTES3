#ifndef OPENMW_COMPONENTS_MISC_CROSSTIMING_H
#define OPENMW_COMPONENTS_MISC_CROSSTIMING_H

#include <chrono>
#include <thread>

// OT3-1676: per-crossing timing for the page's [telemetry] line (crossMs= and its split).
// A crossing (Scene::changeCellGrid / changeToInteriorCell) opens a window on the thread that runs
// it; a Scope in a cache-miss path (SceneManager::getTemplate, ImageManager::getImage) or around a
// physics insert adds its EXCLUSIVE time to its phase (a texture read inside a NIF load counts as
// texture, not twice). Outside a crossing a Scope is one branch: nothing runs per frame.
namespace Misc::CrossTiming
{
    enum Phase
    {
        Nif = 0,
        Tex = 1,
        Phys = 2,
        // OT3-2405: what crossMs= had no name for.
        Land = 3, // the ground and its LODs for the whole view (the synchronous terrain load)
        Page = 4, // merging the distant and the near statics into chunks (ObjectPaging::createChunk)
        Obj = 5, // things put into the scene, without their model, texture and shape
        Act = 6, // people and creatures put into the scene, likewise
        Out = 7, // the place left: unloading its cells
        Screen = 8, // frames of the engine's loading screen, drawn inside the load (LoadingScreen::draw)
        // OT3-3249: in the log line only ([cell] load to=). What was left without a name: 74 to 131 ms, also in a jump within
        // the same nine cells, where nothing is unloaded and nothing loaded.
        Names = 9, // listing the files of all cells in view for the page (Scene::prefetchGridArea)
        Refs = 10, // which things the merged statics stand for, and what waited for its shape
        Nav = 11, // the path mesh's bounds and tiles
        Map = 12, // the map and its markers (WindowManager::changeCell)
        PhaseCount = 13
    };

    using Clock = std::chrono::steady_clock;

    struct State
    {
        bool mActive = false;
        std::thread::id mOwner;
        double mMs[PhaseCount] = {};
    };

    inline State& state()
    {
        static State s;
        return s;
    }

    class Scope;
    inline Scope*& current()
    {
        static Scope* s = nullptr;
        return s;
    }

    class Scope
    {
    public:
        explicit Scope(Phase phase)
            : mPhase(phase)
        {
            const State& s = state();
            mOn = s.mActive && std::this_thread::get_id() == s.mOwner;
            if (!mOn)
                return;
            mParent = current();
            current() = this;
            mStart = Clock::now();
        }
        ~Scope()
        {
            if (!mOn)
                return;
            const double ms = std::chrono::duration<double, std::milli>(Clock::now() - mStart).count();
            const double own = ms > mChildMs ? ms - mChildMs : 0.0;
            if (state().mActive)
                state().mMs[mPhase] += own;
            if (mParent != nullptr)
                mParent->mChildMs += ms;
            current() = mParent;
        }
        Scope(const Scope&) = delete;
        Scope& operator=(const Scope&) = delete;

    private:
        Phase mPhase;
        bool mOn = false;
        Scope* mParent = nullptr;
        double mChildMs = 0.0;
        Clock::time_point mStart;
    };

    // Opens a crossing on this thread; false when one is already open (a nested change), and then
    // the outer crossing keeps counting.
    inline bool begin()
    {
        State& s = state();
        if (s.mActive)
            return false;
        s.mActive = true;
        s.mOwner = std::this_thread::get_id();
        for (double& v : s.mMs)
            v = 0.0;
        return true;
    }

    // Closes the crossing; the phases' exclusive ms are left in state().mMs for the caller.
    inline void end()
    {
        state().mActive = false;
    }
}

#endif
