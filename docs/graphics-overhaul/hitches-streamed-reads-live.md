# Live hitches are streamed reads, and voice lines lead (pass 321)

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

## Fix V1: never block on a voice line (P1, engine + page, drafted)

`~/opentes3-work/gfx-diffs-combined/v1-voice-no-block.diff`, for review, not committed. The line waits for its bytes; the game
does not.

- `SoundManager::say` asks the page first (`Module.__omwSoon` -> `StreamFS.soon`). Yes: play as today. No: an urgent fetch
  starts at once, beside the background queue, and the line goes into `mPendingSays`; each update asks again.
- **It fails open.** A file the page does not stream, a failed fetch, a page without the function, or 8 s of waiting all
  end in today's behaviour: open the file, blocking if need be. No line is lost.
- A waiting line counts as speaking (`sayActive`, and `sayDone` false from the next update on), or story scripts would run
  ahead: that was OT3-682 and OT3-786. `Say` then `SayDone` in one script frame still reads 1, as it always has.
- `stopSay`, `stopSound3D`, cell unload, `updatePtr` and `clear` handle the new map. Native builds and the peer: no change.
- Music: the page already warms the explore tracks after boot. The draft adds the battle and death tracks to that list.
- `?voicewait=0` gives the old behaviour on the same bake.

Cost: 0 ms and no extra bytes for voices; the battle tracks are extra download for a player who never fights. A first line
starts late by the time it used to freeze the game. Multiplayer: a relayed line is a little later for one listener.

**Checked:** `server/test/voicesoon.test.ts` 5/5 and the three existing StreamFS files (15 tests) pass; the sound manager
compiles in g++ and clang, all six modes (with a small stub for the OpenAL header). **Not checked:** the engine half has no
test, only the compile, and nothing ran in a browser. Risk: medium, because scripts depend on SayDone.

Rejected: prefetching voices by race and sex. A folder is 3.3-13.2 MB (median 4.7 MB, 228 files); four kinds of NPC in a
street would mean about 900 requests. Packing the voices (OT3-1124's first idea) shrinks the wait but still blocks.

## Fix V2: textures and meshes without a cell change (P2)

78 archive and asset-pack reads, 91 s. `t012-travel-prefetch-r2.diff` (row 24, applies on `d3ce02433`) also names the skeletons
and body parts of a cell's actors, so it helps beyond travel. Land it, then read the `in=` names again.

## Proof

A retail client with a cold store and a shaped network (`MEASURE_NET_RTT_MS`) that greets three NPCs, `?voicewait=0` against
default: no `[sfs] slow read ... .mp3`, `soon` > 0 in `__streamfsStats`, and a script that waits on SayDone (Jiub, s590) goes on
only after the line. Live: `.mp3` slow reads per played hour, now 14.
