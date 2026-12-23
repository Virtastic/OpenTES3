# 2061: The words and the sound of a critical blow followed the page's own dice, not the blow that landed

- **Where:** `openmw/apps/openmw/mwclass/npc.cpp` (`Npc::hit`), `openmw/apps/openmw/mwmechanics/combat.cpp` (`projectileHit`).
- **What:** a blow on somebody who has not seen you does four times the damage, and the original says so with a line of text and a sound. The blow that counts is rolled on the simulator; your page swings along for the picture and rolls its own
  dice. The text and the sound came from the page's dice: they came for a blow that had missed, and they were absent when a real critical blow landed.
- **Who:** whoever strikes or shoots from hiding, alone too. **Severity:** medium: the damage was right, the message about it was not.
- **Live:** the same code is in the live build (8093645c), by reading.
- **Fix:** the simulator notes a critical blow and says it with its verdict on that blow (`AvatarBlow`, then `SelfBlow`, field `crit`: 1 the text, 2 the sound, 3 both). The page is silent for its own roll on every body that is hurt elsewhere (also in the first second, before its copy is marked as one), and gives the text and the sound
  when the verdict comes. An arrow has the sound alone, as in the original.
- **What stays:** text and sound come later than the swing by the time to the server and back. On a server that limits verdicts (10 a second for one player) a verdict above that is not told.
- **Proof:** `server/test/avatarblow.test.ts`, "finding 2061"; Lua runner, the checks "finding 2061" (two of behaviour, one that reads the C++). The C++ is only syntax-checked. Not seen in a running game.
- **Needs:** engine rebake, peer image, server. **Ticket:** OT3-3151.
