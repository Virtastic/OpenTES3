# Client Lua, taken apart (pass 332)

> **Rebuild: not touched by it.** These scripts carry the friends and the sync, and stay.

OT3-1065, notes only, 2026-12-23. Code read: `cf28a4e47`. Answers row 1 of [`perf-main-thread-what-is-left.md`](perf-main-thread-what-is-left.md).

> **Measured since (23 December): 6.6 to 7.8 ms in Seyda Neen, not 3.3** ([`perf-main-thread-measured-shares.md`](perf-main-thread-measured-shares.md)). The computed figures below are too low by about half; why is open. Row 7: `silence` has readers, scenario s740 among them.

## In short

1. **Lua costs about 3.3 ms of main thread a frame today (computed, range 2.5 to 4), the same on every tier.** Two to three times that on a small laptop (guess).
2. **No saving is both safe and worth 0.5 ms.** What is left is many small things.
3. **The worst thing is not the average but one stop of about 10 ms roughly once a second** (measured on 1 December): Lua's collector. Ticket OT3-2651, draft ready, **for after the release**.

## Measured in the game

CPU profiles of 2026-12-01, high tier, Seyda Neen, idle laptop, one player, **before findings 710 to 713**. ms a frame:

| part | street | facing east |
|---|---|---|
| whole main thread | 32.1 | 40.6 |
| Lua's own update (`LuaManager::update`) | 4.3 to 4.8 | 5.0 to 5.4 |
| - events, inside that | 0.68 | 0.83 |
| - collector, inside that, average | 0.24 to 0.30 | same range |
| the part in step with the frame (`synchronizedUpdate`) | 0.85 | 0.90 |

The ranges come from two ways of weighting a profiler's samples. The update alone: median 3.95 and 4.51 ms, slowest tenth 6.8 and 7.4, longest 13.5 and 15.8. **The collector came as single stops of 9.6 to 10.1 ms: 3 in 117 frames, 3 in 97.**

## Measured on the host (our scripts in the same Lua 5.4.7, engine replaced by stand-ins)

One body, one frame, `puppet.lua`. Crossings are calls from Lua into the engine.

| body | 1 December: crossings, instructions, bytes | now |
|---|---|---|
| townsperson standing | 15, 993, 1,113 | 1, 252, 560 |
| townsperson walking | 31, 1,767, 2,902 | 4, 1,337, 1,707 |
| friend standing | 18, 1,125, 1,155 | 2, 314, 747 |
| friend walking, near | 34, 1,905, 3,038 | 4.2, 1,485, 1,879 |
| friend walking, further away | 18, 1,105, 1,620 | 3, 899, 1,400 |

- `global.lua`, a quiet frame: 5,741 instructions, 82 protected calls, 71 engine reads, 2.8 KB. Largest steps: `objects.tick` 901, `actors.tick` 746, `quests.tick` 721, `worldmp.tick` 375.
- `player.lua`, `onFrame`: 1,157 instructions, 20 protected calls, 40 crossings, 1.7 KB. It returns early under the stand-ins, so the real figure is higher.

## Computed

25 to 30 ns an instruction and about 2.4 µs a crossing, from the two tables together. Today: update about 2.4 ms, the part in step with the frame about 0.9.

| place | bodies near by (3x3 cells, counted in the ESMs, without levelled creatures) | Lua |
|---|---|---|
| Seyda Neen | 17 | about 3.3 ms |
| Balmora, street / port | 22 / 21 | about the same |
| Vivec, Foreign Quarter | 24 | about the same |
| any of them with 30 friends walking near | +30 | 1.0 to 1.5 ms more, **without** their pose events and nameplates (15 plates: 0.78 to 0.93 ms in s871, before OT3-1040) |

**Balmora does not have more people near than Seyda Neen by much**; pass 331 said it had the most.

## What could be saved, ranked

| # | what, and where | how much | smallest change | risk for multiplayer | what holds it |
|---|---|---|---|---|---|
| 1 | **The collector's stop** (`luastate.cpp`, `interp.lua`), OT3-2651 | the 10 ms stop; on average under 0.3 ms | reuse the pose samples, **and** a young pass at 7% instead of 20%. **Both or neither**: the number alone gave rare stops of 150 to 171 ms with 30 friends in the simulation. With both: longest 4.2 ms, 99 of 100 under 1.5 | the samples move every friend: a reused one that is still read would throw a friend across the street | `framecost` interp checks, `pooltest.lua` (2.4 million samples, no difference), Lua runner 6,108 of 6,108; not run in the game |
| 2 | One handle for one object (upstream !5506), OT3-2211 | not measured by us | ported, taken out until after the release | middle: engine and peer | the server's Lua tests, a sweep |
| 3 | Four `onUpdate` handlers for every body | 0.2 to 0.3 ms | the animation controller only sets itself up; the music handler asks two questions: skip or merge both | small | Lua runner |
| 4 | Timers: a protected call for every active container, also with nothing waiting (`processTimers`) | 0.04 to 0.08 ms | return early | none | Lua runner |
| 5 | About twelve steps in `global.lua` that only the peer needs | 0.04 ms | leave them out on a client | small | Lua runner |
| 6 | Protected calls inside protected calls in the player's `onFrame` | 0.04 ms | one for the frame | **a fault in one part would stop the others: not worth it** | - |
| 7 | `net.lua` writes `silence` and `baselineReady` every frame; I found no reader of the first | 0.01 ms | write on change | none | Lua runner |

**Do not** run the update less often or leave one out to save time: a friend's step that comes late is worse than a slow frame.

## Reading the next build

- `phases=` in the page's telemetry, `lua:`. Right. s2581 prints it too.
- **`?perfstats=1`'s `phase.lua` is wrong** (OT3-2653): read before the update ends, it shows only the part in step with the frame.
- `main-parts.py` in `~/opentes3-work/gfx-diffs-combined/tools-pass332/` splits a capture, with the collector and its longest stops apart.
- **If `lua` is above 4 ms in Seyda Neen on this laptop, this note is wrong somewhere**: take a capture before changing anything.
