# 430: a struck player got no red flash, and healing sounded like being hit

- **Where:** `player.lua` `MP_SelfStats`, `identity.lua` `notePeerBars`, `mwclass/npc.cpp` `onHit`.
- **What, flash:** the game flashes the screen red when a blow lands on the player (`[GUI] hit fader`, on by
  default). Online the blow lands on the avatar on the peer, so the owner's engine never showed it: the only
  sign of being hit was a sound and a shorter bar. Falls and spells still flashed, they run locally.
- **What, sound:** the hurt sound played whenever the peer's report was below the player's own bar. A potion
  heals on the player's screen first and the peer's reports follow a moment behind, so each report during a
  heal (up to four a second) played the sound of being hit.
- **Reproduce:** let an NPC hit you (no flash). Drink a Restore Health potion that works over several seconds,
  with nobody near (thuds). **Who:** every player online. **Severity:** medium.
- **Root cause:** the flash belongs to `getPlayer()` in `Npc::onHit`, which runs on the peer. The sound
  compared the peer's bar with ours, not with the peer's previous one.
- **Fix (OT3-1847):** a blow is the peer's own health bar falling between two of its reports, and below ours.
  That plays the sound and calls `mp.hitFlash`, the engine's own overlay, which leaves a running flash alone.
  Nothing is added to the HUD: it is the vanilla effect with its vanilla setting.
- **Proof:** Lua runner "finding 430" on the real `MP_SelfStats` (no flash for a blow and 6 hurt sounds in 6
  reports of a heal before; a blow during a heal still shows). Not visible in the live log. Needs an engine
  rebake. No scenario has run and nobody has looked at it on a screen.
- **Left:** the player's own body does not play the stagger in third person, and the peer's copy cannot start
  a swing while it staggers, which the player's screen does not show.
