# 720: what a rest recharged was lost again when the pack was declared before the rest

- **Where:** `openmw/files/data/scripts/mp/global.lua` `mpInventoryOut`, `world.lua` `tickClock`;
  judged in `server/src/core/stalestates.ts`.
- **What:** an enchanted weapon, ring or amulet recharged by a rest, a wait, a trip or a jail term
  went back to the charge it had before. The rest's recharge was gone for good.
- **Evidence (live, 2026-12-18):** `state.item_state_raise_unbelieved` with
  `charge:iron sparksword:10->3.92`, and 5 ms later `time.personal hours 7`.
- **Root cause:** two beats. The client declares the pack every 2 s, and reports a rest from its clock
  tick, every 0.25 s. A declaration that fell between the end of the rest and the next tick showed
  items recharged by hours the server had not heard of. The record kept the old charge (plus the
  seconds since), and the sim peer's next item report hands the record's charge to the player's own
  item (`SelfItemStates`).
- **Reproduce:** use up part of an enchanted item's charge, rest some hours, look at the charge in the
  seconds after. Only some rests are hit: it depends on where the 2 s beat falls.
- **Who:** everyone who uses enchanted items, alone or with friends. **Severity:** medium.
- **Fix:** the clock jump is told before a pack goes out (`worldmp.tellRest`, called by
  `mpInventoryOut`). The rest is still told once.
- **Proof:** Lua runner, "finding 720" (`pack rest7` before the fix, `rest7 pack` after).
  `freshstates.test.ts` "finding 720" plays both orders on the real server: the old one gives the live
  log's three lines and hands the old charge back, the new one keeps the refill. Not run in a browser.
- **Needs:** an engine rebake (client Lua). No server change. OT3-2028.
- **Related:** 076 (the same check once counted no rested hours at all), 078, 542.
