# 1844: a body that a script keeps lying there was full again after two weeks

- **Where:** `server/src/core/worldstate.ts` (`bodyWaits`, `bodyAged`, `bodyRow`), `server/src/persist/cellstore.ts` (`forkCorpses[].script`).
- **What:** the body of somebody whom a quest's script brings in (the corprus stalker Danar, the aspects of Hircine) lies there at every visit of
  their killer. The record of what the killer had taken out of it was thrown away after 14 days, and the body stayed. Whoever opened it
  then was given the pack of the one who stands there for the next player: Danar's ring a second time.
- **How to reproduce:** kill him, empty the body, come back after 15 days, open it.
- **Who:** everybody who comes back to such a place. **Severity:** medium (rare; a second one-of-a-kind thing or key).
- **Live:** not this way. The build of 2026-12-09 does not give the killer a copy of such a body at all (findings 780 and 1842; the test's first take is refused there).
- **Fix:** the record stays as long as the body does. After 14 days only what there is one of is still in it. The record says itself that a script
  keeps the body (`script`), because the facts of a player who is away are not in memory.
- **What it costs in the database:** one record for each such enemy a character has killed, so it is bounded by the game and not by time. Measured after 16 days: 46 emptied
  bodies of four people, 14 KB, about 300 bytes each. The retail files have 442 such enemies: at most about 130 KB for a character who killed
  them all, 27 MB for 200 such characters. The record goes with the character.
- **Proof:** `server/test/phasecopyloot.test.ts` and `server/test/bossbody1720.test.ts`, one case each, both fail on the code before.
  `server/test/dungeontwice1844.test.ts` plays a dungeon that is cleared twice on the real server with the retail tables:
  99 enemies, 39 chests, 160 kinds of thing,
  three friends and a stranger, days 1, 2 and 16. The code before: 24 things missing for somebody, 18 there twice. Now: 0 and 0. Server rebuild. In a running game: s1989's VERDICT 1844 (a searched body
  is still searched after a page reload; it cannot show the two weeks), not run yet.
- **Ticket:** OT3-3098.
