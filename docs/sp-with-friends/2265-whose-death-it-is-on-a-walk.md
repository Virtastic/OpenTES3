# 2265: whose death it is when somebody who walks with a player falls

- **Where:** `server/src/phase/escort.ts` (`onDeath`), `server.ts` (`variantSpared`, `variantGuest`), `core/worldstate.ts` (`variantDeath`),
  `core/killeffects.ts` (`strikersOf`). Ticket OT3-3620.
- **What:** a quest person walks behind one player and falls by another player's blow. The walker had the death for good and the count of it. Whoever struck
  had neither, and the person stood in their world again. Finding 1180 settled this for fights and finding 1009 for whose story it is; a walk was asked neither.
- **Who:** friends. **Severity:** medium. It is rare: the simulator refuses a blow, a shot and a harmful spell on whoever follows a player, unless the
  two players may fight each other (findings 525, 961, 962 and 963). But where it does happen, a quest can end by it.
- **Fix:** the death, the count and the body belong to whoever struck, also when they only went along with the walk, and to those who share the kill. For the
  walker whose story with the person goes on, and for who goes along with them, nobody died: the walk starts again at once, from the place where it stopped, with a new copy.
- **As before:** felled by an enemy or by the walker, it is the walker's death, as in the original. Friends on the same quest share it. Who only goes along and struck no blow has
  the person back at home after leaving (finding 496).
- **What the walker sees:** the person stands still for a moment and then comes along, unhurt. Does the party stand in the world of whoever struck, the person lies there, and is
  beside the walker again when they part (finding 747).
- **A spell** counts as a blow only if the two players may fight each other at that moment: otherwise the simulator lets no harm of it land.
- **Roughly judged:** a blow counts for 30 seconds, and the simulator does not say whose was the last. Strikes a friend in an agreed fight and an enemy kills right after, the
  death is still the friend's.
- **Not mended by this:** a wrong count from before stays. The record does not say by whose hand somebody died.
- **Proof:** `server/test/walkkept1009.test.ts`: the four cases (three red without the mend), the walk goes on, an enemy and the walker themselves, a spell that landed and one that did not, and the simulator's own rule
  (`mwmp/playersides.hpp`) asked with the table this server sends. Not run yet. Not played.
- **Needs:** server (peer image). No engine rebake.
