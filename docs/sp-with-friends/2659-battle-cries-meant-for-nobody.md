# 2659: battle cries that are meant for you are never heard

- **Where:** `openmw/apps/openmw/mwdialogue/filter.cpp`.
- **Seen:** not in a run; read, and counted in the three game files.
- **What the original does:** about 70 of the 490 lines people shout when they attack are chosen by whom they attack: an insult to that race, a word to one who is nearly dead, and the lines of the people of Fort
  Frostmoth and of the Skaal village, which are only for a fight there.
- **What happens here:** in a fight the simulator picks the line and every page plays the one it picked. It asked its own idle body for the race, the health and the place. The game's start script that counts the
  race runs on pages only, so the race is 0 there; that body is never hurt; and it stands in one spot outdoors. So none of these is ever heard, and what is left is the lines anybody would get.
- **Who:** everybody, alone too; live has it. **Severity:** low.
- **Fix (OT3-3618):** on the simulator the player a line asks about is the one this actor fights: their race (counted as the game's script counts it), sex, health and place. A page and single player ask as before.
- **Left as it is:** the cry "Thief!" that bystanders hear is picked with nobody being fought: 6 of its 120 lines ask for the thief's sex and go by the idle body's. The thief hears the right one, from their own page.
- **Proof:** `server/test/battlecry2659.test.ts` (the wiring), run green on 27 December. Not played: it wants a look at one line for a race and one
  for somebody nearly dead (whether the health of a player's body on the simulator follows the player's closely enough for those was not traced).
- **Needs:** a new simulator (C++); no change on the page.
