# 1927: Over a bad line a full blow landed with no strength, and of two blows let through together the first was lost

- **Where:** `openmw/files/data/scripts/mp/avatar.lua` (`strike`, `mpAvatarInput`), on the simulator.
- **What:** your body on the simulator strikes your blows and looses your arrows. How hard depends on how long you held the button, and that was counted from when the press and the release arrived. A line that stalls lets both through in
  one moment: the arm was drawn right back on your screen, and the body gave a tap. When two blows came through together, the second took the place of the first.
- **Who:** whoever fights over a line that loses packets, with any weapon you hold back to strike hard, bows too. **Severity:** high: the damage is really lost.
- **Live:** the same code is in the live build (8093645c), by reading.
- **Reproduce (model):** `wasm-build/lua-tests/badlinefight.lua`: the real `strike`, a body with a swing's times, a full blow every 1.3 s, 6 runs of 2 minutes.

| line (there and back) | blows struck, before | now | full blows with next to no strength, before | now |
|---|---|---|---|---|
| good; 100 ms, 2 % lost | 548 of 548 | 548 | 0 % | 0 % |
| 250 ms, 2 % lost | 548 of 548 | 548 | 1 % | 0 % |
| 500 ms, 2 % lost | 534 of 548 | 548 | 10 % | 0 % |
| 250 ms, a silence of 0.8 s every 5 s | 526 of 548 | 548 | 9 % | 0 % |

At the fastest pace (a press every 0.95 s, some of them before the arm is down again) 92 % were struck on a good line and 85 % on the two worst; now 97 % on every line.

- **Fix:** each input says how long your game ran since the last one, and the button's time is counted with that. A blow that comes while the last one is still under way waits for it: one at most, only if you began it half a second or
  more after the last, and not if you put the weapon away or die. A blow struck late goes where you aimed when you let go, not where you look by then.
- **What stays:** a blow after a stall comes late by the stall and by the time you held it. The body really winds up that long, so nobody gets a hard blow for nothing. Fast clicking strikes no more often than before.
- **Proof:** Lua runner, the checks "1927" (five of the 19 fail with the old `avatar.lua`). Not seen in a running game.
- **Needs:** peer image (its Lua). **Ticket:** OT3-3104.
