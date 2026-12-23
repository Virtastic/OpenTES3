# 2263: a person your quest still needs died, no player had fought them, and they were dead for you for good

- **Where:** `server/src/core/killeffects.ts` (`owns`, `unfought`), `server/src/core/content-table.ts` (`storyGoesOnWith`),
  `server/src/core/worldstate.ts` (`actorDeath`: `mates`).
- **What:** a death in the shared world that no player had a part in (a creature, a guard, a fall) belonged to everybody who saw it. For a person a
  quest knows, that is the lasting `dead` fact. So whoever still had to talk to them, and only stood by, had lost the quest. For a friend's kill
  this was mended before ([1180](1180-friend-lost-the-giver-my-quest-killed.md)); for a kill by nobody it was not, and a test held it that way.
  There is no saved game to load here.
- **Who:** everybody in sight, alone or with friends. In the retail data 488 placed people are needed alive at some stage of a quest under way; 349 of them
  were lost for good this way. The other 139 only lay there for a time, and only the count of the dead changes for them.
  **Severity:** high (a quest ends for good), rare by itself.
- **How it was found:** by reading, when the deaths of December were read together. No player has reported it.
- **Fix:** the question of finding 1180 is asked for such a death too: does this player's own story go on with the dead? Then the death is not theirs: no `dead`
  fact, no count, no quest things paid.
  - **Whose quest under way asks for this death has it as before**, count, stage and quest things. That holds also when another quest of theirs still needs the dead alive: the
    death stays. An ending that is there only because somebody died, or a death that fails the quest, is no such wish.
  - Whoever keeps the person does not find their quest things on such a body (a letter, a deed): they would have had a second and a third set. They are to be had from the
    person alive, or once at a kill of one's own. The ordinary gear lies there, as on anybody who comes again.
  - Whoever has no story with the dead (any more) keeps the death, as before.
  - Whoever has not begun with a quest giver yet keeps them too.
  - The person stands up again after the usual two game hours (four real minutes), not after four seconds: whatever killed them may be there still, and they would
    fall again and again, each time with a full pack ([2450](2450-a-friend-killed-the-one-you-must-talk-to.md)). For a stranger who comes later with the
    quest they stand up at once, as before (1470, 1605). A restart in between changes nothing.
  - As at every such rising, whoever stands there without a need of their own keeps seeing the body until they go away. That includes somebody who has not begun with them yet.
- **Left alone:** a private copy (a fight of one's own, somebody walking with you, somebody a quest has put in another place) that dies with no player's blow known: as before, for everybody who
  shares it. A copy put in another place stands up after two seconds, so the same rule would make them fall again and again there. A knockout is as before too.
- **Changed on purpose:** the case "a death nobody fought is still for everybody who saw it" in `sides1180.test.ts` said the opposite; the reason stands beside it.
- **Proof:** `unfought2263.test.ts` on the real server with the retail tables: Caius Cosades (two parties, a restart, a second death), Sjoring Hard-Heart (needed by one guild, wanted dead
  by another, and both in one player), Bugrol (three deaths nobody dealt and one kill of the player's own: one note). Without the mend all of these are red, and the changed case too. Not played in a running game.
- **Needs:** a server (peer image) rebuild; no new table. **Ticket:** OT3-3407 (the rest of that hunt is for January).
