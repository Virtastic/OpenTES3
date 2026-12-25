# 1696: the second item with an enchantment a friend had made first was refused after a new connection

- **Where:** `server/src/persist/recordstore.ts` (which made things count as equal), `m7.ts` `recordCreate`.
- **What:** an enchantment equal to one somebody else had made was given that one's id. An item may only name an enchantment
  its maker owns or has been sent, and "has been sent" is remembered for one connection. The page keeps the id longer.
- **Result:** the same enchantment put on another item after a dropped line: the item was refused and gone at the next login,
  with the gem and the gold.
- **How to reproduce:** two players put "Fire 5 to 10, on strike" on something with the same gem; the second sells theirs, loses
  the connection for a moment and enchants another.
- **Who:** friends who enchant alike. **Severity:** low (rare, but the item is lost). Live build: has it.
- **Fix (OT3-2845):** like a made spell (1691) an enchantment is equal only to one of the same account.
- **Proof:** `longname1695.test.ts` "finding 1696", fails before. Server only. Two friends' equal potions still stack.
