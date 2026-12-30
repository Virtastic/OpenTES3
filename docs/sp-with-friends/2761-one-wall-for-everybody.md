# 2761: a riddle solved once was solved for everybody, and a restart shut the way behind whoever was past it

- **Where:** Nchuleftingth, Test of Pattern (the Mages Guild's errand to Anes Vendu goes through it). Retail script `nchulfetingthRight` on the right one of three cranks; `server/tools/scan-quests.mjs`, `server/src/core/content-table.ts`, `worldstate.ts`.
- **The place:** the right crank moves one wall for good. Behind the wall are the Lower Levels, and their only door leads back to this wall. The crank is in front of it.
- **What a player sees now, with script classes on:** the crank runs on the simulator.
  - **The riddle is gone for everybody.** At the second visit of anybody the script hides the wall, and the server keeps that as the world's state for good. Whoever comes later walks through and has nothing to solve.
    That is what [OT3-943](../DECISIONS-V2.md) rules out for the water levers, and the levers of the Clockwork City are each player's own as well ([178](178-sotha-lever-doors-peer-only.md)).
  - **Before that second visit a restart shuts people in.** The wall's new place is not kept over a restart of the simulator. Whoever is in the Lower Levels then comes back to a shut wall with no crank on their side. `/stuck`, a spell or a scroll of
    Intervention, a Recall, or anybody at the crank gets them out.
- **Correction of [819](819-nchuleftingth-crank-stuck-wall-shut.md):** it said that there is a way out on both sides of the wall. There is not. It also stopped keeping the crank's "done", which is what had opened the way after one more change of rooms.
- **How often:** the first half meets every player after the first few. The second needs a restart in the short time before the second visit of that room. **Severity:** medium. The live game has both, and both can be undone in play.
- **Fix (server and tables):**
  - A script that moves something out of the way, hides it at the next visit and never shows it again is the player's own (`movesAway`, class `client`). In the three files that is this one script.
  - Its "done" is kept for the character again, and the server hides the wall for whoever has it, at every login, as it does for the Heart ([887](887-hidden-once-stands-again-after-relog.md)).
  - Whoever stands beyond the wall when the room is sent finds it open: those who followed a friend there, and those who were inside when this comes.
  - The world's "hidden for everybody" of older worlds is dropped. For the simulator the wall is always away, also after a reset of the room, so a companion walks through behind its player. Nobody lives in that room.
- **What changes for friends:** each turns the crank for themselves, as at every lever of the Clockwork City. A friend can be seen walking through a wall that stands on one's own screen.
- **Proof:** read, from the retail script, the doors of the rooms and the server's code. `ownwall2761.test.ts` (turned and half turned, a restart, a stranger, beyond the wall, an old world, the simulator, a reset of the room, the scanner on the retail files) and
  `menuwaits.test.ts`: written, not run. Scenario s2463 with its plan test: written, not run. **Not played.**
- **Needs:** a peer rebuild (server and tables). No engine rebake. OT3-3699.
