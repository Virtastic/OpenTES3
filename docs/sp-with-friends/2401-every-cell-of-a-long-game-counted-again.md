# 2401: at every quest effect of anybody the server counted every cell every character had ever changed

- **Where:** `server/src/phase/facts.ts` `PhaseIndex.reconcile`, `contributionOf`; called by `server.ts` `changeFact` and every two seconds.
- **What the player notices:** short standstills of the whole server, more with each player online and with each hour they have played: nobody moves, no blow lands.
- **Who:** everybody online. **Severity:** high with many players in long games, nothing to notice with a few. The live world's characters are young.
- **Root cause:** which of the characters' own worlds the simulator holds is decided from "who is near" and "is anybody with this world still online". For
  that the server went through all cells of all characters online, after each single change (a kill that counts, a door a quest opens, an NPC sent away) and
  every two seconds. A long game has changed several hundred cells, the retail files allow 1,050. Finding 1030 was the same walk in two other passes; this one was not measured then.

One count, measured alone (no server around it, on a busy laptop, two changes in each cell):

| characters online | changed cells each | every count, before | after | one walks over a border, before | after |
|---|---|---|---|---|---|
| 10 | 1,050 | 9 ms | 0.5 ms | 4 ms | 2 ms |
| 100 | 30 | 6 ms | 9 ms | 4 ms | 5 ms |
| 100 | 200 | 27 ms | 14 ms | 15 ms | 11 ms |
| 100 | 1,050 | 214 ms | 16 ms | 35 ms | 11 ms |
| 256 | 30 | 20 ms | 26 ms | 18 ms | 10 ms |
| 256 | 200 | 123 ms | 36 ms | 35 ms | 28 ms |
| 256 | 1,050 | 560 ms | 79 ms | 47 ms | 24 ms |

  The first count after a start works every cell out anew: 4.6 s for 256 long games, 0.05 s after. For young characters the new way gains nothing.

- **Fix:** the count looks into the cells in sight of each character, and into those of which the simulator holds one of the characters' worlds.
  Nothing else has a say in the answer. The number of changes of the longest game, a figure on the operator's page, is kept and counted again only for whom something changed.
- **Test:** `server/test/farcells2401.test.ts`: 5,000 random steps (people walk, join and leave a party, log in and out, change the world, the server starts again) through the old count and the new one,
  which have to agree on every phase, every cell and every one who waits for a place. Its last run, on the branch it was written on, failed at the second step and at a bound for the looks, both by the
  test's own set-up as far as read; corrected, and not run since. **Not played.**
- **Status:** on ot3-january (OT3-3402, from 7192165a3), tests not run there yet. Server rebuild only. The live build (8093645c) has the fault.
