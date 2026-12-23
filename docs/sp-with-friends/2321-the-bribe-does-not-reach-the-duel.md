# 2321. The bribe to Ra'tesh does not reach the duel: Karrod fights at full strength

- **Where:** `copyState` in `openmw/files/data/scripts/mp/variants.lua` (the private copy), and the first seconds of a new simulator. **Ticket:** OT3-3355.
- **Who is affected:** whoever bribes Ra'tesh before the duel with Karrod (`TR_Champion`), always; after a restart also the other people a script has
  weakened or strengthened for good (Mastrius under his curse, Falco, the masters of the vampire clans).
- **Severity:** low. The duel can be won all the same, it is only harder than what was paid for.
- **State:** open, for after Christmas. Nothing was changed.

## What

Karrod's script answers the bribe once: 40 less strength, 30 less speed, 20 less in three skills, and his healing is taken away. It remembers that it did.

1. **Without any restart.** The order goes to the Karrod everybody sees. When the duel begins, the player gets their own Karrod, made from the game's
   record. The copy takes over his bars, his dress and the spells he was given. Attributes, skills and a spell that was taken away are not taken over.
2. **After a new simulator** (alone, or with the server) everybody is made from the record again, and the script does not ask twice. Finding 147 names
   this as its residual.

A friend whose page runs the script when their own copy stands there already does reach the copy, until the next restart.

## Evidence

On the real server with a model of the simulator: one player, and two friends. The two orders and the attack go out, and the copy is there. Then a new simulator
comes: the copy is there again, and no order goes out for it in nine seconds. After an orderly stop and start of the server, with both friends back, the attack is
ordered again for each, the lower strength and the spell are not. That the copy does not take over the attributes is read in `copyState`, not played in the game.

## How it could be mended

Finding 900 has the pattern: the dead ash vampires' toll on Dagoth Ur goes along with the row of the copy (`weaken`) and is laid on each new body once. The same row
could carry what scripts have asked for on this person, for this character. The danger is to lay it on twice, so that Karrod ends with no strength at all. That is why it is not for
the week of the release.
