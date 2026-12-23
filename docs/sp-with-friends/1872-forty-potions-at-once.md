# 1872: more than 32 potions drunk at once never reached the body that fights

- **Where:** `server/src/core/playerstate.ts` (`handleActiveSpells`).
- **What:** the pack stands the game still, so all that is drunk in it starts in one frame and is declared in one message. A message
  of more than 32 effects was refused as malformed; more than 40 changes in five seconds were dropped whole. The page showed
  the new Strength, Health or shield; the simulator's body, the one that is hit and hits, had none of it. The page says such
  a message again at most three times and then not again.
- **Also:** a login, or a new simulator, with more than 32 effects still running (the record keeps 64): one message, the same end.
  And more than 40 strong brewed potions together passed the magnitude budget: the last ones arrived with strength 0.
- **Who:** alchemists of a high level (potions that last many minutes, drunk by the dozen). **Severity:** medium for them.
  It counted as `active_spell_flood` on the account as well.
- **How to reproduce:** brew 45 potions of Fortify Strength, drink them all in the pack, close it, hit something.
- **Cause:** limits made for a handful of potions, applied to the message.
- **Fix (OT3-3008):** a message may hold what a body can hold (128); the count is a bucket of 128 that refills at 8 a second, the old
  rate; effects carried over by the record are free once each, two of a kind being two; a player-made potion is not charged
  for its strength, which was judged at the brewing.
- **Proof:** `server/test/potionbinge1872.test.ts`: two of three tests failed before; the third holds that a flood is still stopped.
  Server rebuild only. No scenario has run.
