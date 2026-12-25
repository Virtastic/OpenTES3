# 295: Stuck arrows held for the shooter were lost on a server restart

- **Where:** `server/src/core/worldstate.ts` arrowStuck/applyStuck, `server/src/persist/cellstore.ts` CellDoc.
- **What:** finding 294 (OT3-1742) keeps an arrow an avatar left in a peer NPC for the shooter's own copy of the corpse. It kept it in server memory only, so a restart (a deploy, a crash) before the shooter opened the body lost the arrows.
- **Reproduce:** A shoots a creature, arrows stick, it dies; the server restarts; A opens the corpse: no arrows.
- **Who:** archers. **Severity:** low (ammo).
- **Root cause:** the held arrows were a `Map` on WorldState, not part of the saved cell doc.
- **Fix (OT3-1766):** `CellDoc.stuckArrows` (refKey -> charId -> item -> count), written on the cell lane and marked dirty, so it is saved with the cell. Rekeyed with the other refKey maps, pruned with an erased character (`pruneCharacters`), dropped with the corpse's loot row on respawn and on delete. Bounded (256 corpses a cell, 64 arrows a character a corpse). The server logs `world.arrow_stuck` (for s1681).
- **Proof:** `server/test/arrowstuck.test.ts` "survives a server restart" (failed first: `[{"id":"ingred_scrib_jelly_01","n":1}]`, no arrows); whole file and erasure-completeness pass; tsc clean. Scenario **s1681** (unrun) covers 294 live. Peer (tier2) rebuild; no engine change.
- **Also checked, no defect:** a missed arrow, bolt or thrown weapon never lands in the world (projectilemanager.cpp: a projectile that hits a non-actor is removed, as in vanilla), so there is nothing for two friends to both pick up. Enchanted arrows: `applyOnStrikeEnchantment` runs on the peer with the avatar as caster, once (the owner's projectile is cancel-only), and an enchanted arrow is never stored (vanilla). Thrown weapons go through the same stored-projectile path as 294.
