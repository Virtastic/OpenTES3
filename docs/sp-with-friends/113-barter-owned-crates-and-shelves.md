# 113: purchases from a merchant's crates and shelves were never reported

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`onBarterOpen`, `onBarterClose`); engine
  `mwgui/tradewindow.cpp` `setPtr`, `mwgui/containeritemmodel.cpp` `removeItem`.
- **What:** the Barter window sells the merchant's own pack AND every container and loose item the merchant owns
  in the loaded cells (`getContainersOwnedBy`, `getItemsOwnedBy`: the vanilla rule). Retail has 13,536
  merchant-owned loose items in 222 cells (Manicky's weapons in Sadrith Mora, Elegal's bowls) and 2,599
  merchant-owned containers with fixed stock (Elegal's barrels, Arangaer's urns). Buying one of them moves it out
  of the crate's store or deletes the loose item: no activation, no window pickup, no container watch. Only the
  merchant's own pack was watched, so the server never heard of it. At the next load of the cell the item was
  back on the shelf or in the crate for the buyer: bought (or stolen) again, a duplicate each time.
- **Reproduce (by reading):** in Arrille's Tradehouse, buy an item that lies on a shelf owned by Arrille; leave
  the cell and come back (or relog): it is on the shelf again.
- **Who:** every player who trades in a shop. **Severity:** medium (duplication; plus single-player parity).
- **Root cause:** the barter path assumed the merchant's pack is the whole stock.
- **Fix (OT3-1572):** `onBarterOpen` (Barter mode) lists the merchant's owned containers (levelled lists
  resolved, then read) and carriable loose items (no coins) in the merchant's cell. `onBarterClose`, before the
  merchant's watch is let go: `ownedTakes` (pure) caps the purchases by what the pack gained beyond what the
  merchant's own pack lost (the engine sells from it first); a crate's fall is sent as a take linked to the trade's
  purse (settleBarter refunds a refused one), after a `ContainerOpen` with the pre-trade stock (the first-opener
  read; the take waits behind a holder seed); a loose item gone from the world is an after-the-fact
  `ObjectTakeRequest` (as OT3-600's book Take: a refusal takes the copy back out of the pack). Engine rebake needed.
- **Left:** a loose stack only partly bought (count > 1) is not asked for (a take is the whole ref); retail has
  none outside coins. A shelf take is not linked to the purse refund. Only the merchant's own cell is scanned
  (the engine scans every loaded cell; shops are interiors).
- **Proof:** Lua runner, "purchases from a merchant's crates and shelves are reported (finding 113)": 9 checks;
  the block aborts the runner on the old objects.lua.
