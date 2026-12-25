# 931: the change into a werewolf was read with the game stopped

- **Where:** `MechanicsManager::setWerewolf`, `NpcAnimation::updateNpcBase`.
- **What:** body, skeletons, animations and hide are 12 MB, none of it in a new game's download.
- **Who:** the infected, once a session. **Severity:** low.
- **Fix (OT3-2371):** fetched in idle time (finding 928's list) for a character with Sanies Lupinus, a werewolf, and anybody on
  Solstheim. The hide is gear, so where the change goes through `equipmentChanged` it waits as finding 928 does.
- **Not covered:** a change of the camera or of the body in the same moment builds the body at once; without the files it
  reads them as before. Another player's change.
- **Proof:** `idleaheadrules.test.ts` reads the wiring. No scenario of its own. **Engine rebake and page, together.**
