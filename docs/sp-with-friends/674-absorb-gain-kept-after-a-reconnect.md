# 674: an Absorb's gain stayed for good when the connection dropped while it ran

- **Where:** `scripts/mp/identity.lua` (`reset`, `applyAbsorb`), `scripts/mp/combat.lua` (`absorbReport`, sim peer).
- **What:** cast Absorb Strength or Absorb Long Blade on an enemy and lose the connection for a moment, or have the
  simulator restart, before it runs out: the raised attribute or skill stays until the page is reloaded.
- **Cause:** since finding 264 the sim peer tells the owner the whole set of Absorb levels whenever it changes, by
  player id. A reconnect in the same page has a new id, and a restarted sim peer knows none of the old instances, so
  neither had a change to report, and nobody said "none".
- **Who:** anyone with an Absorb Attribute or Absorb Skill running at that moment. Not live yet (finding 264 is new in this
  release). **Severity:** medium: free, lasting stats. Never saved to the character.
- **Fix (OT3-2141):** the client takes the levels off when its session ends; the first report of each player from a sim
  peer names the set even when it is empty; the peer forgets a player who left the world.
- **Changed on purpose:** after a reconnect the gain is gone even if the effect still runs on the enemy, as after a
  relog.
- **Proof:** Lua runner, "finding 674": 3 of 7 checks failed before. Engine rebake and peer rebuild. No scenario has run.
