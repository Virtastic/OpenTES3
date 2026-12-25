# 2361: the hundred and first thing laid down in one place threw away the first, however precious

- **Where:** `server/src/core/worldstate.ts` (`expireLitter`).
- **What:** a place keeps a hundred things that one player has laid down (five hundred for everybody together). Past that the oldest went. Whoever uses the
  floor of a house as a store lays the good things down first: a heap of bottles later cost them the sword. The line in the chat comes after the loss.
- **In the original** everything stays where it is laid down.
- **How to reproduce:** drop a glass claymore and then a hundred bottles in the same room: the claymore is gone.
- **Who:** collectors, in any place that is not a stronghold. **Severity:** medium (rare; own things lost for good). No case in the live log of 13 days ([653](653-full-cell-dropped-the-oldest.md)).
- **Fix:** the caps stay. Of a player's things the cheapest goes first (a heap counts as a whole), the oldest of those that are worth the same. Keys, quest things,
  things there is one of and whatever has no price or is worth nothing to a trader (letters, notes) go last. The same order holds when a full place takes from whoever has the most there.
- **Not changed:** the line still says "your oldest drop here". Its text is part of the game files on the page, which are closed for this release.
- **Proof:** `server/test/litterfair.test.ts`, last case (red before); `objecttake.test.ts` (the caps). Not played in a browser.
- **Ships with:** a server rebuild only. **Ticket:** OT3-3335.
