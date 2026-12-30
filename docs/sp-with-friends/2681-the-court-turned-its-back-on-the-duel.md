# 2681: Helseth's court walked to the walls for the duel and stood there with its back to it

- **Where:** `openmw/apps/openmw/mwscript/aiextensions.cpp` (`OpFace`), `server/src/core/scriptorders.ts` (no such kind), `openmw/files/data/scripts/mp/scriptorders.lua`.
- **What:** before the duel with Karrod (`TR_Champion`) the script `KarrodMovement` sends the King and five of his court to the walls of the throne room and tells each, when he is there, to
  `Face` the middle. The walk goes to the simulator as an order. `Face` was carried out on the player's page alone, on a copy that does not think for itself, so nobody turned at all.
- **Who:** everybody who fights that duel, alone or with friends. The only script of the three games that says `Face`; no line of dialogue does.
- **Severity:** low, only seen. The duel begins all the same: a turn is none of the packages `GetAiPackageDone` is about, so the arrival of the walk still answers the script.
- **Live:** yes, in 40fbfa0f6, by reading.
- **How to see it:** `TR_Champion` 20, a day later, tell the King you are ready: the six walk to the walls and look at them.
- **Fix:** `Face` on somebody the simulator moves is an order of its own (`face`, with the place). It is not one of the `ai` orders on purpose: those say "not arrived yet", and the script would
  wait for an arrival nobody reports.
- **Proof:** Lua runner, the checks "finding 2681"; `server/test/scriptorders.test.ts`, "finding 2681". Written, not run. Not seen in a running game. s714 plays the duel: it has to begin as before.
- **Needs:** engine rebake, peer image, server. An older server drops the order and nothing else changes. **Ticket:** OT3-3586.
