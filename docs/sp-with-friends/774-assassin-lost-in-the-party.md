# 774: join a friend's party while an assassin stands before you, and it could not be fought any more

- **Where:** `server/src/core/worldstate.ts` (`spawnShown`, `syncPets`, `reconcileOwnTags`, `restoreOwedSpawns`).
- **What:** an actor a character's script places beside them (the Dark Brotherhood's assassins, a rest ambush, the hunters of a quest, a
  target like Ranes Ienith) is private to the world they saw at that moment. When a party was joined or left with one standing there:
  - the character it was sent for joined a friend: it stayed on their screen, but it did not meet them on the sim peer any more
    and the server refused what they did to it; the friend saw nobody;
  - a friend joined the character it was sent for: they saw nobody, and were not met by it, until they came back to the cell;
  - a friend left: it stayed on their screen as a figure nobody could touch;
  - a target a quest still needs dead could be placed a second time, in the leader's world.
- **How to reproduce:** sleep until the assassin comes, accept a party invitation before it is dead.
- **Who:** parties. **Severity:** high: an attacker one can neither fight nor get rid of.
- **Root cause:** only a pet followed its owner into the world they see (finding 744). For everything else the world was fixed when it was
  placed, and nobody was told when a viewer's world changed.
- **Fix:** whatever a character's script placed goes with that character, as a pet does: they always see it, and so does whoever shares
  the world they stand in. Joining shows it to the friend (as a body when it is dead), leaving takes it away again. It also stays in the
  world it was placed in, as before (finding 704).
- **Proof:** `server/test/questmpspawn774.test.ts` (real server, 4 cases; the first two failed before the fix; the dead body's case was put
  right in its own bookkeeping and not seen to fail for this reason; the third passed before as well). Server rebuild only. Not run in a
  browser.
