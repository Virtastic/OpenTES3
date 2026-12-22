# 1127: Almalexia's blessing gave 10 more health at every login

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`abilityRestoreShift`, `applyPhase2`).
- **What:** the blessing a player gets at the end of the Mazed Band quest (`her_reflected_glory`, Tribunal) is an ability with
  Fortify Health 10, and an ability's points are in the health maximum. The login wrote the saved maximum and added the spell
  again: 70, 80, 90 and so on, 10 at every login. The server takes such a step as a level-up's.
- **Reproduce:** earn the blessing, log in again a few times, read the health bar.
- **Who:** characters with that blessing. It is the only retail ability that fortifies a bar. **Severity:** medium.
- **Cause:** finding 063's follow-up takes an ability's points off before the spell goes on again, but only for attributes and
  skills.
- **Fix (OT3-2298):** the same for health, for the maximum and the current; a character with less than 11 health logs in with at
  least 1 before the ability goes on.
- **Known rest:** a werewolf who logs in as a wolf with the blessing still gets it on top (the doubling and the ability cross).
  The simulator's own copy has 10 too many until the owner's client says its maximum, a moment after the login (read in the
  code, not measured). Health already gained this way is not taken back: nothing tells it from a level-up's.
- **Proof:** `wasm-build/lua-tests/run.lua`, block "finding 1127": 120 after five logins before the fix, 70 now. Engine rebake.
  No scenario has run.
