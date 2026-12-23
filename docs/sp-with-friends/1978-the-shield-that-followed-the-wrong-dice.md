# 1978: an enemy's shield block was the page's own dice, and the real one was silent

- **Where:** `openmw/apps/openmw/mwmechanics/combat.cpp` (`blockMeleeAttack`), `mwmp/puppets.cpp` (`noteBlock`), `actors.lua`, `variants.lua`, `worldstate.ts`.
- **What:** when you struck an enemy with a shield, your page rolled a block on the copy: the shield went up and rang, also for a blow that landed on the simulator. The simulator's own block was kept for players' bodies only (finding 575).
  So a blow that was really stopped had no sound and no picture, for you or for a friend beside you.
- **Who:** everybody who fights somebody with a shield; 324 of the 3,041 people carry one by name, more get one from a list. The game's limits put a block at 10 to 50 percent of the blows that would land from the front. **Severity:** medium.
- **Fix:** a page rolls no block for a body that is hurt elsewhere. The simulator notes everybody's block, and the next report carries the sound (`blk`, one of the engine's three). A block costs fatigue, so there is a report. A block older than 2 s is dropped.
- **Live (8093645c):** the same code, so the same fault.
- **Proof:** Lua runner, checks "finding 1978" (red on the old code; the engine's half is checked by its source only); `actorhitpos.test.ts`; syntax check of both files. Not seen in a running game.
- **Needs:** engine, peer image, server. **Ticket:** OT3-3188.
