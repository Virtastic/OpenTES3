# 1621: A slain vampire left no dust

- **Where:** `server/src/core/worldstate.ts` (`deathGift`, `openBody`, `keepKillersBody`), `server/src/persist/cellstore.ts` (`actorDeaths.gifts`).
- **What a player sees:** you kill a vampire of the Aundae, Berne or Quarra clan who attacks on sight, search the body, and there is no vampire
  dust. In the original every one of them leaves one. Sirilonwe wants three (`VA_VampDust`), Volrina Quarra one. A few pieces lie about in the
  world or are for sale.
- **Who:** everybody, alone or with friends, with script classes on (as from the Christmas release on). With them off the simulator runs the
  vampire's script itself and the dust is on its body: by reading (646), not seen in a run.
- **Severity:** medium.
- **Cause:** the dust is no part of the vampire's pack: his own death script adds it (`Vampire_Berne`: `OnDeath`, `AddItem`). The killer's page
  runs that script and reports the item. The clans' vampires are quest refs who fight in the world everybody shares (AI Fight 90), so each killer
  keeps the death as a fact of their own; an item put on somebody who is dead for them cannot stand beside that fact.
  [482](482-death-script-item-lost-from-the-body.md) lays it on the killer's own body of a private fight. For a shared body there was no such place: the
  item was dropped, and the page's own put was answered as its echo. 482 had named this as not looked at.
- **Fix:** the item waits beside the shared death (`gifts`) and is laid on that killer's own copy of the body when it is opened, or when the world
  forgets the death and the body becomes its killers' (1470, 1720). Once per item, killer and death. A body that holds as many already gets no more (646).
- **Proof:** `server/test/scriptgifts.test.ts` ("gergio": nobody had any before) and two cases in `bossbody1720.test.ts`. Two clients and a
  simulator that are played by the test; the vampire's script itself did not run. Not played.
- **Needs:** the peer image (server only). **Ticket:** OT3-3139.

## What else scripts give, with a friend beside

Counted from the scripts of the three games: 34 gifts and people that a quest or a player may need. The buy-backs of the Museum of Artifacts and
the rings that only show a burst of magic are not counted.

| What | How many | With a friend | How known |
|---|---|---|---|
| A script gives it with the stage: the shrines of Azura, Boethiah, Malacath, Mehrunes Dagon, Mephala, Molag Bal and Sheogorath, Assarnibibi, the first Hunt's ring | 9 | the friend is given one with the credit | run through the credit code |
| Koal Cave's cuirass (and the key to Menta Na, at Molag Bal's first word) | 1 | a quest's first stage is never credited: the friend gives their own wax, asks the shrine themselves | the stage: run; the script: read |
| On a body, by the dead one's own script: Rabinna, Nuncius, Stacey, the innocent of the Wolf-Giver, the vampires of the three clans | 7 | each friend who struck finds it, once | run on the server |
| On a body, by the same rule: Eno Hlaalu, Dravil Indrano, Jeleen | 3 | the same | read |
| In a chest: Maryn's in Raven Rock | 1 | together they look into the leader's; the friend's own five are there when they are on their own | run on the server |
| In a chest: Aryon's crate, Fargoth's stump, the chest of Claw and Fang | 3 | the same rule; each one's own script fills their own | read |
| Clothes, arms and ebony on somebody who lives (Varvur, Sarandas, Goval, Golena Sadri, Baslod, Uryn) | 6 | no quest asks for these from them (Carnius takes the ebony of Maryn's chest) | read |
| People a script brings: Ranes Ienith, Karrod's guard, Lucan Ostorius, Drarel Andus | 4 | Ranes: 481, 704, 1432. Drarel never comes in the original either (his ring counts a single frame, not a minute) | read |

## What scripts take, and what they lock

Counted from the scripts of the three games and from the class table. All of it is read; what was run belongs to the findings named.

| What | Scripts | Who runs it | With a friend beside |
|---|---|---|---|
| Shrines take gold, a potion, a soul gem, muck, wax or hearts | 22 | the page of whoever clicks | each pays for themselves |
| The Museum of Artifacts takes a sold piece out of the hand of whoever picks it up | 33 | the same | the same |
| Quests take a thing: the Fork, the Rusty Dagger, Goldbrand, the glove left at Ald Daedroth, the bittergreen, Volar's amulet, the Coherer, the satchel charge, the flaming eye, the seeds, the Water of Life, the writs | 12 | the same | the one who does it loses theirs. A friend who was credited keeps their own, and no script pays for it a second time (786 for Goldbrand, 1850 for the Dagger, 394 for the Coherer, 1450 for the charge, 1538 for the writs) |
| Trueflame puts its light out | 1 | the same | the same |
| Fifteen rented rooms; the doors of Velas, Sadri and Uryn; the first door of the game | 19 | the same | the lock is a fact of that player, and of who follows them for as long as they do (1185, 1411) |

Three more (two shrines and the Thieves Guild's discount) hang on nothing in the game.
