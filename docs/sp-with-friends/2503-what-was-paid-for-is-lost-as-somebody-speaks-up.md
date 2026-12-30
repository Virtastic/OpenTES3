# 2503: somebody speaks up over a bribe or a lesson, and part of what was paid for is lost

- **Where:** `openmw/apps/openmw/mwdialogue/dialoguemanagerimp.cpp` (`startDialogue`), `mwgui/trainingwindow.cpp`. The two gaps [2142](2142-somebody-else-speaks-up.md) left. OT3-3275.
- **What the player sees:** they bribe or praise somebody, and before they say goodbye somebody else speaks to them (a pilgrim who has arrived, a guard).
  1. The part of the bribe that lasts goes to the second person. The first one keeps the passing part instead, which "Goodbye" would have taken back.
  2. If a trainer's bar was running, the lesson is paid and learned, but its two hours do not pass, for the clock and for the player's fatigue.
- **How to reproduce:** `settled2503.test.ts`; in the game a script's `ForceGreeting` or an arrest in that moment. For 2 the moment is a twentieth of a second.
- **Who:** everybody online. In the original the world stands still behind a window. **Severity:** low.
- **Cause:** the dialogue manager keeps one sum for "the talk" and settles it at "Goodbye" with whoever speaks then. The training window answers "not now" when it is
  closed while its bar runs, is closed over that, and a closed window gets no more frames.
- **Fix:** when another person speaks up, the talk before is settled with the first one, if they are still there. A lesson whose window is gone takes its two hours in the next frame, once.
- **The fatigue of those two hours** goes to the server as after any lesson (finding 1701, `identity.lua` `trackLocalChange`): the window is closed and the hours pass in one frame, before
  the scripts of that frame look at the bars. By reading; the order of the two in `engine.cpp` is held by the test.
- **Proof:** `server/test/settled2503.test.ts` compiles the engine's own functions out of its sources. Not run yet. **Not played: unproven.**
- **Needs:** an engine rebake.
