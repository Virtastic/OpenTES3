# 2063: A thing taken from somebody knocked out was rolled as a pickpocket on the simulator

- **Where:** `openmw/files/data/scripts/mp/pickpocket.lua` (`MP_PickpocketRoll`).
- **What:** whoever lies knocked out notices no hand in their pocket: the original rolls no dice for them, and neither does the page (`PickpocketItemModel::onTakeItem`). The server has the simulator check every such take, and that check rolled as if
  the victim stood there awake.
- **Who:** nobody loses anything today: the check only observes (`[limits] pickpocketCheck`). **Severity:** low. It matters for the step to `enforce`, which waits for a playtest without a false refusal: the tally held false detections for honest
  players, and with `enforce` they would be refused what they took.
- **Live:** the same code is in the live build (8093645c), by reading.
- **Fix:** no dice for a victim who is on the floor.
- **What stays:** a victim who gets up between the take and the check, a moment later, is rolled as before.
- **Proof:** Lua runner, the check "finding 2063" (60 takes at 13 in 100 unseen, none may be noticed). Not seen in a running game.
- **Needs:** peer image (its Lua). **Ticket:** OT3-3161.
