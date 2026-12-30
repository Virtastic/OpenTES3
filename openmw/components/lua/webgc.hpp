#ifndef COMPONENTS_LUA_WEBGC_H
#define COMPONENTS_LUA_WEBGC_H

#include <algorithm>
#include <cstdlib>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

// OT3-2651: how the browser's Lua collects its garbage. There Lua runs on the page's main thread, so every pass of
// the collector is one stop of the picture (9.6 to 10.1 ms, about once a second, measured on 2026-12-01).
//
// A young pass comes when the heap has grown by 20 %. LUA_GCSTEP with a number n, which update() calls every frame
// with "gc steps per frame" (100), does no n steps in that mode: it tells the collector that n KB more had been
// asked for (lapi.c). 100 KB a frame nobody used: with a heap of 40 MB a pass was due after 80 frames without garbage.
// So the generational collector gets no such call: it runs when scripts have really used that much.
//   ?luagcstep=1  the call of every frame again, for a comparison (off,on,on,off)
//   ?luagc=7      a young pass after 7 % of growth: shorter stops, more of them (1 to 100; 0 or nothing: Lua's 20)
// The simulator (LuaJIT) and the desktop have no such mode and keep the setting.
namespace LuaUtil::WebGc
{
    // What to give LUA_GCSTEP in this frame; 0: no call.
    constexpr int frameStep(int setting, bool generational, bool asBefore)
    {
        return generational && !asBefore ? 0 : setting;
    }

    // The growth, in per cent, after which a young pass comes; 0 keeps Lua's own.
    constexpr int youngPercent(int asked)
    {
        return std::clamp(asked, 0, 100);
    }

    inline bool generational()
    {
#ifdef __EMSCRIPTEN__
        static const bool on = std::getenv("OPENMW_LUA_GC_INCREMENTAL") == nullptr;
        return on;
#else
        return false;
#endif
    }

    inline int askedYoungPercent()
    {
#ifdef __EMSCRIPTEN__
        return youngPercent(
            emscripten_run_script_int("+(/[?&]luagc=(\\d{1,3})(?:&|$)/.exec(location.search)||[0,0])[1]"));
#else
        return 0;
#endif
    }

    inline int frameStep(int setting)
    {
#ifdef __EMSCRIPTEN__
        static const bool asBefore = emscripten_run_script_int("/[?&]luagcstep=1(?:&|$)/.test(location.search)?1:0") != 0;
#else
        constexpr bool asBefore = false;
#endif
        return frameStep(setting, generational(), asBefore);
    }
}

#endif
