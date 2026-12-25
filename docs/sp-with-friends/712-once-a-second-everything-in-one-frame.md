# 712. What the client does once a second all fell in one frame, and most of it read things that had not changed

- **Where:** `openmw/files/data/scripts/mp/`: `objects.lua` (`enablePoll`), `actors.lua`, `quests.lua`,
  `global.lua` (beats), `companion.lua` (on every NPC and creature); `mwmp/luabindings.cpp`.
- **Who is affected:** everyone online; a hitch every second on machines the main thread limits.
- **Severity:** high for low-end machines; no wrong behaviour, only frame time.
- **Ticket:** OT3-2063.

## Cause

1. Once a second the object poll read the enabled flag of every object of the player's cell, and the lock
   and trap of every door and container of nine cells, in one frame. In Seyda Neen that is 316 objects and
   332 doors and containers, in Balmora 420 and 274 (counted in the retail data), at about seven engine
   calls each. Almost always nothing had changed.
2. The other once-a-second jobs (the attach sweep, the actor mirror, the quest diffs, the nameplates, and
   every NPC's own `companion.lua` poll) were armed as "now + 1". Whatever was once due in the same frame,
   as everything is in the first one, stayed in one frame, and every long frame gathered more.

In the saved Seyda Neen CPU profiles (2026-12-01, a slow machine) the Lua update takes 3.1 to 3.8 ms in an
ordinary frame, 8 to 9 ms in the longest tenth of frames, and 14 to 16 ms at worst.

## Fix

- `mp.cellWatch(cell, own)` gives a number that changes when anything the poll reads in a cell changes.
  The poll reads a cell only when that number moved, or when a script wrote one of the values it compares
  with, or when a change of the server's has not landed yet. The sim peer's poll is as before.
- Each beat has its own moment in the second (`shared.BEATS`), and each NPC has its own in `companion.lua`.
  They are on a grid, so a long frame does not bring them together. Nothing waits longer than before.
  The "this follower has not moved" check still compares positions a second apart.

## Proof

- `wasm-build/lua-tests/cellpoll.lua`, called by `run.lua`. In a quiet town the poll read 28,980 things in
  180 frames; now it reads none after the first poll. Random lives (script toggles with and without a
  note, applies that never land, locks refused, traps, doors, objects carried away, the player walking)
  send the same messages in the same updates with the stamp and without it. Each of four invalidation
  rules was removed in turn, and the test failed each time. 35 NPCs polled in one frame before; at most
  5 do now, with hitches in the run.
- `server/test/streamstamp.test.ts`: the binding covers every field the poll reads.
- **Not measured:** the saving in ms. It needs a GPU run on a slow machine; look at p95, not p50.

Needs an engine rebake (C++ and client Lua).
