# 1752: A guard running to arrest somebody else wished you a good day, and so did a stranger's companion

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`updateGreetingState`, `playIdleDialogue`), `mwmp/luabindings.cpp`
  (`runningPackageOf`), `actors.lua` (`aiPackageState`, `applyAiPackage`), `server/src/core/worldstate.ts`.
- **What:** greetings and idle lines are spoken by each page for the copies round its own player, and the copy was asked what it is doing.
  A chase is put on no copy (finding 561), and a stranger's companion reads "no package" (OT3-530). Both seemed to stroll about.
  In the original only somebody who wanders, travels or has no package greets.
- **The same gap in finding 863:** a new simulator is to be told which guard was on its way to arrest whom. The server waited for package 6, and the
  engine never says 6: it keeps the last package a script may ask for. That half of 863 never worked; its test said 6 by hand.
- **Who:** bystanders of an arrest or of another player's companion; for 863, somebody with a small fine when the simulator starts again.
  **Severity:** low.
- **Live:** the greetings: yes, in the build that is live (8093645c).
- **How it was found:** by reading.
- **Fix:** the simulator names the player a guard goes to arrest (`ap.ch`), beside the mark for companions (`ap.w`). A copy with either mark greets
  nobody and says no idle line, and makes no idle gesture. The server remembers the chase from the same field.
- **Proof:** `server/test/busycopy1752.test.ts`, `peerfights.test.ts` (now with the field the engine sends), `streamstamp.test.ts`, Lua runner "finding 1752".
  Syntax gate. Not seen in a browser.
- **Needs:** engine (client Lua too), peer and server rebuild, together. **Ticket:** OT3-2832.
