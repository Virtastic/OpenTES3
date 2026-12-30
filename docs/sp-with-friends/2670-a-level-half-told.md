# 2670: a level gained as the page went away was half on the record

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`identity.tick`, the bars and the numbers).
- **What the player notices:** they choose their attributes, press OK, and the page is closed, reloaded or crashes within the next second. They come back
  at the old level with the old attributes, and the health maximum is the new one.
- **Who is affected:** everybody above the first level (at the first, the login works the maximum out anew). **Severity:** low: the choice comes
  again after the next rest; nothing is lost for good.
- **Root cause:** the engine changes the attributes, the level and the maximum in one moment. The page told the maximum with the bars, within a quarter of a
  second, and the rest with the numbers, once a second.
- **Fix (OT3-3647):** another health maximum sends the numbers in the same frame.
- **Proof:** Lua runner "finding 2670" (three checks). Written, not run. Not played.
- **Needs:** an engine rebake (client Lua only). **Related:** 556, 738, 1123, 1124.
