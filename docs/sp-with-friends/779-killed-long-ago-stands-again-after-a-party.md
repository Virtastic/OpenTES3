# 779: whom you had killed stayed standing on your screen after a party

- **Where:** `server/src/core/worldstate.ts` (`pushViewShift`).
- **What:** you killed an NPC some time ago. A friend who has not is fighting him, or has him walking along; you join them and see him, which is
  right. When you leave the party he stayed on your screen, though he is dead in your game, until you loaded the cell again. The same the other way
  round: you fight him and join a friend who killed him before.
- **How to reproduce:** B kills an NPC, more than six hours pass (his body is no longer kept). A strikes him, B is in A's party and leaves it.
- **Who:** friends at different steps of a quest. **Severity:** medium (a figure that cannot be talked to or fought; a reload mends it).
- **Root cause:** from "in a fight" to "dead" nothing is sent, because the copy has just died on that screen (OT3-269). A change of party goes from one
  character's record to another's by the same rule, and there he stood alive. While his body is kept the whole cell is sent, and that was right.
- **Fix:** on a change of world the fight of the world that is left does not count as a death seen.
- **Proof:** `server/test/questmpleft779.test.ts` (real server, 2 cases, both failed before the fix); found by `questmpmix.test.ts`, seed 803.
  Server rebuild only. Not run in a browser.
