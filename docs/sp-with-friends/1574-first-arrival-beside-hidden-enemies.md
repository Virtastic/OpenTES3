# 1574: on a character's first arrival some hidden enemies stand on the simulator for a moment

- **Where:** the simulator's copy of an actor whose own script hides it by something other than a quest stage (a global, another actor's local, the
  other half of an `else`). **Status:** measured, left as it is.
- **Who:** each character once per place, when somebody else already has the place loaded. **Severity:** low.
- **Ticket:** OT3-2989.
- **Script classes:** the same with the switch on and off for 17 of the 19 kinds: with it off the simulator runs these scripts but skips their hide
  (`selfGates`). Only the two skeletons of the Sandas tomb are new with the switch on.

## Which

Counted by playing every retail script on a placed actor in a new game. Fight 90 or 100, hidden at once, and not in finding 1570's rows: ten Nords of the
Raven Rock mine, the two kinds of plaza fabricant (8 placed), the spriggans 2 to 4 of CO_10, the ten plague rats of the Telvanni underworks, the witch at
the altar of Thrond, the two skeletons of the Sandas tomb. Banden Indarys, Raynasa Rethan and Reynel Uvirith do not belong here: they stand from the start for
whoever is not of their rival house.

## How long, and can they strike

- The page hides them in its first frame and reports it; the server files it as that character's own, for good. In a log of a played game the hide came
  0.17 s after the arrival in the plaza. That is one arrival. Outdoors one hide came 7 s after the player had entered the cell next to it.
- An actor looks for somebody to fight once a second (0.75 to 1.25 s), so in 0.17 s about one in six looks at all.
- A fight that has begun ends when the hide arrives: the two are then in different worlds (`aicombat.cpp`, `phasesMeet`).
- Distance from the nearest door's arrival point: two rats 226 and 284 units, the other rats 614 and more, fabricants 653, Nords 1,076, spriggans 1,079,
  skeletons 1,260, the witch 4,992. None can reach a player from there in that time.
- If nobody has the place loaded, the simulator has to load it first; the hide is there before that is done. This is read, not measured.

Nobody has been seen struck this way.

## Why there is no change

The server could file these hides itself, as finding 1570 does. But a character who has had one of them brought back has no record of that today: showing takes
away their own hide and leaves nothing. With a hide for everybody underneath, the witch at the altar would vanish for a character at BM_WolfGiver 20, and
her script never shows her again. That needs a pass over the stored characters first, and what it would mend is a sixth of a second.
