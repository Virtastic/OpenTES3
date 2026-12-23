# 1795: can a stranger kill somebody a quest sent into the Arena pit?

- **Where:** `server/src/plugins/builtin/pvp.ts` (`onPlayerHit`), `server/src/core/pvp-consent.ts`.
- **Question:** quests send a player into the pit to fight Bolvyn Venim, Trebonius, Vatinius, Garding, or Rothis Nethan and Brethas
  Deras. To the server, standing in the pit is consent to be struck by other players. Can a stranger walk in and spoil the duel?
- **Answer:** not with the settings we ship. `[rules] pvp = false` is asked before the rule about the pit, so nobody there can hurt
  another player unless both have accepted a duel. With `pvp = true` anybody in the pit may be struck, by anybody but their party.
- **What was wrong:** only the notes for operators (`docs/PLAYTEST-OPS.md`, row 7), which called the pit PvP without that condition.
- **If player fights are ever switched on:** the pit then needs a rule of its own for a quest's opponent. The server knows who a
  character's quests have moved there (`MovedIndex.into`, `server/src/phase/relocate.ts`).
- **Proof:** `server/test/arenapit1795.test.ts`, on the real server with a scripted simulator: both settings. Not played.
- **So that nobody has to remember:** the config check prints `[rules] pvp` and warns when it is on (`server/src/configcheck.ts`,
  `configcheck.test.ts`); the release plan has a line for the live files.
- **Needs:** server rebuild for the warning only. OT3-2958.
