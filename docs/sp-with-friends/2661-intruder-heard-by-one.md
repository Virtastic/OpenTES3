# 2661: the owner's "Intruder!" at a picked lock was heard by the lockpicker alone

- **Where:** `openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp` (`reportCrime`), `quests.lua`, `actors.lua`
  (`MP_CrimeShout`), `player.lua`, `server/src/core/quests.ts` (`thiefShout`).
- **What:** in the original, somebody who reports a crime calls out when a lock of theirs is picked before their eyes (51
  lines). A theft's "Thief!" is heard by everybody near since OT3-510. The word at the lock was not: the friend beside
  saw the owner come running, or the guard, without a sound.
- **How to reproduce:** two friends in a shop, one picks the locked chest in front of the owner. Only he hears them.
- **Who:** whoever stands beside a lockpicker. **Severity:** low.
- **Root cause:** the crime is judged on the page of the one who does it, and OT3-510 carried only theft and pockets.
- **Fix (OT3-3622):** the same way: the page notes it, the raise of the bounty carries `trespass`, the simulator has the
  nearest one who reports crimes (Alarm 100; a customer nearer by says nothing) say `intruder`, and everybody near hears
  that line except the one at the lock, who has heard their own.
- **Left as it is:** nobody calls out where there is no bounty, as in the original.
- **Proof:** 3 checks in the Lua runner, one in `redteam-client.test.ts` (OT3-510); run green on 27 December. Not played.
- **Needs:** an engine rebake, a peer rebuild and the server.
