# 427: every blow taken stopped the player's feet, and would lay their friends' copy on the floor

- **Where:** `luabindings.cpp` `isKnockedDown`, `avatars.lua` `avatarStatsTick` (`kd`, `kdb`), `player.lua`
  `movementTick` (`knockedUntil`).
- **What:** the peer reported `kd` (hold still) for the ordinary stagger of any damaging blow. The owner's
  movement and jump were zeroed until 0.5 s after the last such report, so a player being hit could not back
  off, strafe or run away for much of the fight.
- **Reproduce:** let any NPC land a normal blow while you walk. **Who:** everyone hit in melee, alone or with
  friends. **Severity:** high.
- **Second half, queued and not live:** finding 382 (OT3-1771) relays the same value as `kdb`, and the
  watcher's game answers it with `setKnockedDown`. Every ordinary blow would have dropped the friend's copy
  flat on the floor. **Do not ship 382 without this.**
- **Evidence:** live, 90 of the 93 probe lines with a staggered living body are state 39 (`CharState_Hit`);
  two are a knockout. In the window 0.5 to 1.5 s after a blow the log shows a moving player after about 8 of
  30 landed blows and 21 of 37 missed ones: a small sample that agrees, not a proof.
- **Root cause:** `mp.isKnockedDown` is `getKnockedDown() || getHitRecovery()`, widened on 2026-09-15 to keep a
  click made during a stagger. `npc.cpp` `onHit` sets hit recovery on every damaging blow that is not a
  knockdown. In the engine that never stops the feet (`Npc::getMaxSpeed`: paralysed, knocked down or dead).
- **Fix (OT3-1832):** a new binding `mp.isFloored` (the knockdown alone) feeds `kd` and `kdb`, and the jump
  fatigue of a placed body. `isKnockedDown` keeps its meaning for the click kept through a stagger.
- **Proof:** Lua runner "finding 427" on the real `avatarStatsTick` (stagger failed first for both fields;
  knockdown and paralysis controls unchanged); `puppetknockdown.test.ts`. The binding is checked as source
  text and by the syntax gate. Needs a peer rebuild with the C++ and Lua together; the engine rebake carries
  the same binding. No scenario has run.

**Game proof:** s2149, written and not run (it needs the sim peer): two mudcrabs strike a strafing
player, whose feet must move as far after a blow as without one.
