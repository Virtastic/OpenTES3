# 1977: an enemy knocked down by a blow stood on every screen

- **Where:** `openmw/files/data/scripts/mp/actors.lua` and `variants.lua` (the bar report), `puppet.lua` (`MP_Stats`), `server/src/core/worldstate.ts`.
- **What:** a heavy blow can throw an enemy down. The simulator decides it, and its body lay there for a second or two. Nothing told the pages: they saw a stagger, and an enemy that
  stood still and could not be missed. A knockout by empty fatigue did show, because the fatigue bar says it. For friends finding 382 had mended the same.
- **Who:** whoever strikes, and everybody beside. **Severity:** medium.
- **How often:** by the retail numbers a blow must take at least half the enemy's agility in health, and then it is a roll. At agility 50, the most common value: from 25 points on, one blow in four.
- **Fix:** the report of the blow carries `kd`, once a fall. The copy goes down by the engine's own rule and stands up at the end of the animation, as the original does. No stagger is played on top. A quest script's `OnKnockout` is not
  touched: on a page it reads the server's word (OT3-451), not the copy.
- **Live (8093645c):** the same code, so the same fault.
- **Proof:** Lua runner, checks "finding 1977" (red on the old scripts); `actorhitpos.test.ts`. Not seen in a running game.
- **Left:** who comes into view while an enemy lies there sees it stand until it gets up.
- **Needs:** engine, peer image, server. **Ticket:** OT3-3187.
