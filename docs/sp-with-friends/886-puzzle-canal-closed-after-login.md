# 886: the Puzzle Canal was closed again at the next login

- **Where:** Vivec, Puzzle Canal, Center (the Temple's pilgrimage); `server/tools/scan-quests.mjs`. Plane OT3-2335.
- **What:** the way opens when you let yourself drown there: script `puzzlecanal` shows two bridges and takes the glow,
  the force field and its own stairs away, once. With `[sharing] scriptClasses` on (the production setting) it runs on
  the client of whoever drowned, and its progress is kept for that character. The sim peer holds the room, and none of
  the five objects was in the quest tables, so the server refused each change (`world.enabled_peer_only`).
- **What the player sees:** it works while they stay. After a relog the force field is back, and the script, at its last
  state, never takes it away again: the shrine cannot be reached.
- **Evidence:** read in the code while checking scenario s1420, and shown by the tests. Not seen in play.
- **Who:** anybody who logs out between the drowning and the shrine. **Severity:** high for them, the pilgrimage stops.
- **Fix:** what a client-run script opens once for its player is that character's own: a script that hides and later shows
  a named object, and takes its own object away for good. On the retail masters that is this script alone: five
  objects, no other row of the tables moves. Committed as dbd1c07ba under OT3-1052.
- **Proof:** `server/test/questscan.test.ts` (a small world of the same shape; a steam jet that comes and goes stays as it
  was) and `server/test/s1420plan.test.ts` (the five rows on the retail masters). Scenario s1420, with a relog by both
  players, has not run in a browser yet. Needs a peer image build, for the tables.
