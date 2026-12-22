# 160: a Lua remove or moveInto out of an unresolved container is undone by resolve()

- **Ticket:** OT3-1633 (child of OT3-1063). **Severity:** medium. **Status:** fixed (client Lua, needs a rebake).
- **Where:** `objects.lua` applyContainerDelta; the `chesttake:` test seam (`global.lua` mpChestTake).
- **What:** Lua's `remove`/`moveInto` zero the item at once and queue a delayed
  `ContainerStore::remove(p, n, false)`, whose `resolve` argument defaults to true. On an
  UNRESOLVED store (a cell-load fill that nobody has opened yet), `resolve()` zeroes every ref and
  refills the record's list, so the item comes back.
- **Who is affected:** every client applying a friend's take (ContainerUpdate delta) to a chest it
  has not opened yet: its copy stays full until its own open's ContainerState corrects it. The
  sim peer never opens chests, so every delta it applied was undone. Same family as finding 159
  (setContainerContents).
- **Evidence:** s1564 on 4af9ae17 failed both tries with "the server never committed the take".
  The seam moved the chest's 10 gold into A's pack, the chest still held 10, the container watch
  saw no change, and no take was sent (no `[mp] loot:` line in A's log). The server logged only
  `world.container_seed_ask` and `item.unexplained_increase gold_001 +10`. The same symptom in
  s1559 (pass 80's flake lead) explains it: a ContainerState equal to the local roll makes the
  reconcile change nothing, so the store is never resolved.
- **Fix:** applyContainerDelta resolves a Container before the delta, as setContainerContents
  does since 159. The chesttake seam resolves the chest the way the Container window does.
  Players' own window takes were never affected, because the window resolves the store.
- **Proof:** Lua runner checks (they fail on the old code), 0 FAIL. Needs a rebake, then s1564 and s1559.
