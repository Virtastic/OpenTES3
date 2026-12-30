# 2657: one wind for the whole world

- **Where:** `openmw/apps/openmw/mwphysics/physicssystem.cpp` (`WorldFrameData`), `movementsolver.cpp`.
- **Seen:** not in a run; read.
- **What the original does:** an ash storm, a blight storm and a blizzard push whoever walks: a quarter faster before the wind, a quarter slower against it (`fStromWalkMult` 0.25), people and creatures as
  much as the player. It asks once, for the sky over the player.
- **What happens here:** the simulator moves everybody in the world by the sky over its own idle body, which stands at one spot outdoors, beside whoever came first after a start.
  - With a storm there, people and creatures in every region walk by that wind, in rooms too: a quarter slower one way through the tavern, a quarter faster back.
  - With none there (the usual case, Seyda Neen has no such storms), a storm on Red Mountain slows the player alone. An enemy that is as fast as they are catches them against the wind.
- **Not touched by it:** a player's body on the simulator is stood where the page says, and does not walk.
- **Who:** everybody, alone too; live has it. **Severity:** low.
- **Fix (OT3-3606):** the simulator asks for the wind of each body: none in a room, else by the last weather its region was given (as finding 597 does for the sun and OT3-2669 for torches), and away from Red
  Mountain as seen from where the body stands. The page and single player ask as before. While one weather turns into another the simulator takes the new one from its start, where the page changes over halfway.
- **Proof:** `server/test/stormwind2657.test.ts`: the rule compiled, the wiring read. Run green on 27 December. Not played.
- **Needs:** a new simulator (C++); no change on the page.
