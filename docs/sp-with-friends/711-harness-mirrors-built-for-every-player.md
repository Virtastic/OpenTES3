# 711. Twice a second a player's client rebuilt the mirrors only the test harness reads

- **Where:** `openmw/files/data/scripts/mp/`: `quests.lua` and `world.lua` `mirror`, `objects.lua`
  `objects.mirror`, `actors.lua` (census), `global.lua` `mirrorDoor` and `mirrorPuppets`.
- **Who is affected:** everyone online; it shows as a hitch on machines the main thread limits.
- **Severity:** high for low-end machines; no wrong behaviour, only frame time.
- **Ticket:** OT3-2061.

## Cause

The client mirrors its state to the page (`mp.set`). The page needs some of it; much more was added for
the harness scenarios, and a release built all of it too. Every half second, in one frame:

- every door of nine cells, to say whether the nearest one is open and locked;
- every net object twice (record and display name), every container opened so far, and every shared
  record with its description; these three grow for as long as the session lasts;
- the journal, the engine's journal, the globals, the factions, the cell's NPCs, the clock and the sky;
- the gear, active spells, every known spell with its effects, stance and form of each friend in view;
- and every five seconds the script of every object in the cell.

The page reads none of these. Of the friends it reads how many there are.

In the saved Seyda Neen CPU profiles (2026-12-01) the longest tenth of frames has 5 ms more Lua than
the ordinary ones, all of it in the global script, and these mirrors are a part of that.

## Fix

They are `@testhook` regions now: a test build has them as before, a release build has them blanked.
`puppets` stays in a release with the friends' ids, which is what the page counts.

## Proof

- Lua runner (`run.lua`, "finding 711"): in the stripped scripts none of the keys is written and nothing
  calls the blanked functions, the page names none of the keys, and `mirrorPuppets` reads no gear,
  spells or stance. 23 of these checks fail on the old scripts.
- **Not measured:** the saving. A test bake does not show it, because it keeps the mirrors: compare two
  release bakes (`TEST_HOOKS=0`).

Needs an engine rebake (client Lua).
