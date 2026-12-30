# 2786: the first blow on somebody peaceful went through their armour, and a first punch was struck for nothing

- **Where:** the simulator: `openmw/files/data/scripts/mp/companion.lua` (`mpForkHit`), `combat.lua` (`onForkHit`).
- **Who:** everybody who strikes a townsperson, a guard or anybody else at peace, alone or with friends. **Severity:** low. Ticket OT3-3773. Live has it.
  Found by reading. Finding 2507 had written the first half down as "what stays".

## What the player notices

The first blow at a guard in ebony takes up to four times as much as the next one. A blow that would kill without armour is held and goes through the armour (2507), so a
slightly weaker one could cost him more than a stronger one. Whoever opens a brawl with their fists has the first punch for nothing: no breath lost, no fall.

## Cause

The first blow is withheld from the person everybody shares, before armour and difficulty are reckoned, and the private copy stands up with the damage taken off. What was taken off
was the bare number. A punch takes fatigue, and only health was looked at.

## Fix

The damage is reckoned with the game's own functions, the person's armour and the difficulty, before it is told: what the copy loses is what the blow would have taken. It is also
what decides whether the blow kills. A punch is held and lands on the copy a quarter of a second later, in the way of 2507, and costs it no health on the way.

**Changes for a player:** peaceful people in armour live longer through a first blow, as in the original.

## What stays

The first blow does not wear the person's armour and gives no stagger: the copy stands up wounded. A first punch does all it does in the original.

## Proof

Lua runner, "finding 2786" (the real `companion.lua` with an armour that leaves a quarter; a miss, a punch, a blocked blow) and the punch in the bench of OT3-3227 (the real `combat.lua` and
`variants.lua`). Written, not run. Not played.

- **Needs:** a peer rebuild.
