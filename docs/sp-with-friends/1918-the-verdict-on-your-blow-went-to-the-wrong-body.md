# 1918: On a slow line the verdict on your blow went to the wrong enemy, or to nobody

- **Where:** `openmw/files/data/scripts/mp/combat.lua` (`onSelfBlow`), `puppet.lua` (`mpBlowLanded`, `mpBlowMissed`), `global.lua` (`mpAvatarBlow`), `server/src/core/playerstate.ts` (`handleAvatarBlow`).
- **What:** the simulator rolls your blow and tells you "hit" or "miss" (OT3-1093), but not whom it was about. Your page kept one thing in mind, the last body your swing met, and gave the verdict to that one. When the next swing
  comes before the first verdict is back, it takes that place: the first verdict goes to the second body, and the second verdict finds nothing. A verdict later than 1.5 s was dropped as well.
- **Seen as:** a miss with no sound, or the sound of a miss from the enemy beside the one you struck. And a hit that a client-class script on the struck body (`HitOnMe <weapon>`, OT3-339, OT3-1167) never hears of.
- **Reproduce:** two swings half a second apart at two enemies, verdicts 0.7 s after each: the old code gives `rat: missed` and nothing else; right is `guard: missed, rat: landed`.
- **Who:** whoever fights over a slow line with a fast weapon. A good line loses nothing. **Severity:** high for the quests that ask `HitOnMe`, else looks and sound only: the damage itself was always right.
- **Live:** the same code is in the live build (8093645c).

How many verdicts were lost, and how many went to the wrong one of two enemies (a small model of the pairing alone, 6 runs of 5 minutes):

| line | a blow every | lost | wrong body, of two enemies |
|---|---|---|---|
| good | 0.5 s and slower | 0 % | 0 % |
| 250 ms there and back, 3 % lost | 0.5 s | 28 % | 22 % |
| 250 ms there and back, 3 % lost | 0.8 s | 12 % | 7 % |
| 250 ms each way, 3 % lost | 0.5 s | 30 % | 37 % |
| 250 ms each way, 3 % lost | 0.8 s | 29 % | 22 % |
| 250 ms each way, 3 % lost | 1.3 s | 15 % | 9 % |

- **Fix:** the simulator says whom the blow struck (content ref, net id, or the player's id), the server passes only that on, and the verdict goes to that body. If it is not in view, nobody answers for it. A body counts how many of your
  swings wait for a verdict, so two hits under way both land for `HitOnMe`. An actor that has no name on the wire yet is still guessed as before.
- **What stays:** the verdict comes one round trip after the swing. If you change weapon between a swing and its verdict, `HitOnMe` hears the newer weapon.
- **Proof:** Lua runner, the checks "finding 1918" in `run.lua` (the first of them, run against the old `combat.lua`, gives the wrong answer above); `server/test/avatarblow.test.ts`. That the simulator names the right body is only read. Not seen in a running game.
- **Needs:** engine (client Lua), peer image (its Lua) and server. Any one of them older: the guess, as before. **Ticket:** OT3-3088.
