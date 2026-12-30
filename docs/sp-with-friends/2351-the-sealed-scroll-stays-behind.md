# 2351: things with a script of their own, laid down for a friend: the sealed scroll stays behind, and some notes are not seen

Both by reading (scripts, client Lua, server); nothing was played. The first is mended, the second stays.

**1. The sealed scroll.** The treasury's sealed orders and report, and the forged land deed (`sealedTreasuryOrders`, `sealedTreasuryReport`) open no book when used. A box asks "Okay" or "Pick up Scroll", and the
script then puts a new scroll into the pack and hides the old one (`AddItem`, `Disable`).

- **What the player notices:** one friend lays the orders down, the other picks them up. Whoever laid them down still sees them lying there, and so does everybody at the next visit. There are two now.
- **Why:** `openmw/files/data/scripts/mp/objects.lua`: the page asks the server for a book when it has left the world into the pack (`pollBookReads`). This one never leaves, it is only hidden, and what a page hides of
  somebody else's thing is not reported (`othersNet`, OT3-987).
- **Who:** two friends in the Hlaalu quests `HH_BankFraud` and `HH_BankCourier`, only by the ground: a trade is right. **Severity:** low: nothing is lost; a second scroll is worth what its quest pays, once for each character.
- **The forged deed turns into the treasury's orders** when it is picked up this way. That is the original's own mistake (one script for both), and the same for a player alone.
- **Fix (OT3-3393):** a scroll that somebody has laid down and that is hidden after the click, while the pack has gained one of its kind, counts as taken (`pollBookReads`): the server is asked for it, and it is gone for everybody. If a
  friend was quicker, the new one leaves the pack again, as with any book. The scrolls that the game itself placed go by their script, as before. The forged deed is still left behind, because what comes into the pack is another thing.
- **One's own scroll,** laid down and picked up again: the page reports the hiding and then asks for it. The server hides it, gives it, and it is gone for everybody. The note of the hiding stayed behind in the
  room's record for good; now it goes with the scroll.
- **Played** on 26 December (s2380, 235101): gone from the floor for both, one in the pack. After a new login the record's count was off by one: the script's new scroll was also reported as a gift of the script beside the take
  (`objects.lua` `scriptGave`). Now it is reported as what was picked up (`noScriptGift`), and the take goes before the report.
- **Proof:** the Lua runner, "finding 2351"; `objecttake.test.ts`, "2351". The second part is not played. **Needs:** engine bake (client Lua) and peer image.

**2. Notes that hide themselves.** Nine things carry a script that hides them until their own quest is far enough: Ahnia's note, the notice about the Nerevarine, Sondaale's note and the iron dagger beside it, the copy of the
Droth dagger, the ritual dagger of `BM_WolfGiver`, the werewolf rumour, a sword in Thirsk, the ring of views in the Skaal's hall.

- **What the player notices:** a friend who is not at that point of the quest does not see it when it is laid down for them. By trade they get it.
- **Severity:** low. No line and no script asks for any of the nine, and each character finds their own copy at its place. Left as it is: the script is the original's.
