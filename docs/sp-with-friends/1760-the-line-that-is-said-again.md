# 1760: a script's line that is said again used up what its actor may be told in a minute

- **Where:** `server/src/core/scriptorders.ts` (the allowances of `handle`). Only with script classes on.
- **Who:** everybody whose follower arrives after a walk of a minute or more; with friends too, though less surely, as the repeats spread over them. **Severity:** medium: a small thing is lost, but
  nearly every time, and for good.

While a condition holds, a script says its line in every frame. The page repeats it to the server every ten seconds, and that counted. Six repeats
are all one actor may be told in a minute, sixty all that one player's scripts may order. The next order, the one that changes something, was
dropped (`world.script_order_dropped`, `why=rate`), and a script says that one once.

| scene, counted from the script | standing orders | what was dropped |
|---|---|---|
| 25 follow scripts (Itermerel to Pelagiad, Madura, Huleeya, Tarvyn and others): `SetHello 0` while they follow you | 6 of 6 a minute for that person | `SetHello 30` on arrival: they never greeted anybody again |
| the ten vampires of Ashmelech on the hunt (`VA_VampHunter` 110): `SetFight 100` | 60 of 60 a minute for the player | whatever another script ordered in that minute |

- **Fix:** an order that says what the actor was last told is no new claim. It has an allowance of its own, 120 a minute, and costs the others
  nothing. That holds for each friend whose page says the same line. It is still sent on, because the simulator may have started again and lost it. The limits for orders that change something are the same.
- **Proof:** `server/test/standingorder1760.test.ts`: the walk and Ashmelech, each alone and with a second character, and a
  page that floods (held as before); the old code fails the walk and Ashmelech alone (not run there with a second one). On the real server both scenes at once for 75 s, one player and four friends: the old code
  dropped 19 orders in the two runs, `SetHello 30` among them both times, the new one none. The pages and the simulator were bots, no engine ran.
- **Needs:** server. **Ticket:** OT3-3080.
