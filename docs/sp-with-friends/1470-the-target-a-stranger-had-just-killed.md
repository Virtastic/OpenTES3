# 1470: a stranger had just killed the one your quest sent you to, and you found a corpse

- **Where:** `server/src/core/worldstate.ts` (`liveDeaths`, `sweepDueResets`).
- **What:** a target that attacks on sight (AI Fight 80 and up) dies in the shared world. For whoever came next with the quest it lay
  there for two game hours, four real minutes. One with the Respawn flag (the High Fane's Ordinators, some sleepers) lay there for up to
  72 game hours. Nothing told the player that waiting helps.
- **Who:** every player on a writ, a guild contract, a House errand or the main quest (Zallay Subaddamael, Calvario, the
  corprus stalkers) while others roam the same caves. **Severity:** high: a stranger blocks a quest, for minutes or for hours.
- **How it was found:** the coordinator's question after a stop at `ms_trerayna_bounty`. That stop itself was the test runner's fault.
- **Reproduce:** `strangerkills1470.test.ts`: all 351 victims (381 bodies) that quests ask for and that stand in the retail data are killed by
  somebody without a quest; then somebody on the quest comes 5 s, 1 min and 5 min later. Before: after 5 s 93 bodies (83 victims) lay
  dead for them. The other victims die in private fights and were never touched.
- **Fix:** the shared actor stands up, on the 2 s pass and at the earliest 4 s after the death, when somebody is there whose own quest
  still needs that death.
  - **Who needs it:** their own journal stands in the quest, at or past the stage that asks for the death and below the one it leads to, and
    they have not killed as many as it asks for (`story-kills.json` now says how many, `n`, where it is more than one).
  - **The killers** keep their `dead` fact, their credit, the body and what is left on it (`forkCorpses`, findings 069 and 780).
  - **Whoever else stands there** keeps seeing the body, and the risen one leaves them alone. That lasts until they leave
    (`lendDeath`, as finding 1180). A friend in the holder's party is not among them: they fight beside the holder.
  - **No copies:** it is the one shared actor that rises, however many come. One row of loot per body is kept, for 64 characters at most.
- **Left alone:** victims whose death itself begins the quest (82 of the table's names): nobody can come with that quest. The Dreugh
  Warlord of Koal Cave, whose kill pays an item and has no stage. An actor a script places.
- **Since finding 1720** the body is laid down in one step for both cases (the early rise and the four minutes): without the quest items that are
  paid, with the arrows in it, and at the spot where he fell also after a restart.
- **Proof:** `strangerkills1470.test.ts` (three rounds, 381 of 381 alive for the holder and their own kill counted);
  `wantedrise1470.test.ts` (killer, bystander, two holders, a party, the holder's own party as killers, a respawner, twenty holders in a row,
  a death scene of finding 1430). Not played in a browser yet: scenario s2186.
- **Needs:** a server (peer image) rebuild; the tables are made in the same build. **Ticket:** OT3-2682.
