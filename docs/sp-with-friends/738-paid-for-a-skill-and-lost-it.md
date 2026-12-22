# 738: a page reloaded in the second after a training session kept the payment and lost the skill point

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`packTick`, new `progressionTick`).
- **What:** the trainer takes the gold and the skill rises in the same moment. Gold that was paid goes to the server within a
  quarter of a second (finding 040). The skill waited for the look at the numbers, once a second.
- **What the player notices:** they train, reload or close the page at once, and come back with the gold gone and the skill
  as it was. Up to 0.75 s wide. Before 040 it was the other way round: the skill kept and the gold not spent.
- **The same for** Endurance or anything else bought that shows only in the numbers. Bought spells were done in finding 092.
- **Who:** everybody. **Severity:** medium for the one it hits (up to some hundred gold), rare. Not looked for in the live log.
- **Fix (OT3-2546):** the numbers, the level, the books and the spells go out in the same frame as the payment and before it,
  and are looked at ten times a second for the second after it (the skill's own event may run a frame after the gold).
- **Proof:** Lua runner, "finding 738": both checks failed before (no numbers beside the payment). Not played.
- **Needs:** an engine rebake.
