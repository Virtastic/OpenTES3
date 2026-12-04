# 161: a quest's inventory delta on an unopened chest was undone by resolve()

- **Ticket:** OT3-1634 (child of OT3-1063). **Severity:** medium. **Status:** fixed (client Lua, needs a rebake).
- **Where:** `objects.lua` applyInvDeltas (WorldCellState `invDeltas`, OT3-272).
- **What:** the server names a ref's per-character delta only when it has no row for it, so the
  chest is one nobody opened: its store is UNRESOLVED. A negative delta's `item:remove` queues
  `ContainerStore::remove(p, n, false)` with `resolve = true`; `resolve()` zeroes every ref and
  refills the record's list, so the removal is undone. A gift added in the same pass resolves the
  store too (addImp), which undid a removal queued before it.
- **Who is affected:** a character whose quest took an item out of a chest nobody had opened: the
  item was back on their screen until an open's ContainerState corrected it.
- **Fix:** resolve a Container before the delta (as findings 159 and 160 do).
- **Sweep of the class (every mp Lua remove/moveInto):**
  - Actors (corpses, pickpocket, merchants, companions, the peer's NPCs): safe. `resolve()` acts
    only on `REC_CONT`; an actor's inventory is filled resolved at load.
  - Adds into an unresolved chest (`createObject():moveInto`, mpChestPut): safe. `addImp`
    resolves before it adds.
  - Already resolved: setContainerContents (159), applyContainerDelta and the chesttake seam (160),
    ownedSources (OT3-655), the peer's seed read.
  - The refused-put undo moves out of a chest whose window (or put) resolved it.
  - Player inventories (trade, mail, barter settle, refused take): not containers.
- **Sim peer:** `apps/openmw/mwmp` has no C++ container apply; every peer container change goes
  through the Lua paths above (applyContainerDelta and setContainerContents, both resolved now).
  applyInvDeltas returns on the peer. So the authoritative world does lose the item.
- **Proof:** Lua runner check that models the engine's resolve-on-remove (fails on the old code: 5
  gold kept), 0 FAIL. Needs a rebake.
