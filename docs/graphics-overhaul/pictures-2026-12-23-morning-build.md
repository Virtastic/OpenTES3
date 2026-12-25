# The pictures of the morning build `60271e3a` (pass 343)

OT3-1065, notes only, 2026-12-23. Pictures: `.claude/worktrees/rc-next/wasm-build/harness-out/`, 1280x633. This build has neither the mend for pink lamps (OT3-2898) nor the one for the empty world on WebGL2 (OT3-2909).

**In short:** one look decision, **the turquoise creek of Seyda Neen** (OT3-2984). One fault of the party frame, not of the graphics: **a friend's place is written as "-2,-9"** (OT3-3023). No new graphics fault so far.

## 1. The creek is turquoise (OT3-2984, a decision for the maintainer)

- **Seen** in s2003 on both renderers: the first water a new player meets is blue-green. The original's is grey-green.
- **Measured**, middle of the creek, median of 255: the original as our engine imitates it (60, 65, 62), the build of 22 December (61, 71, 58), now (51, 73, 61). The shaded part under the bridge is the bluest.
- **Cause:** `a9d80d70e` (OT3-2416) gives a place with two or more open ways to the sea the clear coast's water, not the swamp's. That was the design of OT3-1306, but nobody had judged it in a picture.
- **Who:** mid and high. The live build has the old water.
- **Choices:** keep it; or the murky water back in the harbour (`swampAt` in `waterlook.hpp` without the factor `shut`: one line, engine rebake, no shader bake, no cost a frame); or the simpler colour everywhere by `[fx] off = ["uwcolor"]`, no bake, never seen in a picture. **Recommended: the murky water.** Licence, memory, download: nothing changes in any of them.
- **Settled at 06:35 UTC: the murky water is back** (`24030d7ac`), for the next build; step `snow` takes a picture of it.

## 2. The Arena Pit: WebGPU is a third brighter than WebGL2 (OT3-2730, known)

**WebGPU is right.** The factor is the same in red, green and blue and in every quantile (measured, seven patches):

| view distance | the room | WebGPU against WebGL2 |
|---|---|---|
| 8,192 | clear | 1.32 to 1.36 |
| 4,096 | the far end in haze | 1.05 to 1.14 |
| 3,600 | haze fills the middle | 0.94 to 1.00 |

Eye adaptation lifts a dark room by 0.5 stops at most; through the page's brightness of 1.2 that is a factor of 1.33. As haze brightens the picture, it lets go. WebGL2 has no eye adaptation ([`long-rooms-and-webgl2-tone.md`](long-rooms-and-webgl2-tone.md)).

## 3. The party frame writes a friend's place as a key (OT3-3023)

- **Seen:** "-2,-9" under the friend's name outdoors (s2189, `on-there-1.png`), "balmora, lucky lockup" in small letters indoors (s2187, `live.png`). Everybody in a party, every setting, both renderers, also the live build (`8093645c`, same line in the code).
- **Cause (read):** the server sends its cell key and `partyui.lua` (`M.rows`) draws it.
- **Mended at 06:52 UTC** (`9aa3f6bcc`), not seen yet. The client looks up the name (the cell's, else its region's) and draws that. Client Lua, engine rebake.

## 4. Looked at and in order

| what | where | verdict |
|---|---|---|
| World map, the explored cell | s2003, both renderers | the same to the pixel |
| Small map | s2003, s2205 | brown-green, no longer white (OT3-2521) |
| Creek | s2003, s2205 | no surf on still water (OT3-2528) |
| Leaves | s2003, s2205 | no black cards (OT3-1542); edges still hard |
| Hills behind the village | s2003 | no veil |
| Trunk, crown and posts in front of the sky | s2003, WebGPU against WebGL2 | no grey veil (OT3-2522): the darkest tenth differs by 6 of 255 at most in nine places, and WebGL2 has no bloom |
| Long room on a slow machine | s2003, `*-pit-4096` | fades into haze, no hard patch (OT3-2729) |
| A friend 4,600 units off, low | s2189 | drawn: in a narrow strip (1,300 pixels) 80 change with them there, 5 without; with "far players = 0" it is 1 and 4. The scenario said "not judged" because its box also takes in the pier's posts and the haze |
| Seyda Neen from the rise, low | s2189 | land, trees, houses and haze whole; no hole, no seam |

**What friends far off cost on low (OT3-2725, measured in s2189, never measured before):** nine other players between 3,584 and 8,192 units, up to eight of them drawn.

| far places | median frame | p95 | draws | GPU |
|---|---|---|---|---|
| 8 (as shipped) | 39.3 ms | 59.2 ms | 872 | 2.75 ms |
| 0 | 34.5 ms | 51.1 ms | 700 | 2.46 ms |

That is 4.8 ms for a crowd of eight, nearly all of it on the processor, and about 21 draws a person. One friend alone: about 0.6 ms (divided, not measured). One run each, on a busy machine (load 27 to 33), so the difference counts and not the frame time itself. One draw for each body (OT3-1114) would take most of it away.

**Not to be judged:** the three pictures of s2187. Two show only the welcome tour, one the ceiling. The scenario is mended for the next run.

**Small, no ticket:**
- The haze in the long room is about twice as bright as the room (far wall 85, 67, 49 against 20, 16, 6), so it reads as smoke. It is the room's own fog colour, as in the original. Only in very large rooms on slow machines.
- Posts in the creek look brighter under water than above. The water reflects the sky where a mirror would show the dark post: the missing reflection (`?mirror=1`), not a fault of its own.
- The white tree in the middle of the street view is haze: s2003 sets the view distance to 8,192.
- s2205 on WebGL2 in rain: sky and rain only. That is OT3-2909, seen again before its mend.
- The welcome tour does not scroll. Its tallest page is 307 px high (measured in a desktop browser with a stand-in font), so its buttons are cut only in a window lower than that.
