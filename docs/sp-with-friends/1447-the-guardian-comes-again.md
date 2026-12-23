# 1447: a cursed thing brought another Dremora Lord each time it changed hands

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`guardianCame`).
- **What the player notices:** you take the cursed pearl from a Daedric shrine, kill the Dremora Lord it brings, and lay the pearl down for your
  friend. The friend picks it up, and another Dremora Lord stands beside them. In the original it comes once.
- **Who:** whoever picks up such a thing from the ground after somebody else, and its owner too after a new login, a chest or a trade. 36 placed
  things carry one of three scripts: 26 in the Daedric shrines (a Dremora Lord), two coins in Ald Sotha (a Dwemer ghost), eight daggers in
  Ibar-Dad (an ancestor ghost). **Severity:** medium: a level 20 enemy out of nowhere, for a stranger in a town as well; and Daedric weapons without end.
- **Root cause:** the script places the guardian on the first pick-up and notes `done` in the thing's own script. A thing on the ground is a new object on
  every other page, with `done` at 0; what travels with it is wear, charge and soul.
- **Fix (OT3-2688):** one that was laid down out of a pack has been picked up before: `done` is set where it is laid down and where it is shown.
  The one on the shrine is a thing of the game files and still brings its guardian.
- **Not done on purpose:** the notes of all other scripts do not travel. A quest book's "I was read" is each character's own (finding 053): the friend who is
  handed it gets their own journal entry.
- **Others that act on being picked up (read):** Moon-and-Star, the Ring of Azura and the Bitter Cup would act again, but the server lets nobody lay them
  down. The Bloodskal sword (the only retail quest item with OnPCAdd) and the quest papers write a journal stage: right for the friend as well.
- **Proof:** Lua runner, "finding 1447": two of four checks fail on the old script. Not played.
- **Needs:** an engine rebake (client Lua).
