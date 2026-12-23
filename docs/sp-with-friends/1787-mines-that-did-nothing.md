# 1787: the mines of the Forgotten Sewer did nothing

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (`claimHarm`), `mwmp/puppets.cpp` (`claimOwnLoss`); `identity.lua` (`snapActive`).
  **Ticket:** OT3-3102.
- **Who:** everybody who walks through the Forgotten Sewer under Old Mournhold (Tribunal's main quest), alone or with friends. The live build has it.
- **How it should be:** 11 proximity mines there burn, freeze, poison or shock whoever comes within 300 units, for 50 to 200 points; three more throw a
  bolt for 20 points and a fire of 5 seconds. Sneaking past them is the point of the room.
- **What went wrong:** the mine's script runs on the player's own page, and so does its spell. The page tells the simulator which effects are on the
  player, twice a second. These spells have a duration of 0: all at once, and gone in the next frame. The page saw one in about thirty. The next
  report put the bar back: a red flash, and nothing lost. When the blow was more than the player's health, the page laid them down dead, the server
  refused that death (`death_unconfirmed`), and they stood up again. Traps on doors and chests all last a second or more and were not affected (006).
- **Fix:** harm without a duration that meets the player on their own page is claimed at once, the way a script's own damage is (`hp.script`, OT3-622): the
  simulator takes it off the body, and a deadly one kills there. Resistance and reflection have been rolled on the page by then.
- **Not twice:** the page no longer lists such an effect when it does see it. Enemies' spells of this kind (Hand of Dagoth, Dire Shockball) are the
  simulator's and are not claimed. Four rings of light in Bloodmoon (1 point each) burst on both engines and count once, on the simulator.
- **Also mended:** a script's loss that left between 0 and 1 point of health was shown as health and was dead on the page alone.
- **Stays:** a mine's blast does not reach a companion or a friend beside the player. A friend's own page sets it off for them; a companion is spared.
- **Proof:** `server/test/ownbar1786.test.ts` and the Lua runner (block "finding 1787"); both failed before. The spells and places were counted in the retail
  files. Not seen in a game.
- **Needs:** engine rebake. The server has the claim already.
