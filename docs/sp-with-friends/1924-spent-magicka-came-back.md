# 1924: Spent magicka came back on the bar and paid for another spell, and a potion's healing went and came again

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`notePeerBars`, the new `shownBar`), `player.lua` (`MP_SelfStats`).
- **What:** the simulator reports your bars up to four times a second, and your page wrote each report over the bar as it was. A report made before the simulator had heard of your spell or your potion put the old figure back, until your
  own word had been there and back.
- **Seen as:** cast, and the magicka is full again for a moment. At 500 ms there and back that is long enough for the next cast: 60 magicka paid for two spells of 50. Drink, and the health falls back to what it was, then rises again.
- **Who:** everybody who casts or drinks in a fight; the free spell only over a slow line. **Severity:** medium. **Live:** the same code is in the live build (8093645c), by reading.
- **Reproduce:** Lua runner, the checks "finding 1924": the real `identity.lua` against the sums of server and simulator at 100, 250 and 500 ms. Old code: the magicka is back for 8, 8 and 15 frames of 30 a second, two casts at 500 ms; the
  health falls back to 50 at all three.
- **Fix:** what you spent or gained stays on the bar until the simulator's own bar has moved by it, for 2 s at most. A blow meanwhile shows at once, death always does, and what the server refuses goes after the 2 s.
- **What stays:** if a blow and your healing reach the simulator between the same two reports, the bar can stand too high by the size of that blow, for 2 s at most.
- **Proof:** Lua runner (six of the nine checks fail with the old `identity.lua`). Not seen in a running game.
- **Needs:** engine (client Lua). **Ticket:** OT3-3106.
