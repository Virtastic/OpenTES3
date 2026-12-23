# 2062: Somebody a quest tells to sneak walked upright on the simulator and on friends' screens, a third too fast

- **Where:** `openmw/apps/openmw/mwscript/aiextensions.cpp` (`noteAiEffect`), `openmw/files/data/scripts/mp/scriptorders.lua`, `actors.lua` (`actorPose`).
- **What:** `ForceSneak` of a quest script stayed on the page that ran the script. The walk went to the simulator as an order, the sneaking did not. The body there walked upright at its full walking speed (the game's `fSneakSpeedMultiplier` is 0.75, so a
  third faster), and a friend who watches saw it upright. On the page of the one whose quest it is, the copy crouched, and could not quite keep up with its own body.
- **Who:** Fargoth on his way to the stump (`MS_Lookout`), Taren Andoren (`MS_Adulterer`), the assassins in Helseth's chamber (`TR_Assassins`), Uryn Maren (Raven Rock). Alone and with friends. **Severity:** low: the quests can be finished; whom you
  shadow is quicker than in the original.
- **Live:** the same code is in the live build (8093645c), by reading.
- **Fix:** the order for a walk says whether it is a sneaking one (`sneak`). The simulator puts it on the body, and its pose tells every page. Whatever that script orders next (standing still, following, a fight) ends it, as the scripts themselves do: each
  of them says `ForceSneak` before a walk and `ClearForceSneak` before the next thing.
- **What stays:** `ClearForceSneak` alone is not sent. In the three masters every one of them is followed by the next order in the same script or line of dialogue, so nobody stays crouched (looked up, scripts and the four lines of dialogue).
- **Proof:** Lua runner, the checks "finding 2062"; `server/test/scriptorders.test.ts`, "finding 2062". The C++ is only syntax-checked. The speed is computed from the game setting, not measured. Not seen in a running game.
- **Needs:** engine rebake, peer image, server. **Ticket:** OT3-3160.
