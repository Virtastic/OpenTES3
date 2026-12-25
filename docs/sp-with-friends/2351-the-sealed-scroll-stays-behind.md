# 2351: things with a script of their own, laid down for a friend: the sealed scroll stays behind, and some notes are not seen

Both by reading (scripts, client Lua, server); nothing was played.

**1. The sealed scroll.** The treasury's sealed orders and report, and the forged land deed (`sealedTreasuryOrders`, `sealedTreasuryReport`) open no book when used. A box asks "Okay" or "Pick up Scroll", and the
script then puts a new scroll into the pack and hides the old one (`AddItem`, `Disable`).

- **What the player notices:** one friend lays the orders down, the other picks them up. Whoever laid them down still sees them lying there, and so does everybody at the next visit. There are two now.
- **Why:** `openmw/files/data/scripts/mp/objects.lua`: the page asks the server for a book when it has left the world into the pack (`pollBookReads`). This one never leaves, it is only hidden, and what a page hides of
  somebody else's thing is not reported (`othersNet`, OT3-987).
- **Who:** two friends in the Hlaalu quests `HH_BankFraud` and `HH_BankCourier`, only by the ground: a trade is right. **Severity:** low: nothing is lost; a second scroll is worth what its quest pays, once for each character.
- **The forged deed turns into the treasury's orders** when it is picked up this way. That is the original's own mistake (one script for both), and the same for a player alone.
- **Mend, not made:** in `pollBookReads`, a watched book that is hidden while the pack has gained one of its kind counts as taken. Client Lua, one line and a Lua runner test: after Christmas.

**2. Notes that hide themselves.** Nine things carry a script that hides them until their own quest is far enough: Ahnia's note, the notice about the Nerevarine, Sondaale's note and the iron dagger beside it, the copy of the
Droth dagger, the ritual dagger of `BM_WolfGiver`, the werewolf rumour, a sword in Thirsk, the ring of views in the Skaal's hall.

- **What the player notices:** a friend who is not at that point of the quest does not see it when it is laid down for them. By trade they get it.
- **Severity:** low. No line and no script asks for any of the nine, and each character finds their own copy at its place. Left as it is: the script is the original's.
