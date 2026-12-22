# 1120: a strong potion the player brewed was refused by the server and gone at the next login

- **Where:** `server/src/core/recordschema.ts` (a made record's limits), `server/src/core/m7.ts` (`recordCreate`),
  `server/src/core/playerstate.ts` (`handleActiveSpells`, `newBase`).
- **What:** the server held a brewed potion to the spellmaker's limits: magnitude 100, 1440 seconds. Alchemy has no such
  limit in the game. A stronger potion was refused as "beyond caps": it got no server id, so it worked on the player's own
  screen only, could not be shared, and was gone after the next login. Nothing told the player.
- **Reproduce:** brew Night Eye or Light at Alchemy 41 with a master's mortar (51 with a journeyman's, 21 with the secret
  master's; Intelligence 60, Luck 40), or Fortify Fatigue at 66 with the secret master's. Or drink a few Fortify Intelligence
  potions and brew another one: the second brew of the loop is already over 100.
- **Who:** every alchemist from the middle of the game on, and everybody who uses the alchemy loop. No such refusal in the
  live log of the last 400 hours: nobody there had brewed one yet. **Severity:** high: the item is lost.
- **Cause:** one limit for all made records. The engine makes a potion from Alchemy, Intelligence and Luck (with what
  fortifies them), the mortar, and the base cost of the effect, and that cost is 0.2 for Night Eye and Light. Two later checks
  would have hit the same potion: the budget of effects sent to the simulator (two strong potions in ten seconds used it
  up), and the magicka maximum, which may grow to five times the stored Intelligence only.
- **Fix (OT3-2158):** `server/src/core/brewlimit.ts` works out the strongest potion this character can brew, with the
  engine's formula, the stored skill and attributes, and the player-made potions and spells running on them. Each running
  potion was judged the same way when it was made, so a loop is followed link by link. The limit is never lower than the old
  one. A strong potion counts as 100 in the effect budget, and the magicka maximum may follow a brewed Fortify Intelligence.
- **Still refused:** a potion stronger than that. The limit leaves 100 points of Alchemy for worn gear and retail effects,
  so a forged potion can be somewhat stronger than an honest one. Over magnitude 10,000 every potion is refused, the honest
  end of a very long loop too.
- **Not changed:** the server lowers a potion's value to 2000 gold (an economy rule).
- **Proof:** `server/test/strongpotion1120.test.ts`: 5 of 6 tests fail without the fix; the sixth checks that a forged potion
  is still refused. Server rebuild only. No scenario has run.
