# 924: a returning player waited for a place nobody sees, and then for their own, one piece at a time

- **Where:** `World::startNewGame`, `global.lua` (the restore), the boot list in `play/index.html`.
- **What:** until the server's record moves them home, a returning character stood at the game's default start, the
  middle of cell 0,0. That load reads 28 cells at the default viewing distance: 81 pieces of 2 MB, 162 MB, behind the
  loading screen, each a wait with the page frozen. Then home was read the same way, inside the teleport.
- **Live** (216 h to 2026-12-22): 120 archive reads over 0.3 s, 94.8 s, in 12 returning online starts before the cell
  was known; a session reports about 28 at most, so the real sum is higher. 73 of them (57.0 s) lie in the 0,0 area.
  The other 47 are all pieces the page fetched ahead for a new character, and only for one. The slow reads logged "at
  0,0" (17 archive pieces) are none of that area's: they are home. First frame after 32 to 75 s in the cold starts,
  about 2 s in the warm ones.
- **Reproduce:** return to a character in a browser that does not hold the game files (s2026 does it twice).
- **Who:** everyone who comes back on another device, after the browser dropped its store, or to a place this device
  has not seen. **Severity:** high.
- **Fix (OT3-2220):**
  - They wait in a small room, "Unknown Shipwreck, Cabin": a hull, furniture and a door, nobody and nothing scripted.
    `World::startCellName` asks whether the data has it: a translated game names its cells in its own language, and
    starts at the default start as before.
  - The page fetches the room and what every start reads (43 pieces) in its own download, several at a time.
    OT3-1683: ten pieces were missing, so it is 53. s2221's returning start with whole pieces waited 42 times, 5 s, before its first
    picture (24 December), all on pieces of those ten; the recorded byte places name the same ten. Since finding 1930 the list counts
    only for `?startbytes=0`, for an archive of another size, and for what is kept on the device behind the start.
  - When the record arrives, home is named to the page at once and the move is made when its files are here, textures
    too, or after 12 s. The loading screen stays, and moves. Nothing is fetched for the room's own door.
  - A key pressed behind the loading screen does not cancel the way home. With nothing saved the player goes to the
    default start, and the server never hears of the room.
- **Not covered:** the character's own body and gear are read when the record is applied.
- **Proof:** `returningstart.test.ts` (7, all failed first; the room and the list against the retail files), the Lua
  runner ("finding 924"), `s2026plan.test.ts`. The numbers above come from the live log and from the archives; the gain
  itself is not measured: s2026 (unrun) compares both starts on one bake, `?bootroom=0` is the old one. **Engine
  rebake and page, together.** The page alone would fetch the pieces and still start at 0,0.
