# 2557: the party parted, and whoever the quest had set down or switched on stood calm

- **Where:** `server/src/core/calledout.ts` (`parted`), `server/src/core/worldstate.ts` (`bodyFor`). The half of finding [2554](2554-the-party-parted-and-he-stood-calm.md) that was left open.
- **What the player sees:** you fight Karrod, Hroldar, Seler or Heart-Fang beside a friend, and you leave the party or are thrown out. The one you fought stays with the friend; another one stands before you, whole and calm, and nobody sets him on you. The same when the leader walks in, whose story has nobody there, and leaves again.
- **Cause:** a quest's `StartCombat Player` is said once. Somebody the quest itself set down or switched on has no private fight that could end: he is one body for everybody at that stage. When the party parts he goes along with the one he is fighting at that moment (finding [765](765-copy-at-rest-lost-to-a-strangers-kill-or-a-quest-step.md)); everybody else sees another body.
- **Who:** a player in a party whose quest has set somebody on them; a review counts 96 of 318 such opponents. **Severity:** medium, rare. Read in the code, seen by nobody.
- **Fix (OT3-3479):** the server looks every two seconds which body of him the player sees. When it is another one than before, or he is there again after an absence, and the old one fought, the order is given again as after a return (some four seconds later). The rest is as in 2554:
  - if a spell had calmed him before the party parted, he stays calm;
  - if he already goes for the player, nothing is said;
  - whoever has just fallen has to walk up to him;
  - while nobody stands there in the world they see, it waits. Before, five tries were made in some ten seconds, and then none any more.
- **Stays:** the rare cases listed in 2554.
- **Review (same ticket):** whoever a spell had calmed stays calm at the second change of body too, when nobody has said a word about the body in between.
  While the simulator is still making the copy a player will see (up to two seconds), the quest has set him on them all the same: a blow in that time was an assault again (2556).
- **Proof:** `server/test/questrest2557.test.ts`, not run yet, not played. No switch: it is the original's fight going on. **Needs:** server only (peer image).
