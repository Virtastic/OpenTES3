# 808: one Recall out of Hircine's maze ended Bloodmoon's main quest

- **Where:** the engine, `mwworld/worldimp.cpp` (`isTeleportingEnabled`), `mwmp/onewayroom.hpp` (new).
- **What:** Hircine's hunt puts the character into the Mortrag Glacier once. A Recall or an Intervention in there worked
  and took them out. No door leads back in, so the hunt stayed open and could not be finished.
- **Cause:** Bloodmoon's script turns teleporting off in the maze once, on the way in. Tribunal's script turns it on
  again every frame, everywhere but in Sotha Sil. With both installed Tribunal's wins. The original game does this too,
  but a player there loads a save.
- **Live:** no case; nobody has got that far. Found by reading the two scripts.
- **Reproduce:** `server/test/onewayroom.test.ts`.
- **Who:** every character on Bloodmoon's main quest who casts Recall, Divine or Almsivi Intervention in the maze, or uses
  such a scroll. **Severity:** high for that player.
- **Fix:** online, teleport spells do not work inside the maze. The player gets the game's own message for it. The ways
  out stay: finish the hunt, `/stuck`, or a death, which comes back at the maze's entry (finding 692).
- **A friend without the hunt** who came by invite cannot use the maze's last gate and cannot Recall now either (Bloodmoon
  meant that for everybody in there). `/stuck` takes them out, and so does a death: they come back in their own town.
- **Kept:** single player, the ice outside the maze, and levitation in it.
- **Proof:** the test failed before and passes after: the rule compiled and run against a model of both scripts, in either
  order and after a relog, and the scripts read from the masters. Syntax gate ok. In a browser: s2036, passed on `65b8c54f`, 24 December. Engine rebake.
  OT3-2173.
