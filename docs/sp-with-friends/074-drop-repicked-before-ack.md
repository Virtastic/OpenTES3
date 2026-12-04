# 074: A drop picked up again before the server named it stayed in the world for everyone

- **Where:** `openmw/files/data/scripts/mp/objects.lua`: `onItemActivate`, `pollWindowPickups`,
  `MP_ObjectSpawnAck` (OT3-1508).
- **What:** a drop is placed in the world at once and named by the server's `ObjectSpawnAck` a
  round trip later. Picked up again inside that window (a quick second click, or a click on it with
  the inventory open, finding 060's path), nothing on the wire could name it: `onItemActivate`
  let the native take run unreported, and `pollWindowPickups` skipped it as unaddressable. The
  ack then mapped the net id onto the object already in the pack. The server's `doc.placed` kept
  the item, so it stayed in the world for every other player (anyone could take it) and was back
  for the dropper on the next load while they still held it: a duplicate, and an unexplained
  increase in the log.
- **Evidence:** code read (pass 4, while chasing the book lead of 073); not seen in the live log
  by name, since a re-pickup leaves no line.
- **How to reproduce:** drop an item and pick it up again at once (or with the inventory open,
  drag it out and click it back) on a slow link; a friend sees it still lying there.
- **Who is affected / severity (medium):** anyone who drops and re-picks quickly; a duplication.
- **Fix (unbaked, engine: client Lua):** `objects.isUnackedDrop`; an activation of an unnamed own
  drop is held (`return false`; a click a moment later asks by its net id); a window pickup of one
  waits in `unackedTakes` and is asked for by its net id when the ack names it
  (`askUnackedTake`, also `pollUnackedTakes`); a refused drop or one never answered in 10 s asks
  nothing (the pack already holds it and no placement stood).
- **Proof:** Lua runner block "a drop picked up again before its ack" (the held activation fails
  on the old code); runner 4171/0.
