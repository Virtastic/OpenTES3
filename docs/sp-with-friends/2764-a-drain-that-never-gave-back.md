# 2764: a Drain on an enemy or companion could keep its points for good

- **Where:** `scripts/mp/actors.lua` (`effectsDelta`, new `effectsToPutBack`, `applyEntryState`), `scripts/mp/variants.lua` `copyState`,
  `scripts/mp/companion.lua` `mpSetStats`, `scripts/mp/shared.lua` (new `putBack`).
- **Who:** whoever is under a Drain Health, Magicka or Fatigue and is not a player: enemies, and companions an enemy has drained. **Severity:** low.
  Ticket OT3-3723. The live release has it. Found and judged by reading; nobody has reported it.

## What the player notices

A Drain takes points for a time and gives them back. When the simulator started again while one ran, a companion could come back with less health than
before, and it stayed so until they were healed.

## Cause

The simulator saves an actor's bars as they stand, with the points of a running Drain missing, and beside them the Drain with the time it had left
(OT3-278). Three things were wrong with taking both up again:

1. A Drain with five seconds or less was not saved. Its points were missing from the bar and nothing gave them back.
2. The effect was put on at once, the bar was written by the actor's own script a frame later. Awake, the Drain acted first and the bar was then written over
   it, which is right. Asleep (nobody near: such an actor takes a step only every few frames) the bar could come first, and the points went twice and came back
   once.
3. When the same simulator took a place up again, the actor could still be under its own Drain. A second one was put on beside it, and both gave back.

The copy of a private fight went the same way (finding 864). For the player's own body this was finding 1126.

## Fix

One event carries the bars and the effects to the actor's own script, each effect with the points it holds. The script leaves an effect that still runs on this body
alone. For the others it writes the bar without their points first and puts them on after, so it no longer matters whether the actor is awake. A Drain or Fortify of a
bar is saved to its last second.

A first form of this mend (61f60101b) took the points out of the bar and left the two steps as they were. That was wrong for every actor that is awake: it would have been
given the Drain's points. It was never run or built.

The second reader found two holes in the second form (7422c28f1), both mended: a wounded companion under a Fortify Health could have been put back with a health under 1, which is
death to the engine, and what a potion or an ingredient holds was not known, for it is in no list of spells. The name of such an effect is now saved with it.
His third point: with a Drain and a Fortify of health on one body the Drain could act first and end in the same death. The Fortifies are now put on first.

## What is left

- A Fortify of a bar is handled the same way. Many of the game's people know such a spell, but the engine's AI never picks a spell for it.
- Somebody whose health was all the Fortify's is put back with 1 point of their own, a few more than they had.
- Six people and creatures wear a Fortify or a Drain for good (Soscean's cuirass, 50 health). Whether a body of theirs that is made anew counts it twice is not
  read to the end.
- The places are saved every five seconds. A Drain that began after the last save is not in it when the simulator dies without a word.

## Proof

Lua runner, sixteen checks "finding 2764", one of them on the order in which the actor's own script writes; run green on 27 December. Not played. Needs the peer built again (its Lua).
