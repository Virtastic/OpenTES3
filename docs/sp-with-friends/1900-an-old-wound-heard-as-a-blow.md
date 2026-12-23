# 1900: an old wound of somebody you have just met was heard and seen as a blow landing now

- **Where:** `scripts/mp/puppet.lua` `MP_Stats`.
- **Who:** everybody who logs in, reloads or comes through a door where an NPC or a creature is wounded. **Severity:** medium.
- **Ticket:** OT3-3004. Part of "crazy noises when we load in".

## What the player notices

You arrive. Somebody who was hurt minutes ago jerks and gives the thud of a blow, though nobody is near them. Where a fight has been, several do it.

## Cause

A body is made with its record's full health. The simulator sends an actor's bars only when they change, so the first report comes at some moment after
the arrival, and it is lower than what stands here. The page took every lower number for a blow. Friends' bodies were mended in OT3-2718 and blood was
already held back; NPCs and creatures still made the sound and flinched.

On a slow computer the first report comes long after the loading screen has gone, so its silence (finding 580) does not cover it.

## Fix

The first bars a body hears of set its health and nothing else, unless the blow is of this moment: the simulator names where it landed (`hit`), we struck at the
body ourselves within the last second, or it is their death. Every later loss is heard as before. What wounded them is still noted for the scripts that
ask (finding 639).

## What is left

The first blow after we came that is a spell's harm by somebody else, with no contact point, makes no thud. The spell's own sound plays.

## Proof

Lua runner, "finding 1900": four checks, two of which failed before the mend; the other two hold a blow that lands now and our own first blow. Found by
reading, not heard in a game. Needs an engine rebake (client Lua). The live build of 9 December has the fault.
