# 1695: an item, potion or spell with a very long name was refused, and lost with its cost

- **Where:** `server/src/core/m7.ts` `recordCreate`, `recordschema.ts` `MAX_NAME`.
- **What:** the name boxes of the enchanting, spellmaking and alchemy windows take up to 2,048 characters (the original
  took 31). The server keeps 128 and refused anything longer as a bad field.
- **Result:** the thing was made and used until the player left, and was gone at the next login: the item, the soul gem and
  the gold.
- **How to reproduce:** enchant a ring and give it a sentence of 130 characters as its name; log out and in.
- **Who:** players who write a story into a name. **Severity:** low (rare, but the item is lost). Live build: has it.
- **Fix (OT3-2844):** a longer name is cut at 128, never through the middle of a character.
- **Proof:** `longname1695.test.ts`, fails before. Server only.
