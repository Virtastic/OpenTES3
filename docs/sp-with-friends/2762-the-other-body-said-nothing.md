# 2762: whoever joined or left a party in a room kept the old body's wounds, clothes and temper on the screen

- **Where:** `scripts/mp/actors.lua` `catchUpCell` (new: `differs`, `worldChanged`), `scripts/mp/variants.lua` `broadcast` (new: `catchUp`,
  `sayAgain`, `hadCopy`), `scripts/mp/global.lua` `MP_AvatarPhase`, `scripts/mp/puppet.lua` `MP_Stats`.
- **Who:** friends whose quests differ in the place they stand in, or who come to a running private fight. **Severity:** low. Ticket OT3-3709.

## What the player notices

Somebody stands there twice on the simulator when two worlds differ: the one everybody shares, and a copy for the friends' world. On the screen it is one
person. Join the leader in the room, leave them, or walk in on their fight, and that person changes over, but looks as before:

- the health bar of the other one, until the next blow makes it jump;
- the other one's clothes and weapon;
- the other one's temper. Who fought your friends still counts as fighting on your page after you left: no talk, and no rest beside them,
  until the friends' fight is over;
- a friend who comes in to a private fight sees the opponent whole and unmagicked, whatever the fight has done so far.

A wounded person nobody has a copy of was shown whole to a newcomer as well.

## Cause

The simulator says bars, clothes, mood and magic when they change, and says them again only when a player comes into the cell. That second telling
(backlog 142, findings 516, 610, OT3-1453) knew the shared bodies alone, not the copies, and never the bars. And whoever sees another world without
changing the cell is no newcomer: nothing was told at all.

## Fix

- A newcomer hears the copies too, and the bars of whoever is hurt.
- When a player's world changes where they stand, the simulator says again the copies, the bodies they stand for, and those that only some worlds have, in the
  cells in sight. Nobody else: the rest is the same in both worlds.
- A copy that is made while another copy of the same person stands there, or has just gone, says its mood with its first word, and its wounds as old ones
  (not the blow that made it): whoever left the friends hears of their new world before their own copy stands.
- Bars said again carry `again`: an old wound, no thud and no flinch (as finding 1900).

## What is left

Outdoors, when the two worlds differ in the next cell but not in the one the player stands in, it is said as they walk over the border.

Somebody joins in whose own world the person is dead, while the leader's copy lives. The page hears that he lives again through the queue of the cell, and the bars by
another way. Should the bars come first, the page stands him up by itself, his script's counters at 0 (as in finding 2627). That could happen before by chance, and
needs a queue that is slower than the simulator's next word. Better: tell the simulator of the player's new world after the changes of that cell are out.

## Proof

Lua runner, "finding 2762" (21 checks, run green on 27 December). Found by reading; not played. Needs an engine rebake and a peer build. The live release has it.
