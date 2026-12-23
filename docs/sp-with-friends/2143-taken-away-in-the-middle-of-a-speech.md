# 2143: whoever was taken away in the middle of a speech could not move until the page was loaded anew

- **Where:** `openmw/files/data/scripts/mp/controlhold.lua` (`onMoved`), asked from `player.lua` `MP_OrderedMove`. Plane OT3-3261.
- **What the player sees:** Almalexia talks for a minute and a half and nobody can move, as in the original. A friend's Follow card is on the screen and the player presses it, or they
  think they are stuck and type `/stuck`. They stand somewhere else and still cannot move or fight. Only a reload helps.
- **How to reproduce:** in the middle of such a speech press Follow, accept an invite, be moved by the staff, or type `/stuck`.
- **Who:** everybody online. **Severity:** medium: rare, but it looks like a dead game. A reload cures it.
- **Root cause:** the script that took the controls belongs to a place and runs only while the player is there. Seven of the game do it: Almalexia (`Sotha_Alma`),
  Azura at both ends (`AzuraEnd`, `tribEnd`), Hircine twice (`hircine1Script`, `hircine2Script`), the door of the Cavern of the Incarnate, the play in
  Mournhold. Finding [695](695-controls-gone-after-death.md) gives the controls back at a respawn, no other move did.
- **Fix:** a move the server orders gives them back. Not to a body in the death wait (its respawn does it) and not to a character still in creation. The
  scripts that go along with the player (the werewolf's night, the Ring of Hircine) let go by themselves; there the player can walk some
  seconds early, in the dark.
- **What stays:** back in the room the speech goes on where it was, and the player can walk during the rest of it.
- **Proof:** Lua runner, "finding 2143" (failed before). Not played.
- **Needs:** an engine rebake (client Lua). The live build 8093645c has the fault (read).
