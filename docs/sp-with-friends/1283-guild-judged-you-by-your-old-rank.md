# 1283: a guild's members and its rivals judged you by the rank you had before

- **Where:** `server/src/core/quests.ts` (`faction`, `creditStanding`), `server/src/server.ts` (`standingMoved`).
- **What the player sees:** just after joining, a promotion or an expulsion, the people around still take them for what
  they were: a rival who should now dislike them does not, a new guild brother who should be friendlier is not. It
  lasts until something in the pack, a skill or the level changes, which is often seconds, sometimes a whole visit.
- **Who:** every player with a changed rank. **Severity:** low. Found by reading; no player has reported it.
- **Root cause:** the simulator runs the people, and judges by the ranks on its own copy of the player. That copy was
  refreshed for the pack, stats and spells, and never for a change of standing.
- **Fix:** a change of rank or of good standing, the player's own or by party credit, refreshes the copy at once. A change of
  reputation alone does not.
- **Proof:** `avataritemstates.test.ts`, `finding 1283` (times out without the fix). The people's reaction in the game was not
  played.
- **Needs:** a server rebuild. Plane OT3-2465.
