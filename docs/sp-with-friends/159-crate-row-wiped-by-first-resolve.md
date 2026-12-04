# 159: a merchant crate's bought item was for sale again after a relog

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`setContainerContents`); engine `mwworld/containerstore.cpp` `ContainerStore::resolve`.
- **What:** after a relog in Arrille's Tradehouse, the iron tanto bought from his crate `crate_01_iron_weapons2` was on offer again. The server's row was right: the take was reported (finding 113) and the shelf item stayed bought (finding 139).
- **Repro:** s1553 on proof run 4af9ae17 failed both tries with "after the relog arrille offered iron tanto again".
- **Who:** every buyer from a merchant's crates. It also affects any chest looted in an earlier session: it showed the old loot for a moment, until the open's own ContainerState corrected it. **Severity:** medium (duplication).
- **Root cause:** a container fresh from a cell load holds its fixed items unresolved (`fillNonRandom`, `mResolved = false`). The WorldCellState on entry wrote the server's row into that store. The first `resolve()` after that (the Barter window through `objects.ownedSources`, or the Container window) sets every count to 0 and fills the record's list again, which wiped the row. A chest's open is answered by a ContainerState that puts the row back. A barter crate gets no such answer.
- **Fix (OT3-1630, client Lua, rebake):** `setContainerContents` resolves a container (`content:resolve()`, a no-op once resolved) before the reconcile writes the server's list.
- **Proof:** Lua runner 4311/0. The new check fails on the old objects.lua. Proof needs a rebake and s1553.
