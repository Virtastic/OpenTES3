# 1883: "the nearest player" could be one in another room

- **Where:** the Lua the sim peer runs: `companion.lua` (a script's fight with the player), `scriptorders.lua`
  `nearestByRecord`, `combat.lua` `mindRefusal`.
- **What:**
  - A script says `StartCombat Player`. On the simulator the NPC is given the nearest player who may see it, up to 8192
    units. Every interior lies round 0, so with a second player in another interior that could be the wrong one. The
    engine then drops the fight, because the two are not in one room, and the attack the script wanted does not happen.
  - An order that names an actor (`StartCombat`, `AiFollow` and so on) took the nearest one of that record, in any room.
  - Frenzy Creature is refused while another player is within 2048 units. A player in another dungeon counted: "another
    player is near", with nobody there.
- **Who:** people in interiors while others are in other interiors; more often the fuller the world is. The first
  matters most; it needs a script that starts the fight on the simulator. **Severity:** medium. Live build: has it.
- **Fix (OT3-3028):** `shared.oneSpace(a, b)`, the twin of the engine's `roomsMeet`: the same interior, or both outdoors. A cell
  that cannot be read counts as before.
- **Proof:** Lua runner, "finding 1883" (the real rules of `combat.lua` and `scriptorders.lua`; the pick in `companion.lua`
  is only checked in the text). Failed before. Not played.
- **Needs:** the server image (Lua the simulator runs).

## The rest of the list, read for the same question

Compare the room first already: who hears a theft or an attack and who reports it, who sees somebody sneak, who helps in a
fight, area spells, blows, chases, the player a script measures from, the thief shout, a victim's rescuers.
On the server: revive reach, trade and duel, taking and moving things, the wait before a dead NPC rises, deaths read by a
script, the ghost list. Shared kills and talks go by cell, not by distance.

Left as they are:
- `objects.lua`: a thing that appears on the simulator is made known when a player is within 600 units. By numbers of
  another room this makes known one more thing, which is right anyway.
- `Actors::getActorsFighting`: lists only who already fights the one asked about.
- The level a creature list falls back to when nobody is in or beside its cell takes the nearest player by numbers. There
  is no right answer then.
