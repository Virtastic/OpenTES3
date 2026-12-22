# Live hitches are streamed reads, and voice lines lead (passes 321, 322)

> **Rebuild (pass 328): not helped by any step.** Three quarters of the long freezes wait for a file. Files in play order and in small bites do more against freezes than the whole rebuild.
>
> **Pass 323 corrects the counts below.** The page names at most **30 slow reads a page**, and only those over 300 ms; 11 sessions hit
> that limit, mostly while loading. The rankings are therefore cut short and the totals too low. Telemetry without that limit: the game
> stood still **448 s in 9.7 visible hours**, in 6,859 reads; the named ones explain about 170 s of it. The "unexplained 0.4 s" is not a sleeping connection
> (checked). V1 and V2 have landed (`50cbf9048`, `99acc249a`). What removes the rest: [`loading-archive-order.md`](loading-archive-order.md).

> **Pass 324: what a long frame waits for.** 6,602 five-second windows of 216 h, WebGPU, by the worst frame in the window (measured):
>
> | worst frame | windows | the game waited for a file (50 ms or more) | a new shader, no wait | neither |
> |---|---|---|---|---|
> | 0.2 s or more | 739 | **75%** | 6% | 19% |
> | 0.4 s or more | 432 | 81% | 5% | 14% |
> | 1 s or more | 98 | 80% | 10% | 10% |
>
> With no wait at all 2% of windows have a frame of 0.2 s; with 50-100 ms of waiting 48%; above 250 ms nearly all (98.5-100%). The voices and music that led
> the list are fixed in this release. What helps the rest is [`loading-archive-order.md`](loading-archive-order.md), step 4 (drafted) and step 1 (row 66).

OT3-1065, notes only. Live telemetry 2026-12-13..22, hotfix 13: 6346 five-second windows, 24 sessions, 8.8 hours, tab
visible, more than 2 minutes after load. A hitch is a window whose worst frame is >= 100 ms: 947 windows (15%).

## Measured

| in the hitch window | share of the 947 |
|---|---|
| a streamed read blocked the game | **78%** (in 56% it was at least half of the worst frame) |
| the cell changed | 23% |
| a new pipeline was made | 10% |
| none of these | 16% |

Shares overlap. 1432 of the 1618 windows with a blocked read had **no** cell change: this is walking and talking, not
travel. Low and high tier hitch equally often (15%), but low is a single session. `pipelineMs` is only the time of the JS call, so the pipeline count is the
fair measure.

The page names a read only when it blocks for more than 300 ms. 212 such reads happened inside a cell:

| file | reads | total | named by the prefetch |
|---|---|---|---|
| **voice lines** (`Sound/Vo/*.mp3`) | **100** | 52 s, typically 0.5-0.6 s each | at most 5 |
| textures in the archives | 38 | 44 s | 3 |
| meshes in the archives | 25 | 30 s | 11 |
| **music** (battle, death, explore) | 21 | 19 s | at most 5 |
| our asset pack | 15 | 18 s | 6 |
| other | 13 | 8 s | 0 |

So the first time an NPC greets, fights or is hit, the game can freeze for half a second to load a 21 KB file. The mean voice
file is 21 KB; why it takes 0.5 s (latency, or a queue in the worker) was not looked at.

**What this does to the ranking.** Rank 6 (local-map redraw, 1-3 ms) and rank 7 (travel prefetch) act on cell changes, 23% of
hitches at most. Voice and music were in the backlog as OT3-1124 and OT3-1657 without numbers.

## Every blocking read, ranked (pass 322)

216 hours of live logs on 2026-12-22, 468 named reads of more than 300 ms. Inside a cell, by total time:

| # | file | reads | total | half / 90% / worst | what covers it |
|---|---|---|---|---|---|
| 1 | **voice lines** | 101 | 52.8 s | 0.56 / 0.64 / 0.96 s | V1 below; the prefetch named none |
| 2 | textures in the archives | 38 | 44.0 s | 0.87 / 1.89 / 7.16 s | OT3-1677 (`31a0a184f`) and OT3-2020, 2021 (all on the branch), then `t012-travel-prefetch-r3.diff` |
| 3 | meshes in the archives | 27 | 32.2 s | 0.90 / 2.61 / 7.94 s | OT3-1922 and 1951 (on the branch), then t012 |
| 4 | **music** | 20 | 17.7 s | 0.45 / 2.74 / 3.29 s | V2 below; 15 of the 20 are battle tracks |
| 5 | meshes in our asset pack | 13 | 16.7 s | 0.79 / 1.91 / 5.80 s | as 3 |
| 6 | loose sound effects (`.wav`) | 7 | 3.9 s | | finding 926: weather, doors, spells and items come right behind the boot's data |
| 7 | book art, pack textures, game file | 6 | 2.9 s | | nothing; rare |

**How sure the kinds are.** Voices, music, sounds and splashes are loose files, so the line names the file itself. For an archive it named three
neighbours in the same 2 MB piece, not the file that was read (OT3-2053, `149229784`, fixes that; not live yet). Rows 2, 3, 5 and part of 7 are sorted by
those neighbours. In all 82 such reads they were of one kind, so the kind is a good guess; the exact file is unknown. Voices lead as one kind of file.
**All archive reads together are more: 82 reads, 95 s.** Rank them again from the first live logs with OT3-2053.

With no cell yet (loading, so no frozen play): archive textures 74 s, splash screens 55 s (worst 7.7 s), game files 36 s, pack meshes
28 s, archive meshes 23 s, voices 16 s, archive directories 27 s. 94.8 s of these archive reads are returning players' starts at cell 0,0 (finding 924) and
the 36 s of game files one low-memory start (finding 925): both fixed, not live. The splash is a picture nobody needs to wait for: fixed on the branch the same day (OT3-1231, `96957270c`), not live.

Counted by file name, 132 reads were voices, in 16 of the 43 sessions that sent streaming telemetry. The time hardly depends on the
file: it is a round trip, not size. The edge answers this machine in 0.10-0.15 s, so some 0.4 s of each wait is unexplained and was not
looked into.

## Fix V1: never block on a voice line (P1, OT3-1124, landed `50cbf9048`)

`~/opentes3-work/gfx-diffs-combined/v1-voice-no-block-r2.diff` replaces `v1-voice-no-block.diff`. The line waits for its bytes; the
game does not. `?voicewait=0` gives the old behaviour on the same bake.

**What happens when the line comes late** (the first draft left this open):

| | |
|---|---|
| subtitle | at once, as today: it never depended on the sound |
| lips | move with the voice when it starts; closed until then |
| a script waiting on `SayDone`, another line for the same speaker | the waiting line counts as being said, with no gap when it starts, so nothing runs ahead (OT3-682, OT3-786) |
| the speaker died or left the scene meanwhile | the line is dropped, and `SayDone` is 1 |
| the player left the cell | dropped with the cell; a speaker who walked into another loaded cell keeps it |
| the player's own lines, lines nobody speaks | always play |
| the bytes do not come in 8 s, or the fetch fails | opened as today, blocking: a story line is never lost |

Dropping a departed speaker's line loses no story: of the 79 retail scripts that use `Say`, 24 wait on `SayDone`, and none removes its speaker in
the block that speaks. The first draft also stored the bytes only on disk, so the read still waited for the worker; they now land in memory.

**Checked:** `soundwait.test.ts` cuts the real functions out of `soundmanagerimp.cpp` and runs them against stand-ins; `voicesoon.test.ts` runs
the page half. Every mutant tried is caught. Compiles in g++ and clang, six modes. **Not run in a browser.**
New telemetry: `sfsSoon=<files>/<mean ms>`.

Cost: 0 ms, no extra download. A first line starts late by the time it used to freeze the game.

## Fix V2: never block on music (P2, OT3-1657, landed `99acc249a`)

`v2-music-no-block.diff`, after V1. A track waits the same way, the old one goes on or there is silence, and a track that cannot be fetched is skipped.
The playlist script is told that music plays while one waits, or it would start another every frame. This replaces the first draft's
download of all battle tracks after the boot. Its tests are part of `soundwait.test.ts`.

## Proof

A retail client with a cold store and a shaped network (`MEASURE_NET_RTT_MS`) greets three NPCs and draws one fight, default against
`?voicewait=0`: no `[sfs] slow read ... .mp3`, `sfsSoon` above 0, and a script that waits on SayDone (Jiub, s590) goes on only after the
line. Live: `.mp3` slow reads per played hour, 14 before.

Rejected: prefetching voices by race and sex. A folder is 3.3-13.2 MB (median 4.7 MB, 228 files); four kinds of NPC in a
street would mean about 900 requests. Packing the voices (OT3-1124's first idea) shrinks the wait but still blocks.
