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
- **Second half, the bridges** (found in the script class audit, 2026-12-22): who had solved it and later walked in on a new
  page found both bridges gone. The script begins again there, at state 0, before the server has said anything, and hides
  them; that was taken as the character's own fact, and the finished script never shows them again. With script classes off
  the same, until they drown once more. Read in the code and shown by the test, not seen in play.
- **Fix of the second half:** the tables now say what such a script shows once and what it takes away for good
  (`analysis.wayOpened`). A character for whom all of the latter is hidden has opened the way: that script's Disable of the
  former is not taken any more, and their page is told to show it again (`phase.way_kept`). Whoever carries the wrong fact
  already is put right when the server next sends them the room (`phase.way_restored`). It goes by the character's facts, so it
  holds with script classes on and off. That the script gets its own saved state back before the first frame is finding 1390.
- **Proof:** `server/test/questscan.test.ts` (a small world of the same shape; a steam jet that comes and goes stays as it
  was) and `server/test/s1420plan.test.ts` (the five rows on the retail masters). The second half:
  `server/test/canalway886.test.ts` (both settings; fails with the guard taken out). Scenario s1420, with a relog inside the
  room and one outside it, has not run in a browser yet. Needs a peer image build, for the server and the tables.
