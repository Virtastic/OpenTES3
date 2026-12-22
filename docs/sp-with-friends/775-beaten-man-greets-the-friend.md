# 775: an NPC beaten in a private fight also gave its greeting to a friend who had not struck a blow

- **Where:** `server/src/core/quests.ts` (`tellGreeting`, `worldChanged`, `settleGreetings`), `server/src/core/greetowners.ts` (`rename`).
- **What:** some NPCs speak up when they are beaten (Dandras Vules on his deathbed, Karrod when he yields), and that greeting writes the
  quest. OT3-715 keeps it for those who fought: everybody else's game is told that it is not theirs. In a private fight (every fight with a
  story NPC) that did not work for the friends in the party:
  - the message named the private copy, which only the sim peer has; a player's game looked for it and did nothing;
  - who joined in the middle of the fight was told nothing, nor was who came after the quest had moved on during the fight;
  - who left the party was not told that the NPC who stands there for them now is their own. On the client a hold never ends by itself, and with
    it the NPC's own script stands still.
- **Who:** parties. **Severity:** medium: a greeting and a journal stage a friend did not earn.
- **Fix:** the message names the NPC only. A change of party tells the fights of the world they see now and ends the holds of the one they left; a hold
  also ends when the fight does. The record of who fought goes along when the copy gets another key (as finding 770 did for talks).
- **Now different:** the hold takes effect in private fights for the first time. A friend who only watches gets the stage by party credit,
  or not at all where the credit rules say so, and no longer by the greeting.
- **Proof:** `server/test/questmpgreet775.test.ts` (real server, 3 cases, all failed before the fix), `forcedgreeting.test.ts`. That a player's game
  ignores a message with a copy's key was read in `actors.lua` (`actorOf`), not run. Server rebuild only.
