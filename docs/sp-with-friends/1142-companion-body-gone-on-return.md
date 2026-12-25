# 1142: the body of a companion was gone after a reload

- **Where:** `server/src/phase/followerpack.ts` (`fallen`, `withFallen`, `bury`), `server/src/core/worldstate.ts` (`corpseFor`),
  `openmw/files/data/scripts/mp/objects.lua` (`MP_WorldCellState`).
- **What:** a hired companion or an NPC on an escort dies. What they carried is kept with their player's character (finding 743), with
  everything the player had given them. But no game was told that a body lies there:
  - After a reload, a lost connection or the next visit the body was nowhere, and what was on it could not be reached.
  - It was the same where they had been hired: there they were hidden.
- **Reproduce:** `server/test/companionbody1142.test.ts`.
- **Who:** anyone whose companion or escort dies, alone or with friends. **Severity:** medium (loss of what they carried).
- **Fix:** the place where they fell is kept with the pack. Whoever finds something on that body is told of it when they load the cell: the NPC
  lies there, dead. An emptied body is not laid out again. A stranger sees nothing. At a login the client names the dead once more
  after it has moved the NPC in, because before that it does not know them.
- **Read, not tried:** in the same session the client could also stand such a companion up again. It does that with an actor who is dead on its
  screen but not in the cell's record (OT3-839). The record names them now.
- **Not covered:**
  - Companions who fell on the live build (8093645c) cannot be repaired from the stored data. That build has no pack on the character: what a
    companion was given stayed in the container rows of the cells it stood in, and a row does not say who put a thing there. Another player's
    copy of the same NPC used the same row. Staff steps: `docs/PLAYTEST-OPS.md`. The live log up to 2026-12-22 shows no companion's death.
  - The body of an NPC a quest had moved to another cell (Bolvyn Venim in the Arena, OT3-678): see 1143.
- **Proof:** three tests on a real server, two fail before the fix. Lua runner: the login beside a body fails without the client part. Not played in a
  browser. Server and peer rebuild, engine rebake for the login. OT3-2306. Follows 743 and 1140.
