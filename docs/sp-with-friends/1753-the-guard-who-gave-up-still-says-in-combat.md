# 1753: A guard had long given up the chase, and to the wanted player they still said "in combat"

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`updateCrimePursuit`), read by `mwclass/npc.cpp` (`Npc::activate`).
- **What:** every page also decided by itself that a guard who sees its player goes to arrest them (1000 gold and more) or attacks (5000 and
  more), and put that on its copy. A copy carries nothing out, so it never ended the chase: only paying the fine did. The simulator decides the same thing
  for the real guard and ends it when the player has got away (finding 805). The copy did not hear of that: the guard refused to talk, and at 5000
  the copy was in a fight nobody fought, with its music, and resting beside it refused.
  Findings 561 (the reported theft, the relayed chase) and 1433 (the aggression check) closed the other three ways to the same state.
- **Who:** a player with a bounty of 1000 or more, near a guard who has seen them. **Severity:** low.
- **Live:** yes, in the build that is live (8093645c).
- **How it was found:** by reading.
- **Fix:** a page's copy of a guard starts no chase and no fight of itself. Single player, the simulator, and a guard who is no copy are as before.
  The arrest itself comes from the simulator, which also tells the copy that the guard is alarmed.
- **Proof:** `server/test/busycopy1752.test.ts` "finding 1753" (the place of the check; before the fix there is none), syntax gate. Not run in a browser.
- **Needs:** engine rebuild. **Ticket:** OT3-2836.
