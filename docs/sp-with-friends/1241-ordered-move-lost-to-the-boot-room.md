# 1241: a move the server ordered during the login was lost to the waiting room

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`placeDone`, `releaseRestoreHold`, `kit.orderedMove`,
  `kit.bootRoomTick`), `openmw/files/data/scripts/mp/bootroom.lua` (`step`).
- **What:** a returning character waits for the server's record in a small cabin behind the loading screen (finding 924).
  A respawn, a Follow, an invite or a staff move drops the logout spot from that record (finding 800), because the
  player now goes somewhere else. The waiting room then read "no spot to go to". Three results:
  - The move came in the same update in which the login's restore finished: the room sent the player to the game's default
    start in the same frame. The engine keeps only the last teleport of a frame, so they stood in the wilderness at cell
    0,0 instead of at the respawn point or beside their friend.
  - The move came while home was still being read (up to 12 s, the usual case for a respawn 1.5 s after the login): the
    cabin was announced to the server as the player's place until the move landed. Finding 402 exists to prevent that.
  - The cabin's own door, used behind the loading screen, cancelled the way home (finding 811 ends the hold on a door).
- **Live:** no case; the waiting room is not live yet.
- **Reproduce:** Lua runner, "finding 1241".
- **Who:** anyone who is respawned, follows or accepts an invite within seconds of a login. **Severity:** medium (the
  first is a window of one long frame; the second is common and short; the third needs a key press at a door nobody sees).
- **Fix:** an ordered move is itself the way out of the waiting room: the room does not teleport in that frame, and the
  place is announced on the next frame, when the player stands there. In the waiting room a door no longer ends the hold.
- **Kept:** an invite into that very cabin (a friend stands there) is reached. Finding 811 holds everywhere else.
- **Proof:** Lua runner "finding 1241": 6 of its 11 checks failed before, all pass after. Not played in a browser. Engine
  rebake. OT3-2366.
