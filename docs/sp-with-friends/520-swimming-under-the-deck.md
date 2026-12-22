# 520: a placed NPC that dropped into the water under its spot was never put back

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`placeHealOne`).
- **What:** OT3-890 puts a placed NPC back that lies under its own spot: 150 units down when it swims, 400 when it is dry.
  The holder asked `types.Actor.isSwimming`, which takes a local script's own object only. `actors.lua` is a global script,
  so the call was refused every time, and the refusal was read as "dry". The case the rule was written for (Blatta Hateria,
  240 units under her deck in Ebonheart's harbour) never healed by it. Backlog 341 had met the same refusal with
  `isOnGround`.
- **Checked:** the project's own sol configuration, compiled on the host with the two object types: the local one passes, the
  global one is refused ("expected userdata, received sol.GObject"). No line "swimming, placed at" stands in nine days of
  the live log.
- **Who:** anybody looking for an NPC of a pier, a deck or a bridge who was pushed off it. **Severity:** medium.
- **Fix:** `mp.footing` (finding 519) answers it.
- **Reproduce / proof:** Lua runner, "finding 520": the engine's refusal in the stub, the NPC 240 units under its spot in
  the water. Not run in an engine. Peer rebuild, with finding 519. OT3-2168.
