# Weak laptops: what the main thread does each frame, and what is mended (January session)

24 December 2026, branch `ot3-january`. **No number of this branch exists yet: nothing here has run in the game.**

## In short

1. **We have no split of the page's frame on low or mid.** Every split below is from the high tier on a fast machine. The low run of 24 December (s2093, build `109ab210`) has only totals, and the scenario failed there.
2. On that fast machine Lua is **4.4 to 4.7 ms** of a frame. What we counted on the host explains 1 to 3 ms of it. The rest has no name yet; the first mend below is the one that will name it.
3. Lua does the same work on every tier, so on low it is a larger part of the frame. How much larger is not measured.
4. On laptops with an integrated GPU the processor is the limit, not the pixels (live, hotfix 13: AMD 0x15E7 in Vivec 37 to 54 ms a frame, 36 of them on the main thread; UHD 605 149 ms).

## Measured

| number | where, tier | date, build |
|---|---|---|
| render (cull and draw) 11.5 to 13.4 ms, **Lua 4.4 to 4.7**, mechanics 0.8 to 1.0, world 0.3 to 1.0, update 0.6 to 0.7, scripts 0.3; 1,075 to 1,129 draws, 50 fps | after character creation, probably Seyda Neen (the log does not say); high, separate GPU | 24 December, `36aaf16f` |
| render 6.1 to 6.5, Lua 1.5 to 2.0; 645 draws | the session before it, probably the ship; the same | 24 December, `36aaf16f` |
| Lua 6.6 to 7.8 of about 38 | Seyda Neen, high, a busier machine | 22 December, rc-next |
| whole frame 7.4 to 9.4 ms at 350 to 468 draws; one frame in twenty takes 33 ms | Balmora, **low**, fast machine; no split | 24 December, `109ab210` |
| Lua's collector: single stops of 9.6 to 10.1 ms, 3 in 117 frames and 3 in 97 | Seyda Neen, high | 1 December, before findings 710 to 713 |

`lua=7.19` and `7.46` in the log of the low run are the **simulator's**, not the page's.

## Ranked

"Computed" is from the counts of [`perf-lua-frame-by-part.md`](perf-lua-frame-by-part.md): 25 to 30 ns an instruction, about 2.4 µs a call into the engine, on a fast machine. A weak laptop needs a multiple of that; how much is a guess, so none is given.

| # | what costs | what the mend saves | risk | state |
|---|---|---|---|---|
| 1 | The collector's stop, OT3-2651. Each frame the engine told it of 100 KB of garbage that nobody had made (`LUA_GCSTEP` takes KB in the browser's mode, not steps): with a heap of 40 MB (assumed) a pass came after 80 frames without any garbage | **about half of the stops** (computed for that heap: 39 frames between two passes on 1 December, so 4 of the 8 MB were invented). A stop is as long as before | a pass now comes in the middle of a script, not at the start of the frame, so `gc` in `long=` no longer names it. After a bad full collection the heap may grow further before the next | `adf96a2b3`, `254248db9`. `?luagcstep=1`: as before. `?luagc=7`: shorter stops, more of them |
| 2 | The part of Lua without a name, OT3-3484 | nothing by itself: `luaParts=` on the telemetry line says which part to mend next | nine clock reads a frame | `622742385` |
| 3 | A new handle for every object at every read, and a walk over all scripts for statistics nobody reads, OT3-2211 (OpenMW !5506) | not measured. 119 bytes a read less garbage, so fewer stops too | middle: every script's handles, page and simulator | back in, `d638586b5`. No switch |
| 4 | Two of the four scripts on every NPC and creature called every frame for nothing, and every object's empty timers, OT3-3485 | 0.15 to 0.25 ms (computed, part of rows 3 and 4 there) | `companion.lua`'s look of once a second may come one frame later | `34c73c6bc`. `?luadue=0`: as before |
| 5 | The player's footing and speeds asked five times a frame for a stick at rest, OT3-3487 | 0.06 ms (computed) | none known: same answers | `ed344bde0`. No switch |
| 6 | Bones that carry nothing, walked in cull, OT3-2646 | low 0.1 to 0.3 ms, mid 0.3 to 0.5 (from [`perf-main-thread-what-is-left.md`](perf-main-thread-what-is-left.md); computed for high, a guess for low) | particle emitters and lights under such a bone act during cull and must not be skipped | written, not run; `?barebones=0`: as before. Step 3 of the renderer's rebuild makes it pointless, but step 1 has not even been compiled |
| 7 | `global.lua`, `objects.lua`, `quests.lua`: small functions made anew each frame, steps with nothing to do | under 0.1 ms on the page (guess) | small each, many places | not done: wait for `luaParts=` |
| 8 | The combat music script asks two questions of every body every frame | under 0.1 ms (guess) | asked less often, the music starts late | not done |

**Not worth it, or wrong:** the incremental collector (five settings compared on 23 December, none better in every way); running friends' updates less often (a friend's step that comes late is worse than a slow frame).

## What a run has to show

- **Lua:** `lua` in `phases=` and all of `luaParts=` on s2097 (low, integrated GPU) and s90, each switch off, on, on, off. Before and after need the same place.
- **The stops:** `phases=` is an average and hides them. Count passes in a processor profile (`youngcollection`), or compare the slowest frames.
- **The heap over an hour on low:** s1921, with 1 in it. `luaMb` must stay level.
- **OT3-2211 and OT3-3485:** a full sweep. Companions, fights and animations use both.
