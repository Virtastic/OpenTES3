# 3857: a fight a script began while its fighter was still hidden left nobody to hit

- **Where:** `server/src/phase/capture.ts` (`shown`).
- **What the player sees:** the enemy stands there and fights, and no blow does anything to them. The quest that wants them dead stands still.
- **Who:** whoever's quest script orders the fight before it shows the fighter. In the retail game this should be rare: the Skaal village (BM_SkaalAttack), where it was
  found, writes the stage that shows the two werewolves first (`Journal BM_SkaalAttack 20`, then `Set SkaalAttack to 3`). Other scripts were not counted. **Severity:** medium.
- **How it was found:** s2185 (28 December) set the global before the stage. `wereskaalScript` asks for the two in separate places, so it began the fight with both still hidden.
- **Cause:** a script's fight gives the character a private copy of the fighter (the fact `forked`). An Enable of somebody with such a copy was answered "their own copy
  stands here already" and written nowhere. But the shared world has this one switched off, and a copy of somebody who is off there is stood up only for a character
  whose quest shows them (the fact `enabled`). So the simulator was never told of the copy: `CombatHit ... resolved=NO`, for good.
- **Fix:** with the ref off in the shared world and no `enabled` under the fight, the Enable is written under it. The fight goes on, and the copy stands up.
- **Not touched:** somebody the shared world shows: an Enable during the fight writes nothing, as before.
- **Proof:** `server/test/foughthidden3857.test.ts`, on the real server: the first case fails before the fix. Not played: s2185 now sets the stage first, as the game does. Server only.
- **Ticket:** OT3-3856.
