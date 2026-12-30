# 2653: nobody attacks after a taunt that worked

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`releaseLock`, new `quests.angered`), `openmw/apps/openmw/mwmp/luabindings.cpp` (new `mp.wouldFightUs`). The check itself: `mwmechanics/actors.cpp`, finding 1433.
- **Seen:** not in a run; read, and followed by the coordinator in the live commit. No scenario had a taunt.
- **What:** a taunt starts no fight. It raises the Fight of whoever is taunted, and so does many a line that has `SetFight` or `ModFight` and no `StartCombat`. The rest is the engine's: it looks at Fight,
  disposition and distance, and they attack. Since finding 1433 a page's copy has no such check, and the raise is the talker's alone (OT3-353), so the simulator does not know of it. Nobody attacks.
- **What it costs:** "That does it.", the window closes, and he stands there. Whoever then strikes him has begun it: an assault, and a murder if he dies. In the original this is how one kills somebody
  without a price on the head. Foryn Gilnith (`MV_DeadTaxman` 85, Seyda Neen) says that he will fight, and does not.
- **Who:** everybody, alone too, from the first hour; live has it. **Severity:** high.
- **How to reproduce:** taunt anybody until the talk ends by itself.
- **Fix (OT3-3596):** when a talk ends that has itself raised the Fight, the page asks the engine's own check once, about that one only. If it says yes, the copy fights the player, and the claim goes the
  way of a line's `StartCombat`: a copy of their own for the talker, the shared one untouched, the guards' rules as they were. Copies judge nothing by themselves, as before (1433).
- **The blow in the same second:** the window closes, and the player strikes. The claim goes out in the moment the talk ends, before the lock is let go, so it is at the server before any blow. A blow after
  it finds the fight running and is no first strike (`fork.ts`, "already"). Only where the simulator has not yet said how hostile somebody is by nature, just after a place was loaded, the server waits for
  that, two seconds at most, and a blow in that time is an assault.
- **When not:** a taunt that is not enough by the original's rule; somebody who fights the player already; whoever goes with a player, this one or a friend; a talk ended by a death or in another cell; a Fight that was high
  without a talk; one that a line or the simulator has put back since.
- **Left:** somebody under a calm spell as the talk ends is not asked again when it runs out. A page closed in the middle of the talk keeps nothing of it, and the raise does not outlive a reload.
  After a line's own `StartCombat` the claim still goes out at the next look, up to a second later: whoever strikes before it has begun the fight.
  If the server can make no copy of him (too many stand already), he fights on the player's screen with nobody behind it until the next talk with him or a death; a line's `StartCombat` has the same.
  The page asks the original's rule for attacking, but not its last look (line of sight, invisible, chameleon): somebody taunted by a hidden player attacks at once, where the original has to notice them first. Rare.
  A line that sets somebody else on the player, not the one spoken to (Hlormar and Sosia Caristiana), still starts nothing.
- **Proof:** the Lua runner ("finding 2653"), `server/test/angered2653.test.ts`, `phasefork.test.ts` ("finding 2653"), scenario **s2418** (Raflod taunted with a friend beside, no price on either head; Foryn Gilnith and a stranger) with
  `server/test/s2418plan.test.ts`. **Written, not run.** Not played.
- **Needs:** an engine rebake (C++ and client Lua).
