# 693: a friend who fell in a boss fight and came back elsewhere lost the boss for good

**Where:** `server/src/phase/fork.ts` (`onDeath`, `release`), `server/src/core/worldstate.ts` (`actorDeath`, the
quest-enabled copy). Plane OT3-2005.

**What a player sees.** Two friends fight Almalexia in the Clockwork City. One is killed and respawns in another hall.
The other finishes her. For the friend she is now dead as well, but their journal stays at TR_SothaSil 70: no stage 100,
no kill, no body, and she never stands again. Tribunal's main quest is over for them. The same with any private fight:
a writ's target, a House councillor, Gaenor, Dandras Vules.

**Who is affected:** every party member who dies, or walks out, before the others win. High.

**Cause.** A private fight writes the death to its members when it ends. It wrote it to every member still online,
wherever they stood. Everything a death gives asks for more: the kill count, the actor's own OnDeath script and party
credit all need the member in sight of it. So a member elsewhere got only the loss. A quest-enabled boss had the same
hole by another road: having hit her was enough, from anywhere. The rule was already right for members who had logged out
(OT3-816) and for deaths in the shared world (OT3-783).

**Fix.** The death belongs to who was there when the actor fell: in sight of it, or its killer. For the others the actor
stands again, whole. A member lying dead in the room during the respawn wait is still there and gets everything.

**Proof.** Three "finding 693" cases in `server/test/phasefork.test.ts` (the fork rule alone, a party of two through a
real server, a quest-enabled boss through a real server): all failed before, 67 of 67 in the file pass after. partyphase,
killeffects, killtable, realfightunique tests pass. Not played in a harness.

**Still true, by design.** Beside the party's leader a member is shown the leader's world, where the boss is dead. To
fight it again they go in alone, or the party syncs to them, and then the others can help.

**For a decision:** whether a friend who fell in the fight should share the win instead. That means giving the stage,
the count and the loot to someone who is not in the room. This fix does not do it.
