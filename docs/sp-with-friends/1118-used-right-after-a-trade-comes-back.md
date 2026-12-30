# 1118: what you used up right after a trade, a letter or a fare was back at the next login

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`identity.records`), with `server/src/core/trade.ts` (`tradeHoldUntil`).
- **What:** you trade, a fight starts, you drink two potions, you log out. At the next login the two potions are there again. The same
  after a letter with something in it, a mail collected, or a fare paid for a party trip.
- **How to reproduce:** complete a trade, use something within 2.5 s, touch nothing else in the pack, log out and in.
- **Who:** anybody. **Severity:** medium: nothing is lost, but things used up are not used up. **Live:** not looked for.
- **Root cause:** for 2.5 s after an engine confirms such a change the server ignores the pack it declares, because that may still
  be the pack from before. The engine declares only when the pack changed, and counted the ignored one as said.
- **Fix (OT3-2389):** 3.5 s after it applied such a change the engine declares its pack once more, changed or not.
- **Second part (OT3-2389), a tab closed within those 3.5 s:** the server numbers what it sends in a session (`TradeApply.seq`), and the engine says with
  its pack which number is in it (`PlayerInventory.applies`), from the moment the things have landed, a quarter of a second later. Such a pack is
  taken at once, so what is used up after that is stored as fast as at any other time. A pack without the number waits as before.
- **Not covered:** something used up in that quarter of a second, with the tab closed in the same quarter.
- **Proof:** seen on a real server with two clients (three potions on the record after two were drunk, and after a relog; a probe that
  is not kept). Lua runner "finding 1118" (failing before).
  Second part: `server/test/usedaftertrade1118.test.ts` and the Lua runner. Written, not run; not played.
- **Ships with:** an engine rebake. The second part: an engine rebake and the server image; either half alone changes nothing.

Found while writing `friendsevening.test.ts`, one evening of three friends at levels 1, 6 and 20 on a real server: friends, party, boat, a guild
order, a fight underground with loot for each, a death, thirty seconds without a connection, gold and a weapon by trade, drop and letter,
the leader leaving for good, and everybody back a day later in another order. After each step the party, journal, pack, place and friends
of all three are compared, and whether they are told of each other. The rest of that evening held. Worth knowing from it: a
friend who has not taken the order is not given it; they are paid for their help (40 gold, 60 for a high-level friend) until they take it.
