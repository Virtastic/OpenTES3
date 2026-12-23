# 1881: a companion stayed below when its leader climbed through a hatch

- **Where:** `openmw/files/data/scripts/mp/player.lua` (what counts as a jump), `global.lua` `MP_PlayerCellChange` (the carry).
- **What:** 36 load doors of the retail game are hatches and ladders that lead on in the same room, 127 to 505 units from the door
  (counted in the ESMs: the Balmora fighters' guild, houses in Pelagiad, Andre Maul's tower, Tel Vos, Hlaalu General Goods and
  Saren Manor in Vivec, Buckmoth's prison). The player climbs, and the companion, escort or summoned creature stays on the other
  floor. No path leads up, so it stands there until the player comes back; whoever leaves by another way has lost it.
- **Why:** the page tells the server of a move inside one cell only from 256 units on, and the simulator takes a shorter one for
  walking. The player's body is put where the page says, so nobody saw anything wrong with the player.
- **Who:** anybody with a companion, alone or not, when the climb is shorter than 256 units. **Severity:** medium. Live build: has it.
- **Fix (OT3-3010):** the engine already notes a teleport that leaves followers behind (Recall, finding 025). It now notes the ones that
  bring them too. The page then announces the move however short, marked `door`, and the simulator carries the followers as at any door.
- **Proof:** Lua runner, "finding 1881"; `hatch1881.test.ts` (the simulator is told). The engine part passed the syntax check. Not played.
- **Needs:** engine rebake, server image. Either half alone changes nothing.
