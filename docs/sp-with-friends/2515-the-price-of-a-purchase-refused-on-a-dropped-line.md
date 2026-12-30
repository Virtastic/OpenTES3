# 2515: a purchase the merchant refused as the line dropped still cost its price

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`barterHeard`, `reset`), `global.lua` (the restore of the pack), `server/src/core/saidno.ts`, `worldstate.ts`, `connection.ts` (the Welcome's record).
- **What the player notices:** they buy something, the line drops, and after the reconnect the thing is not in the pack and the gold is gone all the same.
- **Who:** very rare. It needs the server to refuse the purchase (somebody else was faster, the shelf is out of reach) and the line to fail before the page has heard it. The same page has to come back. **Severity:** low.
- **Root cause:** the record puts the things right, but not the gold: what one thing of a trade had cost is known to the page alone. The page pays it back when it hears the refusal, and forgot the open trade when the line went.
- **Mend (OT3-3523):** the server names the moves it refused in the last ten minutes in the Welcome's record (`saidNo`). When the pack is restored, the page settles the trades it was still waiting for, by the same sum as ever.
- **What must never happen:** a price given back twice, or for a thing that is theirs. So the server pays nothing back itself; each move is judged once; it counts as refused only if the server names it (by its outbox
  number, its own number and the thing, so that no other page's move is taken for it) and the same record has set that thing; every other move stands, also one that nobody ever answered; and when the record has set the
  gold itself, no gold moves.
- **Mended with it:** a trade of which only a part had been answered. Every move is written down when it is said now, so the refused ones are no longer taken for the whole trade.
- **Also left:** when the first thing of a trade was refused before the drop and the other is heard only after it, the merchant's own purse does not move for that other thing. The player's gold and things are right.
- **Not covered:** a page loaded anew, a server restarted in between, more than ten minutes away, a refusal decided only after the page is back, gold the server had moved at the same moment. There the price stays paid, as before. When the record has set the gold and a part of the trade is refused only afterwards, nothing comes back for that part either.
- **Proof:** the Lua runner, "finding 2515" (two things bought or sold, each in eight states, 128 trades, each with a second drop and a late answer behind it, and each again with a wrong name, no name, a thing the record has not set, gold it has set, and a pack that is never restored) and `server/test/saidno2515.test.ts`. Found by reading. Run on 27 December, both green; not played (scenario s2404).
- **Needs:** the server image and an engine bake (client Lua). Either half alone pays nothing back. In the release of 1 January. **Related:** 040, 114, 1501, 1693, 2002, 2168.
