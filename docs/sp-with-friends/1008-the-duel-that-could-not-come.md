# 1008: somebody killed Venim or Trebonius outside the arena beside you, and your own duel with them could never come

- **Where:** `server/tools/scan-quests.mjs` (`killStages`; table `story-kills.json`), `storyGoesOnWith` in `server/src/core/content-table.ts`,
  `server/src/server.ts` (`keepsForStory`).
- **What:** the duels of Vivec's arena are written by the opponent's own script, and only for a player who stands in the arena: Bolvyn
  Venim (B5_VenimHort 30, HR_Archmaster 50), Trebonius (MG_Guildmaster 50), Varus Vatinius (IL_Grandmaster 10), Garding (HH_BeroSupport 50),
  Rothis Nethan (HR_CowardDisgrace). The server knew that the quest wants the death, not where. A party friend at that very step who
  stood by when he was killed at home shared the death: it wrote nothing for them, and the arena brings nobody who is dead.
  Finding 567 had covered a friend who is a step behind.
- **How to reproduce:** two friends in a party, one at MG_Guildmaster 50, the other sent after Trebonius by MS_Apologies. The second kills
  him in the guild, the first strikes no blow and then goes to the arena.
- **Who:** a party member who strikes no blow. Who kills him outside the arena themselves has the same trouble in the original, and keeps it.
- **Severity:** high: the last step of two guilds and one House, and for Venim a step of the main quest. Rare: it takes a murder, or MS_Apologies.
- **Fix:** a kill row says in which `place` the player must stand (six rows in the retail files). Killed anywhere else, he stays alive for a
  friend at that step. In the arena the duel is shared as before. Garding's death outside is a failure of the quest (200), now marked so: two
  friends on that same quest share it, as finding 1288 has it, a friend on another one does not.
- **Proof:** `questaudit-sides.test.ts` and `watchedduel.test.ts` "finding 1008" (both failed first), `questscan.test.ts` (the place). Not seen on a real peer yet.
- **Ships with:** a peer image build (tables and server). No engine rebake. OT3-2712.
