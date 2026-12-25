# 1130: a werewolf with Almalexia's blessing gained 10 health for good at every login as the wolf

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`applyPhase2`, the wolf branch).
- **What:** the rest of finding 1127. A character of 80 health with the blessing (Fortify Health 10, an ability) has 160 as the
  wolf. Each login as the wolf made it 180, 200, 220; at dawn 10 more each time.
- **Reproduce:** earn the blessing, be a werewolf, log in again during the night a few times, read the health bar at dawn.
- **Who:** werewolves with that blessing. **Severity:** low (rare).
- **Cause:** 1127 takes the ability's points off the saved maximum before the engine puts them on again, but only for a
  character in human form. For the wolf the engine puts the ability on first and doubles afterwards
  (`mechanicsmanagerimp.cpp setWerewolf` runs `updateActor` before `applyWerewolfStats`), so the points went in twice, doubled.
- **Fix (OT3-2393):** the points come off after the halving, for the maximum and the current. The same on a body that is the
  wolf already.
- **Not repaired:** health already gained.
- **Proof:** `wasm-build/lua-tests/run.lua`, block "finding 1130", with the engine's order as read in the C++: 220 after three
  logins before, 160 now. Engine rebake. No scenario has run.
