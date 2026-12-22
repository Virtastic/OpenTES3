# 524: a companion or escort was left standing before a locked door that only its leader had unlocked

- **Where:** `AiPackage::openDoors` (`openmw/apps/openmw/mwmechanics/aipackage.cpp`), `mwmp/openeddoors.hpp`,
  `scripts/mp/objects.lua` MP_DoorState, `server/src/core/worldstate.ts` door().
- **What:** a lock opened by hand is the character's own (OT3-381), and so is a trap taken off (finding 021). The sim peer
  walks every NPC and has one door, which keeps its lock. While the leader's door stood open a companion walked through; once
  it was shut again (by the leader, by a friend, or because the peer loaded the cell anew) it stood before the door for good,
  and so did an escort or an enemy in pursuit. In the original the door is unlocked from then on for everybody.
- **Reproduce:** pick the lock of a door inside a house, go through with a companion some steps behind, and shut it.
- **Who:** everybody with somebody who follows, is escorted or gives chase; 312 of the game's 1,128 swinging doors are locked,
  167 trapped. **Severity:** medium.
- **Fix:** the peer notes which character has opened a door that is locked or trapped there, with the lock it had. Whoever
  follows, escorts or fights that character opens the door too. The lock stays for all others, and that swing is told to
  who may see the door open but not kept for the world. Locked anew at another level by a script, it is shut to them again.
- **Not changed:** a quest walker with nobody to follow (AiTravel) stops at a locked door, as in the original. After a
  restart of the peer the leader has to use the door once more before the companion can.
- **Proof:** `server/test/openeddoors524.test.ts` (the rule on the host, the server keeps no such swing, the engine asks) and
  the Lua runner, "finding 524"; all failed before. Syntax gate ok. **Not run in an engine.**
- **Needs:** peer rebuild and server rebuild (the Lua is in the engine image too). OT3-2332.
