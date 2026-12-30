# 2527: after a dropped line the page was told its own old numbers, and a quest's script jumped

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`reset`, `judgeRecord`, `MP_MemberVarUpdate`), `objects.lua` (the record is handed over whole).
- **Seen:** not in a run; found by reading, beside s2066 (OT3-3506).
- **What the player sees:** in the Ristaag (`BM_BearHunt1`) the line drops for a moment while the hunt is a cell away from the marker that leads it. Back in the marker's cell the script hears again that Rolf and Grerid have
  arrived, skips their next walk and goes on with a later scene. The same can happen with any script of a place that goes on while its player stands in a cell around it.
- **Root cause:** a page files what such a script notes only from the object's own cell. So the server's record can be behind the page. The page takes the first record of each number *in a login* and
  ignores later ones (OT3-153). `quests.reset()` forgets that at every state that is not "joined", so after a redial the same page, whose engine and scripts have run on, takes the record once more. The server
  counts the redial as a new login too and sends everything (b9515586e covers only the way back into the cell while the line is up). 986 and 1158 mended the same for the scripts that run everywhere and for globals.
- **Who:** everybody, alone too, with script classes on (and for the few scripts named to the page with them off). The line has to drop between the script's step and the return to its cell. **Severity:** high for whoever it hits, rare.

## Fix

The page keeps, over the drop, what the server had of each object. When the record comes (with the login's view or the cell's state), it is compared as a whole, once for each object:

- **the same:** nobody else wrote it. The engine keeps its own numbers, and what is new in them is filed.
- **anything else:** somebody wrote it while the line was down: a friend's step, a repair at the login (2126, OT3-3506). The whole record is taken, as before.

It is compared as a whole because a repair writes numbers that belong together, and some of them may be what they were. What this page itself said on the dead line is not somebody else's word. Another journal (staff began the
character anew) and a page that was loaded anew take everything, as before.

## Not covered

- A friend's step wrote one number of the very object while the line was down: then the old ones beside it come back too, as before. The page cannot tell a friend's step from a repair.
- A friend's step wrote the number the server had already: it does not arrive after the drop.
- An object the page left before its slow watch had looked at it: as before.
- The repair of OT3-3506 judges by the server's record. If that is behind only because the script went on unfiled, it sets the script to the beginning of its scene, and the page takes that: a small step back, not a jump ahead.

## Proof

Lua runner, "finding 2527". **Not run yet**, neither with the mend nor without it; the results come on the ticket. Not played.

**Needs:** engine rebake (client Lua). Plane OT3-3508.
