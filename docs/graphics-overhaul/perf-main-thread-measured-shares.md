# The main thread, measured on this build, and what can stop a frame (OT3-2700)

> **Rebuild: rows 1 and 2 are its subject. Lua, the spikes from loading and the figures here are not touched by it.**

23 December 2026. Read at `498e3c7a4` and `9067afc56`. It adds measurements to
[`perf-main-thread-what-is-left.md`](perf-main-thread-what-is-left.md) and corrects
[`perf-lua-frame-by-part.md`](perf-lua-frame-by-part.md).

## In short

1. **Drawing is about 70 % of an ordinary frame outdoors, Lua 17 to 20 %, everything else about 10 %.** Measured, high
   tier, Seyda Neen. Nobody has measured low, Balmora or Vivec yet.
2. **Lua takes 6.6 to 7.8 ms there, not the 3.3 ms pass 332 computed.** That note says itself: above 4 ms, take a capture
   before changing anything. The machine was not idle, but the share is not lower than on 1 December either (16 %).
3. **The longest stops are the loading of a place, and reading files.** No collector stop of 100 ms or more is in the log.

## The frame, by part

`phases=` of the page's telemetry, 18 lines of one session of the release candidate's worktree
(`harness-out/fresh-local/logs/server.log`): one player, no friends, high tier, separate GPU. ms a frame.

| part | Seyda Neen, 13 people near, 1488 to 1806 draws | the prison ship, 3 people |
|---|---|---|
| **drawing** (`rend`: cull, draw, submit) | 24.3 to 29.6 | 11 to 13.5 |
| **Lua** (`lua`) | 6.6 to 7.8 | 2.3 to 2.8 |
| people and creatures (`mech`) | 1.3 to 1.5 | 0.6 |
| the frame's own update (`upd`) | 0.9 to 1.0 | 0.7 |
| retail scripts (`scr`) | 0.4 to 0.5 | - |
| sound, world, focus, physics, windows, input | 0.1 to 0.4 each | world 1.1 to 1.5 |

The GPU's hand-over is small: `submitMs` 0.22 to 0.85 in 33 lines of the quest matrix, 1.2 to 1.4 in the 7-browser
pictures. **These are shares, not frame rates**: other work ran on the machine.

## Live before the release: which machines are slow, where, and why

Hotfix 13 (`8093645c`), 13 to 22 December 2026, read on 23 December with [`tools/live-slow-machines.py`](tools/live-slow-machines.py). 55 page
loads sent telemetry, 10.9 visible hours count here. **Run it again after the release: these are the "before".** Few machines, so read it as
cases, not as a population: most rows are one machine. The log of that build has no resolution and no split into `lua`, `wrld` or `gc`
(both come with the release: `mpix=`, `phases=`, `long=`), so "everything else" is what the renderer did not use.

**Frame time in ms, median / 95th percentile of windows of 5 s.** In brackets the main thread's median. All on WebGPU.

| machine (tier) | Seyda Neen | Balmora | Vivec | elsewhere outdoors | indoors |
|---|---|---|---|---|---|
| **AMD chip 0x15E7** (high) | 32 / 43 (31) | - | **37 / 54** (36) | 30 / 42 (32) | 24 / 34 (21) |
| **Intel UHD 605** (high; low at Christmas) | **149 / 189** (85), 1 minute | - | - | - | - |
| Intel Iris Xe (high) | 19 / 26 (18) | - | - | 14 / 22 (14) | 10 / 17 (9) |
| Intel 0x7D67 (high) | - | 17 / 20 (12) | - | - | 17 / 17 (5) |
| Apple M1 Pro (high) | 17 / 20 (15) | - | - | - | 17 / 26 (9) |
| the only long low-tier machine, name hidden | 17 / 19 (9) | 17 / 22 (10) | - | - | 17 / 19 (6) |
| to compare: RTX 4080 Laptop (high) | 18 / 26 (18) | - | - | 14 / 23 (15) | 8 / 13 (7) |
| to compare: RX 580 (high) | 25 / 41 (24) | 22 / 53 (21) | - | 38 / 43 (38) | 17 / 59 (15) |

The goal is 33 / 50. **Only the 0x15E7 in Vivec and the UHD 605 miss it**; the first is on the line in Seyda Neen. Vivec was played on one machine
only, Balmora on one integrated one. Nobody with a small integrated GPU played the real game for longer than a minute.

**What the worst frames consist of** (0.2 s or more, integrated and low, 325 frames, 162 s; the engine's own part names are not in this build):

| machine | frames | waiting for a file | the cell change itself | new shader | neither |
|---|---|---|---|---|---|
| AMD 0x15E7 | 131, 49 s | 61% | **32%** | 0 | 6% |
| both Intel laptops | 95, 59 s | 78% | 10% | 0 | 12% |
| low tier | 36, 26 s | 79% | 20% | 0 | 1% |
| Apple | 53, 23 s | 74% | 11% | 1% | 13% |
| UHD 605 | 10, 5 s | 10% | 0 | **59%** | 31% |

Of 99 waits on these machines that the log names (over 0.3 s), 59 were voices and music, 20 meshes, 16 textures. In the release build no voice and no track
can stop the picture ([1667](../sp-with-friends/1667-battle-music-and-cries-began-late.md) has the way from the open to the read). "Neither" holds the
collector and Lua: at most 15 s in all, not told apart.

**The causes by time lost.** Lost = what is missing to 30 fps, over all machines. A stop inside an otherwise fast window hardly counts there,
so its full length is given too.

| | cause | lost | who | at Christmas |
|---|---|---|---|---|
| 1 | **everything but the renderer grows within a session**: 8 to 47 ms, and 14 to 23 | **484 s** | one RX 580 machine, two page loads; its other two stayed flat | mended, `8526232b6` (finding 671). That this is the cause is inferred. **None of tonight's four can show it for sure**: s2069 and s2070 judge "no slower at a like number of draws", but do not open such a chest |
| 2 | **the wait for a file** | 94 s, **447 s stood still** | everybody | voices and music mended (`50cbf9048`, `99acc249a`), models and textures fewer or shorter (`31a0a184f`, `9aab7c628`, `a06d44748`, `ac55d3613`). s2069 and s2070 print the longest frame and the waits of each walk |
| 3 | **a slow processor** (AMD 0x15E7): 27 ms, 11 of them the renderer | 82 s | one machine, 55 minutes | partly: kept draws (`0988f038a`, `5d7a666c6`, `e4e357431`, `7aa0d6650`, `e31e19780`) and Lua (`0eec26b50`); no saving was ever measured. It was taken for a card: **finding 1665**. s470 (processor slowed 4 times) shows the size; s2097 does not slow it |
| 4 | **too many pixels**, main thread 9 of 47 ms | 73 s | one WebGL 2 machine with a hidden name | not mended, but Christmas would have made it worse: **finding 1666**. **Open:** nothing lowers looks or resolution in play (OT3-1127). None of the four shows it: the Arc is no weak GPU |
| 5 | **the cell change itself**, without files | 20 s, **81 s stood still** | everybody, most on slow processors | partly: `c5a72a523` (finding 1660), `9aab7c628`. s2069 and s2070 show it; `cross...=` says which part |

The UHD 605 lost 42 s in its one minute (85 ms on the main thread), more than row 5 by that count. It is low at Christmas (`1a56f283d`), with the
shader list and two new shaders a frame (OT3-1789, -1792, -1836). Only a real laptop can show whether that is enough.

**Two that look slow and are not.** 684 s "lost" at 24 fps belong to one Firefox machine whose every window stands at 24.0, indoors and out,
with 12 ms of work: a 24 Hz clock (as [`low-tier-looks.md`](low-tier-looks.md) found); other Firefox pages ran at 60 and more. And a page
with a UHD 770 drew for 4.4 hours at 21 a second: the rate of a hidden tab (finding 828, mended by `5d840fa1e`).

**So:** the integrated GPUs seen live are short of processor, not of pixels. What would make them faster is the drawing (rows 1 and 2 of the
rebuild) and Lua, not fewer looks. What stops them is files.

## What can stop a frame for more than 50 ms after loading

| what | seen | already split? | left |
|---|---|---|---|
| A teleport or door to another place | 7.3 and 7.5 s, behind the loading picture (models 1.2 s, shader links 1.9 s). `long=` says `lua:` because a teleport is carried out in the Lua step | no, it loads in one go | OT3-1124, the rebuild |
| Walking over a cell's edge | live, 1 to 21 December: 48 stops of 250 to 1000 ms, 19 longer | the files ahead are fetched early, 3 ms a call | [`cell-crossing-hitches.md`](cell-crossing-hitches.md) |
| Reading a file that was not there yet | live: the most frequent, 147 stops of 250 to 1000 ms | reads ahead in two lanes | same note |
| A shader seen for the first time | 498 to 556 ms on the ship, 313 to 346 of it linking | WebGPU: two a frame at once, the rest beside the frame, and a list from last time (OT3-1789, -1792, -1836) | the first visit only |
| Lua's collector | 10 ms on 1 December. In one live session (not Chromium) a stop about every 100 s grew from 113 to 188 ms with no file read: **it fits a full collection, not shown** | young passes only | OT3-2651, after the release |
| The state of a cell from the server (`WorldCellState`) | **counted** (23 December, our scripts with the engine replaced, prices of pass 332): Balmora 3x3 in use 9 ms; everything in it touched (204 chests, 70 doors, 150 things taken, 100 lying about) 36 to 47; Vivec 27 to 31; a dungeon with 200 changes 10 to 12 | **no**, all in the frame it comes in | not worth the risk, see below |
| Saving the un-acknowledged events (`outbox.lua`) | computed: 30 at once 10 ms, 100 at once 105 ms, and as much again for the answers | **mended (OT3-2711)**: 1.3 and 5.4 ms | - |
| Everybody looks round for somebody to look at, all in the same frame, every 0.3 s | not measured; a sight test only for whoever is nearer than the best so far, so a few ms with 60 people | no | below |

**Do not switch the collector to incremental.** Simulated, 20 minutes, a heap of 40 MB: single stops of 46 to 70 ms,
197 to 263 frames over 20 ms. As it is now: none over 4.

## Landed with this note (counted in the Lua runner, not yet timed in a browser)

| ticket | before | after |
|---|---|---|
| OT3-2700 the touch controls on a desktop | 5 questions to the game each frame (21 crossings, about 400 instructions, 636 bytes) | none |
| OT3-2701 a friend's plate behind a wall | placed on the screen each frame: 2000 times for 20 friends in 100 frames | none |
| OT3-2702 the compass without a party | hidden again ten times a second | once |
| OT3-2704 a pose of an NPC | 100 batches of 20 leave 457 KB | under 1 KB |
| OT3-2711 saving the un-acknowledged events | 100 at once: 3.9 million instructions | 0.2 million |
| OT3-2763 the page's list of the people near by, twice a second | 60 people: 562 questions to the engine in one frame | 111 |
| OT3-2764 writing a list as text | 60 people: 600 field names searched | 60 |
| OT3-2766 the sim peer's steps in a browser | twelve in every frame, each returned at once | none |
| OT3-2781 our own scripts, with script classes on | every 5 s each object of the cell is asked in one frame (650 in Seyda Neen); up to 32 watched ones in every frame | when the cell changes; once a second |

By pass 332's prices the first is about 0.06 ms a frame on this laptop. **All together they are far below what the low
tier is missing.** They take away garbage and one stop, not the frame's weight.

## After the release

1. **A capture that explains Lua's 7 ms** ([the run](perf-profile-balmora-vivec-run.md)), before any further Lua work.
2. **The cell state over several frames: not needed for the one-second goal.** The counts above are for all nine cells in one frame, which
   is the worst case; a slow laptop may take two to three times as long. The engine's own part is not in them (making and placing the
   things that lie about, and reading their models). If a tour shows it: chests can follow later, a few a frame, the one the player opens
   first. What must stay in the first frame: bodies, the dead, what is hidden or taken, locks, traps and doors.
3. **Looking round in turns.** Each person at their own moment of the 0.3 s. It changes the order in which the game's dice
   are thrown (`awarenessCheck`), which is why it is not in this release.
4. `processTimers` for containers with nothing waiting (0.04 to 0.08 ms, pass 332).
5. The probe of all people near by, twice a second for the page's log (`actors.lua`), over several frames (since OT3-2763 it
   asks a fifth of the questions).
6. Not worth it, tried and counted: the search for a jump among a copy's 16 kept poses, 48 of about 1,350 instructions
   a frame for each walking copy (OT3-2780, cancelled).

**What grows with the crowd, each frame** (counted with the engine stubbed, prices of pass 332): a walking copy about
1,100 to 1,250 instructions and 4 questions, about 45 microseconds; a standing one 1 or 2 questions. No single part of it
is over a tenth, so there is no quick saving left there. These counts explain about 1 ms of Lua, not 7.
