# 783: a key lifted from somebody's pocket was gone for every other character

**Where:** `server/src/core/worldstate.ts` (`containerOp`, `keptItems`), `server/tools/quest-items.mjs` (`keyItems`).
Plane OT3-2109.

**What a player sees.** They pick Baren Alen's pocket for the key to the Hlaalu vaults, and it is not there: somebody
else took it first. It comes back after three game days, about two and a half hours of play.

**Who is affected:** everyone after the first thief. In the retail files 111 keys are carried by somebody and are not on
the quest item list. Medium: the locks can be picked or opened by magic, except the few with no pick level.

**Cause.** A living NPC's pocket is one row shared by all characters. Only the items on the quest item list stay in it
when they are taken, and a key is on that list only when a line of dialogue asks for it.

**Fix.** The tables now also list the keys of placed locks that a placed actor carries. Such a key stays in the pocket
for the next character, and each character can lift it once, as with a quest item. Unlike a quest item it is not bound:
it can still be dropped, traded and stored. Anything else in a pocket is still first come, first served, and comes back
after the three days.

**Proof.** `server/test/pocketkey.test.ts` (three thieves; a dropped key), the first of which failed before;
"finding 783" in `server/test/questitems.test.ts` for the list. Not played in a harness.

**Needs:** a peer (tier2) rebuild: server and tables.
