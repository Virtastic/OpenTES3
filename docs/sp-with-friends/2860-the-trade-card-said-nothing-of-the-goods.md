# 2860: the trade card named the other side's things by record id, and said nothing of their wear, charge, soul or enchantment

- **Where:** `server/src/core/trade.ts` (what both cards are told), `play/index.html` (the card, the question before accepting, the letters),
  `openmw/files/data/scripts/mp/itemwords.lua` (new).
- **What:** the card found the name of an item in the reader's own pack. Whoever did not carry the same thing read `iron_longsword` or
  `misc_soulgem_grand`, and a letter said `Carries: misc_soulgem_grand`. That a blade was nearly broken, a ring empty or a gem without its
  soul was said nowhere: it came out after the trade.
- **How to reproduce:** offer a friend a worn blade of a kind they do not carry.
- **Who:** everybody who trades. **Severity:** high (people agree to something they cannot see).
- **Fix (OT3-3803):** the server says which stacks would go, found exactly as the trade finds them (the copy in hand goes last). The page puts
  the words to them from its own game data, as the game's tooltip writes them: name with the soul, Condition, Uses, Charges, how the
  enchantment is cast and its effects. The giver reads the same lines under their own offer. If what would go is plainly less than what the
  cards show (another soul, more than a tenth less condition or charge), an accept sends both sides back to choosing with the new figures.
- **Proof:** `tradecard2860.test.ts`, one line in `mail.test.ts`, Lua runner (`itemwords.lua`): written, not run. Not played. Live has it (read in `40fbfa0f6`).
- **Ships with:** the server image and the engine image. A page of before sees the names it saw before; a server of before sends no figures.
