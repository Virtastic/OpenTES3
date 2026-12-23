# 2040: a Dispel ended the player's spells on the simulator and not on their own page

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (Dispel, Cure Poison, Cure Paralyzation), `mwmp/puppets.*` (`noteAvatarMagic`),
  `avatars.lua` (`avatarEffectsTick`), `identity.lua` (`applyPeerEffect`), `server/src/core/playerstate.ts`. **Ticket:** OT3-3228.
- **Who:** whoever meets a Dispel while spells of their own run: 14 people in the game cast one at a distance, 6 by touch, and a friend may cast one to help.
- **How it should be:** the simulator rolls once for each spell and what falls is gone.
- **What went wrong:** the spell went off the body that fights, and the page was told. The page refused: since OT3-820 it takes no effect of the player's
  own off on the simulator's word, because "it is not here" may only mean a fresh body. So the player went on flying on their own screen while the body that
  counts fell, and was pulled back. They thought themselves hidden or shielded and were not. It lasted until the spell's own end.
- **Also:** a friend's Cure Poison or Cure Paralyzation did not take away what a trap had done: the page counts a trap's spell as the player's own.
- **Fix:** the engine on the simulator says which spell a Dispel or a cure took off, and that one goes on the page as well. One that is merely missing stays, as before.
  Cast again before the page is told (once a second), the new one stays.
- **Stays:** a spell cast again so late that the simulator has not heard of it yet when it tells the page (up to half a second and the line) goes off on
  both sides and has to be cast once more. And a cure that takes one effect out of a spell with several is not told; the page shows that effect to the end of the spell.
- **Proof:** Lua runner ("finding 2040", both sides), `server/test/worldeffects.test.ts` (on the wire), `ownbar1786.test.ts` (the engine asks). Not played.
- **Needs:** engine rebake, peer rebuild, server.
