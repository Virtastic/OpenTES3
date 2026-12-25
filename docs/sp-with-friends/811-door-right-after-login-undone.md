# 811: a door used right after a login led back into the same room

- **Where:** `openmw/files/data/scripts/mp/global.lua` (the door handler `global.doorCellLoad`, `restorePositionTick`).
- **What:** a player who had logged out in front of a door, logged in again and opened it at once saw the next room load
  and was then back in the room they had just left. It could happen again until the 8 seconds were over.
- **Cause:** for 8 seconds after a login the page puts the player back on their logout spot, because the engine may still
  move them late. A movement key, an attack, a jump, a conversation (finding 135), a script's move and a move by the
  server (finding 800) end that. The Activate key on a door did not. The loading screen goes as soon as the player stands
  on the spot, so most of the 8 seconds are playable.
- **Live:** no case in the log (44 logins since 2026-12-13); the only move undone after a login there is finding 800's.
- **Reproduce:** Lua runner, "finding 811".
- **Who:** anyone who uses a door as their first act after a login. **Severity:** medium.
- **Fix:** a door that leads somewhere and is not locked ends the hold.
- **Kept:** a locked door, a door that only swings and an NPC at a door leave the hold on, so a late move by the engine is
  still undone.
- **Proof:** Lua runner "finding 811": failed before, passes after. Not played in a browser. Engine rebake. OT3-2229.
