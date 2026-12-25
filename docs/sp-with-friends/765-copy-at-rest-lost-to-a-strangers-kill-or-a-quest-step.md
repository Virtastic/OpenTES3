# 765: an NPC a quest had put somewhere was killed for everybody at that stage, and was replaced by a new one in the middle of a fight

- **Where:** `server/src/core/worldstate.ts` (`syncArrivalVariants`, `rekeyRest`, `raiseRest`, `variantDeath`), `server/src/server.ts`
  (`syncPhases`, `changeFact`).
- **What:** an NPC whom a quest moved (Bolvyn Venim into the Arena Pit, Brallion into Fara's Hole in the Wall, Karrod in the throne room)
  is one copy on the sim peer for all characters at that stage, strangers too.
  - **Killed by a stranger.** Whoever killed the copy, the NPC was dead for every one of them who stood there: on their record for good, with
    the kill counted and the quest's things in their pack. Who came for the duel had nobody left to fight.
  - **Replaced in the middle.** Any other effect of a quest in the same cell (somebody shown, hidden or given something) gave the character
    another phase key. Private fights and walks move along with it (findings 682, 683). A copy at rest did not: the simulator took the opponent
    away and stood up a new one at the first spot, whole and calm.
  - **Back to the first spot.** The copy's last seen place (finding 864) was overwritten with the quest's place each time the cell was sent.
- **How to reproduce:** two strangers at `HR_Archmaster` 50 enter the Arena Pit together; one of them kills Venim.
- **Who:** everybody at a stage with a moved NPC while a stranger is at the same stage; the second part also alone.
- **Severity:** high: a duel or an errand is settled by a stranger, and cannot be done again.
- **Fix:**
  - The death is the fighters' and their party's, as with a quest's own spawn (finding 163). The others see the NPC fall. Two seconds later a
    new body stands there for them. No OnDeath, no kill count, no quest things. A death no player fought is everybody's, as before.
  - The body goes along when the key changes: with the one it fights, else with most of those who see it. Who stays behind gets a copy of
    their own.
- **Proof:** `server/test/questmpcopy765.test.ts` (real server, 4 cases, 3 fail without the fix). Server rebuild only. Not run in a browser.
- **Left:** in the arena, the new opponent for the other player is in the mood the simulator last reported. When it had reported none, he is
  calm until that player steps out of the pit and in again (finding 697).
