# 102: two friends in character creation at once could take the same name

- **Where:** server, `core/accounts.ts` (characterNameTaken, adoptCharacter), `core/playerstate.ts` (the name check on PlayerAppearance), `server.ts` (characterNameRefusal).
- **What:** creation writes no account slot until ChargenComplete (adoptCharacter). The OT3-32 uniqueness check reads only the slots. Two friends who both type "Nerevar" in the census office at the same time both pass, and adoptCharacter writes both slots without checking again. Their characters then share one in-world name, so whispers, trade, staff lookups (characterByName gives no answer) and the front door are ambiguous.
- **Reproduce:** accounts A and B both start a new character. A names it "Nerevar" and is still in creation. B names theirs "Nerevar": accepted. Both finish.
- **Who:** friends who start together (the usual way to start "with friends"). **Severity:** low.
- **Fix (OT3-1558):** the world's characterNameRefusal also refuses a name that another account's live character still in creation has taken (`nameHeldInCreation`, fed from the roster's inChargen players and their cached appearance name). A name refused this way is swapped for the session name and the player is whispered why, the same as any other taken name. The player's own account never clashes. If a player leaves creation unfinished, their name is free again: an unfinished creation leaves nothing behind.
- **Proof:** `server/test/chargen-name-race.test.ts`. Server only, unbaked.
