# 3854: the same potion or item made by two players was two different things

**Where:** `server/src/persist/recordstore.ts` (`contentKey`). Plane OT3-3853.

**What a player sees.** You and a friend brew the same potion, with the same strength, weight and price. They do not stack:
the pack shows two lines that read alike.

**Who is affected:** everybody who trades potions or made items with friends. Medium. Nothing is lost.

**Cause.** Two players who make the same thing are meant to share one record. The server compared the text of the record, and a
browser lists the fields in the order its Lua happens to have. The same content in another order counted as another thing.
Found by reading after s2053 failed on 28 December (two identical cuirasses, two records); the two texts of that run were not kept.

**Fix.** The fields are put in one order before the comparison, for new records and for those already stored. A list, such as
the effects of a potion, keeps its order. Made spells and enchantments stay their maker's own (1691, 1696). Records that exist
twice today stay two; the next equal one joins one of them.

**Proof.** `server/test/recordorder3854.test.ts` (red before the fix). s2053 is to be played on the final build.

**Needs** a server image.
