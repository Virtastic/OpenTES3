# 2041: what Dagoth Ur's spell takes from strength and speed never showed on the player's sheet

- **Where:** the same places as finding 2040. **Ticket:** OT3-3229.
- **Who:** everybody whom Dagoth Ur's spell hits, in both of his fights. The live build has it.
- **How it should be:** Wrath of Dagoth hurts for 3 seconds and takes 1 to 3 points each of Strength, Speed, Agility, Endurance, Willpower and Luck, every
  time. They stay lost until restored.
- **What went wrong:** that part has a duration of 0 and is over in one frame. The simulator tells a player's page once a second what is on their body, so it
  never told this. The body that fights grew a little weaker and slower with each hit; the sheet said nothing. After several hits the player ran faster than
  that body could and was pulled back, could carry more on the screen than there, and had no reason to drink a potion.
- **How many:** counted in the retail files: of all spells and enchantments that people and creatures have, only this one and the weapon Clutterbane damage an
  attribute without a duration. The Hand of Dagoth is in the files too, but nobody casts it.
- **Severity:** low to medium: 1 to 3 points a hit.
- **Fix:** the engine on the simulator says each such loss with its roll. The page puts it on once. Nothing is kept, repeated or given to a new body.
  Should the look of once a second fall on that very frame, the effect is still in the list: it is left out there, or it would count twice.
- **Proof:** as for 2040 ("finding 2041"). Not played.
- **Needs:** engine rebake, peer rebuild, server.
