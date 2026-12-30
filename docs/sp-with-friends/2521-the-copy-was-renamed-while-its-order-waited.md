# 2521: the order waited for a copy, and the copy got another name

- **Where:** `openmw/files/data/scripts/mp/scriptorders.lua` on the simulator (the orders that wait, findings 630 and 1474). **Ticket:** OT3-3440.
- **What a player notices:** somebody a script orders to fight or to walk in the moment their private copy is made does not do it: one of the colony's spriggans, Hroldar, the
  Skaal in the Ristaag. A script that says it once does not say it again.
- **Who:** everybody, alone or with friends, with script classes on. **Severity:** medium.
- **Root cause:** an order to somebody of a quest makes the character's own copy, and the simulator keeps the order for up to ten seconds until that copy stands. In the same frame
  the script often writes a fact of the quest (somebody switched on, moved), and with it the character's world has a new name. The server says so 1 to 11 ms after it asked for the copy; the copy
  stood up under the new name and the order went on waiting for the old one, until it was thrown away (`script order combat dropped: no copy ...`).
- **Seen:** 65b8c54f, 23 December: the three spriggans of the colony, Hroldar, the guards of Tel Naga, the Ristaag. Still there on the release head 36aaf16f6, 24 December, with finding 2461 in it: s2172, 16:04:11.819
  renamed, 16:04:21.907 dropped (one spriggan; the scenario passed all the same); s2066, 15:50:28 and :38 (Grerid, Sattir).
- **Fix:** what waits for a copy goes by its new name as soon as the server says it. A stranger's copy, and others in the same world, are not touched; the ten seconds stay.
- **Not this fault:** two of the lines in those logs. Sattir's orders on 65b8c54f: the quest's own dialogue switches him on, and that walk through the quests set its stages without it, so he stood nowhere in that world.
  The walk in Mournhold's sewers (22:48:24): everybody had left, and the copy with them.
- **Proof:** `wasm-build/lua-tests/run.lua` ("finding 2521"); results on the ticket. **Not played** (s2172, s2066). Needs a peer rebuild.
