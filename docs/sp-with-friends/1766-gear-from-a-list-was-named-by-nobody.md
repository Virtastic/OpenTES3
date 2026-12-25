# 1766: gear from a levelled list, and a creature's weapon and shield, was read with the game stopped

- **Where:** `mwworld/scene.cpp`, `collectRefModels` and `addWornModels` (what a cell's prefetch names).
- **What:** the files of a cell are named to the page before the player gets there. For an NPC in a cell not visited yet that was the
  clothing, armour and weapons of their record, but a levelled list in it was passed over. For a creature it was the body only: never
  a weapon or a shield. The page fetched none of these early, so the frame that showed them read them.
- **Who:** everyone who enters such a place for the first time on a device. **Severity:** medium.
- **Counted on the retail files** (a model of the prefetch in Python; pieces are the 2 MB units the page fetches):

  | | places with such gear | pieces nobody named: median | nine in ten below | most | named already, median |
  |---|---|---|---|---|---|
  | interiors | 406 | 3 | 7 | 23 | 50 |
  | outdoors, 5 x 5 cells | 1,122 | 1 | 4 | 9 | 88 |

- **Live** (13 to 22 December): Samarys Ancestral Tomb stood still for 3.5 s in 2 reads and Thelas Ancestral Tomb for 1.2 s in 1 read, each within
  one telemetry window and with no change of cell. They have 5 and 4 such pieces. The live build does not name the file, so this fits but
  does not prove it. Seyda Neen and Balmora's outdoors have none.
- **Fix (OT3-2873, engine rebake and page, together):** everything such a list can give is named, whatever its level, because the simulator rolls and
  the page does not know the result. It goes to the page in a list of its own (mode 8), after the cell's: behind the cells around the
  player, before the area behind a door, and never beside a read that the game waits for. It is kept on the device, not in the page's
  memory, so the 96 MB of the low setting are not touched. Each file is named once a session. `?gearahead=0` drops the list.
- **Not covered:** a place entered without notice (a script's teleport): there the gear comes in the gaps of the load, or is read as before.
- **Proof:** `levelledprefetch.test.ts` (source rules), `idleahead.test.ts` (the page's order, run), syntax gate. Not run in a browser.
