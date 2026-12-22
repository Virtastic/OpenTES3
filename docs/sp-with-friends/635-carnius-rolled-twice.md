# 635: Raven Rock's report sent the first of two friends to an empty place

- **Where:** `server/src/server.ts` (the party's `applies` rule), `server/tools/scan-quests.mjs`
  (`rolledPlace`), `server/src/core/content-table.ts` (`rolledPlaceScripts`).
- **What:** CO_9, "Race Against the Clock": `ColonyReportTimer` rolls `Carniusloc` (0 to 2) and moves
  Carnius Magius to Brodir Grove, Hirstaang Forest or Isinfier Plains. Constans Atrius then names the
  place the character's own `Carniusloc` says. A friend beside the player is credited with the stage and
  their engine runs the same script, so there were two rolls. Each move was written for both characters.
- **Result:** the last roll moved Carnius for both. The other friend was sent to an empty place two times
  in three, and the quest fails after five game hours or ten minutes.
- **Who:** a party in which both are on CO_9. Alone or with strangers: not affected.
  **Severity:** medium (one quest, but a timed one that ends in failure).
- **Fix:** the scanner marks a script that rolls a global and places somebody by it. In the three retail
  files that is this script alone. Such a move belongs to the character whose script rolled it.
- **Not changed:** while the two stand together a follower sees the leader's world (finding 066), so the
  leader's place is the one where both find Carnius. The friend's own directions hold when they go alone.
- **Proof:** `server/test/bloodmoon-rolledplace.test.ts`: two friends, two rolls (seen failing: A's 1000
  became B's 2000), the unrolled move still shared, and the retail scan. Needs a peer rebuild, which
  regenerates the tables. Not played. Plane OT3-2075.
