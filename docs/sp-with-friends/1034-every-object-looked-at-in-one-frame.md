# 1034. Every five seconds the simulator looked through every object of every cell it holds, in one frame

- **Where:** `openmw/files/data/scripts/mp/quests.lua`, `armHeldWatches`.
- **Who is affected:** everybody, once players are in many places: all NPCs stop for that frame. With script classes on or off.
- **Severity:** medium with players in many places, nothing with a few.
- **Ticket:** OT3-2829.

## Cause

The simulator watches the variables of every scripted object in the cells it holds. To find new ones it goes through all their objects every
5 s, and did so for all cells at once. By the retail files a cell outdoors has 122 objects in the middle, the nine cells
around a town 1,150 to 1,850. At the limit of 72 cells that is some 10,000 objects in one frame, each asked for its id, its file and its
script. The same fault as finding 612, in another place.

## Fix

Eight cells a frame, so 72 are through in nine frames, and each is still looked at every 5 s. Which cells it holds is asked again
each frame: looking into one that was given back meanwhile would load it again.

## Proof

`wasm-build/lua-tests/run.lua`: 72 cells: at most 8 in a frame (72 on the old code), each once in five seconds, none that was given back,
and one that throws does not stop the others. **Not measured:** how long the frame took on a real simulator. The s200 run shows it
in the frame p99.

Needs a peer rebuild; the browser bakes the same script and does nothing with it.
