# 393: a trade or letter giving one of two copies took the worn one

- **Where:** `openmw/files/data/scripts/mp/global.lua` `MP_TradeApply`.
- **What:** removal walked the pack in order, so if the equipped copy came first, giving one of two
  swords took the one in hand and left the spare in the bag.
- **Reproduce:** wield an iron sword, carry a second, trade one away.
- **Who:** traders and mailers. **Severity:** low.
- **Fix:** unequipped copies are removed first, worn ones last.
- **Proof:** Lua runner "finding 393" (2 checks, failed before the fix). Engine rebake. OT3-1769.

## The wear that went with it (OT3-2288)

- **What:** the engine gave the spare copy and kept the worn one, and the server moved the wear, charge and soul of the
  first stack in its record, which often is the one in hand. So a friend given a whole spare sword got one as broken as
  the giver's own, a charged spare ring arrived empty, and the other way round a broken spare arrived whole. The giver
  kept the right sword on screen while the record had the other one's wear.
- **How to reproduce:** a worn-down sword in hand, a new one of the same kind in the pack; give one away by trade or letter.
- **Who:** anybody who gives away one of two of the same weapon, armour or enchanted item. **Severity:** medium.
- **Root cause:** the record's list of stacks does not say which one is worn.
- **Fix:** the confirm of a trade and a letter name what the giver has on; the server puts those stacks behind the others
  before it hands over from the front. It only chooses among stacks its record holds, so a false claim makes no state. A
  client that names nothing is handled as before.
- **Proof:** `trade-states.test.ts` and `mail.test.ts` (the 393 tests; the two trade ones failing before), the Lua runner
  (4 checks). In a browser: s2082 step 6, passed on `65b8c54f`, 24 December, 10:51 UTC.
- **Ships with:** the server image and an engine rebake.
- **Still open, read only:** when a trade is undone (finding 652: a stack drunk in the moment of the swap), the goods that
  go back are taken from the front of the receiver's stacks, so with one of their own the wear can swap there.
