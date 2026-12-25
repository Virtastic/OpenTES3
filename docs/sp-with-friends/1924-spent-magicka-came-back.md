# 1924: Spent magicka came back on the bar and paid for another spell, and a potion's healing went and came again

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`notePeerBars`, the new `shownBar`), `player.lua` (`MP_SelfStats`).
- **What:** the simulator reports your bars up to four times a second, and your page wrote each report over the bar as it was. A report made before the simulator had heard of your spell or your potion put the old figure back, until your
  own word had been there and back.
- **Seen as:** cast, and the magicka is full again for a moment. At 500 ms there and back that is long enough for the next cast: 60 magicka paid for two spells of 50. Drink, and the health falls back to what it was, then rises again.
- **Who:** everybody who casts or drinks in a fight; the free spell only over a slow line. **Severity:** medium. **Live:** the same code is in the live build (8093645c), by reading.
- **Reproduce:** Lua runner, the checks "finding 1924": the real `identity.lua` against the sums of server and simulator at 100, 250 and 500 ms. Old code: the magicka is back for 8, 8 and 15 frames of 30 a second, two casts at 500 ms; the
  health falls back to 50 at all three.
- **Fix:** what you spent or gained stays on the bar until the simulator's own bar has moved by it, for 2 s at most. Death always shows, and what the server refuses goes after the 2 s.
- **Health is careful:** when a report says less than the one before, it is shown as it is told, without the healing we hold: that report may have the healing in it already. The first commit (4f3d904b2) went on holding: with a potion of 40
  and a blow of 45 in the same quarter of a second the bar could say 45 for up to 2 s when 5 were left, and in a fight on a good line, healing under blows, up to 4 s with
  too much. Now it is as long as before 1924 (0.3 s, the time of a report). So a potion's healing can still go and come again if a blow lands in that moment, as it did before.
- **What stays:** a blow of exactly the size of the healing, between the same two reports, leaves the simulator's figure as it was, and the bar too high by that much for 2 s at most. Nothing in the report tells it.
- **Proof:** Lua runner (at each speed of the line: the spell, the potion, and a blow at 41 moments around the potion; the first two fail with the old `identity.lua`, the third with the first commit; and healing under blows on a good line). Not seen in a running game.
- **Needs:** engine (client Lua). **Ticket:** OT3-3106.
