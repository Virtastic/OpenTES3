# 139: a whole loose stack bought off a merchant's shelf was read as still on the shelf

- **Where:** `openmw/files/data/scripts/mp/objects.lua`, `objects.reportOwnedSources` (finding 113, OT3-1572).
- **What:** buying a merchant-owned loose item (Arrille's floor `silver staff`) through the Barter
  window was never reported to the server. The item stayed on the shelf in the server's world, for
  sale (or theft) again at the next load of the cell: the duplicate finding 113 fixed for crates was
  still open for shelf items.
- **How to reproduce:** s1553 (proof f694ab05, both tries): the client logged
  `[mp] barter: 1 crate and 0 shelf purchases from arrille reported` after buying the iron tanto
  (crate) and the silver staff (floor).
- **Who:** every player buying a merchant's loose item whole (13,536 retail merchant-owned loose items).
- **Severity:** medium (item duplication, economy).
- **Root cause:** when a trade takes a whole world stack, `ItemModel::moveItem` does not copy it:
  `addItem` -> `ContainerStore::addNewStack` copies the LiveCellRef with its RefNum and
  `registerPtr` re-points the Lua object at the copy in the buyer's pack. The object listed at the
  Barter open stayed `isValid()` with `count` 1, now inside the player's inventory; the close-time
  check read `count` as "still in the world" (left = 1), so the take was skipped. The Lua runner's
  mock modelled the purchase as the ref going invalid, which the real engine never does here.
- **Fix:** `objects.shelfLeft(obj, n)`: a ref counts as on the shelf only while it is valid, has no
  `parentContainer` and has a `cell`; otherwise 0.
- **Proof:** Lua runner test "a whole loose stack moved into the pack by the trade is reported as a
  shelf purchase" fails on the old code, passes now (4281/0). Harness proof: s1553 on the next bake
  (client Lua: needs an engine rebake).
