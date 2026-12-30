# 2520: "attack!", said before the simulator was there to hear it

- **Where:** `OpStartCombat` in `openmw/apps/openmw/mwscript/aiextensions.cpp`; `deferFight`, `flushDeferredOrders` in `mwmp/puppets.cpp`; `mwmp/deferredorders.hpp`. **Ticket:** OT3-3449.
- **What a player notices:** on a first visit, somebody whose script sends them at the player in its first frame (the hunted Skaal, some of the colony's people, a duellist of the
  Arena) stands there and does nothing, or looks angry and never strikes. A script that says it once does not say it again.
- **Who:** whoever comes into a place that nobody had loaded, with script classes on. **Severity:** low to medium; by reading, no run has shown it.
- **Root cause:** a script's StartCombat is an order for the simulator only once the simulator's stream has marked the actor on the page. Before that the fight began on the page's
  own copy, which fights nobody. Spells, skills, a calm (2463) and a walk with the player (709) are kept for the mark; a fight was not.
- **Fix:** it is kept too: one per actor, the last target, and taken back by StopCombat. It is sent only if the mark comes within ten seconds; after that it is forgotten, for a fight that begins long
  after the script said so, with somebody who has moved on, is worse than none.
- **From the review:** a StopCombat from a line of talk, or from another script, did not take the kept fight back: the person attacked after the talk had calmed them. Now whoever says it ends it.
- **The ten seconds** are the time the simulator itself keeps an order for a copy that is still coming (`HELD_S`, finding 630). How long the mark takes on a first visit has not been measured
  for these people: "a few seconds" in 2463. If a run shows more than ten, this number is the one to change.
- **Proof:** `server/test/deferredorders.test.ts` (host compiler and wiring), the syntax gate; results on the ticket. **Not played.** Needs an engine rebake.
