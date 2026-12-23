# 1767: a creature that another player summons was read by the frame that showed it

- **Where:** `scripts/mp/combat.lua` (`MP_CombatCast`, `MP_ActorCast`), `Scene::prefetchBodies`. Left open by
  [929](929-spell-effects-and-summons-stop-the-game.md).
- **What:** a player's own summons are fetched in idle time. Those of a friend were named by nobody, and the creature is shown the moment the
  simulator places it.
- **Counted:** a summoned creature is 0.3 to 2.3 MB of files in 2 to 7 pieces of 2 MB. All twenty are 42 pieces (84 MB), too much to
  fetch for everybody just in case.
- **Who:** whoever stands beside a summoner. **Severity:** medium. How often it happened live is not known.
- **Fix (OT3-2874, engine rebake: C++ and Lua):** the message that shows another's cast arrives while their arms are still up. It now names the
  creatures the spell calls, or the scroll, ring or other thing used, and the page fetches them at once, like a body about to be shown. Any
  other spell names nothing. The same for a cast of an NPC. `?bodywait=0` drops it.
- **What it cannot do:** the lead is about the length of the gesture. On a slow line the creature is there first and the frame waits for the rest of a
  download that has begun. It is not held back, because messages about it (a blow, a death) would be lost (finding 932).
- **Proof:** Lua runner (another's cast, an NPC's cast, not on the simulator, an engine without it), `bodywait.test.ts` (source rules), syntax
  gate. Not run in a browser.
