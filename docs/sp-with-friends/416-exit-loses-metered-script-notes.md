# 416: the Exit lost the script notes still waiting for a send slot

- **Where:** client `openmw/files/data/scripts/mp/avatars.lua` (the script note meter), `net.lua`
  (`net.leaving`, the page's Exit).
- **What:** what a script did that only this engine saw (an item a dialogue result took, an Enable, a
  PlaceAtPC actor) goes out at 20 a second. The Exit sends what the outbox holds before
  `PlayerLeaving` (finding 404), but a note still waiting for its slot has not reached the outbox.
  The server ends the session on `PlayerLeaving`, so those notes were lost with the tab.
- **Reproduce:** Lua runner, "finding 416": 31 notes in one frame, then Exit. 20 left, 11 were lost.
- **Who:** a player who exits within a second or so of a busy dialogue result or cell. Before finding
  435's fix the queue could be minutes long, and all of it was lost. **Severity:** low once 435 is in.
- **Root cause:** two queues in a row, and the exit emptied only the second one.
- **Fix:** `net.leaving` first calls `net.beforeLeaving` (set by avatars.lua), which takes this frame's
  notes and sends everything the meter holds, in order.
- **Also:** finding 435's live flood could be timed but not named. A client whose engine writes more
  notes than the meter can send now logs one line a minute with the most common kind and its script
  (`[mp] warning: N script notes in a minute, ...`), which the page ships to the server log. Nothing
  is shown to the player.
- **Proof:** Lua runner, three checks failed first. Engine rebake; needs 435 (OT3-1826). OT3-1855.
