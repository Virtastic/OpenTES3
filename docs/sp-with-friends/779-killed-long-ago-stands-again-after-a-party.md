# 779: whom you had killed stayed standing on your screen after a party

- **Where:** `server/src/core/worldstate.ts` (`pushViewShift`).
- **What:** you killed an NPC some time ago. A friend who has not is fighting him, or has him walking along; you join them and see him, which is
  right. When you leave the party he stayed on your screen, though he is dead in your game, until you loaded the cell again. The same the other way
  round: you fight him and join a friend who killed him before. And one you have only just killed, while another opponent of the same fight still
  stood, was on his feet again on your screen when you had joined and left a friend in whose game he is gone.
- **How to reproduce:** B kills an NPC, more than six hours pass (his body is no longer kept). A strikes him, B is in A's party and leaves it.
- **Who:** friends at different steps of a quest. **Severity:** medium (a figure that cannot be talked to or fought; a reload mends it).
- **Root cause:** from "in a fight" to "dead" nothing is sent, because the copy has just died on that screen (OT3-269). A change of party goes from one
  character's record to another's by the same rule, and there he stood alive. While his body is kept the whole cell is sent, and that was right.
  A death that waits for the end of the fight (finding 771) is still filed as a fight, and read as one who stands.
- **Fix:** on a change of world the fight of the world that is left does not count as a death seen, and with a death that waits in
  the world that is entered the whole cell is sent, with him dead.
- **Proof:** `server/test/questmpleft779.test.ts` (real server, 3 cases, all failed before the fix); found by `questmpmix.test.ts`, seeds 803
  and 858.
  Server rebuild only. Not run in a browser.
