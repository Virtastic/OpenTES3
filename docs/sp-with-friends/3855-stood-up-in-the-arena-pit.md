# 3855: killed in the Arena Pit, you could stand up in the pit again

- **Where:** `server/src/net/connection.ts` (`settlementOf`, `believedTown`). Plane OT3-3854.
- **What:** the dead come back at the last town building they entered: outside its door, or in the room itself when they
  came in by no door outdoors. The Arena Pit counted as such a room of Vivec.
- **What a player sees:** they Recall into the pit, or are brought to a friend there, and lose a duel. They stand up beside the
  opponent and fall again. After that he stands calm (a death ends the aggro), and the duel does not start again until
  they leave the pit (finding 697).
- **Who:** only whoever reached the pit without a door outdoors since they were last in another town. Who walks there comes
  back outside the door, as before. **Severity:** medium.
- **Reproduce:** s1942 (28 December): three deaths in the pit within 27 seconds, then nothing for three minutes.
- **Fix:** the pit is no place to come back to. The town before it stays, and a pit saved by an earlier version counts as
  none. Any other room of the canton counts as before.
- **Proof:** `server/test/arenareturn3855.test.ts` (2 tests, both failed first). s1942 plays it on the final build.
  Needs a server rebuild.
- **Not covered:** a character with no town, no shrine and no configured respawn point still stands up where they fell.
