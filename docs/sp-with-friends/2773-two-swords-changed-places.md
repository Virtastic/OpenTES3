# 2773: a thing just picked up and an equal one laid down at once changed places

- **Where:** `server/src/core/playerstate.ts` (`gainsBefore`), `server.ts` (`dropState`, `debitInventory`).
- **Who:** everybody who has a worn, charged or filled thing and picks up an equal one. **Severity:** low, rare (two seconds). Ticket OT3-3812. The live release has it.

## What the player notices

You carry a worn sword, take a new one of the same kind out of a crate, and drop one of the two at once. The new one lies there as worn as your old one,
or the one you keep takes over the wear of the one you dropped. It can be the charge of a ring or the soul in a gem as well.

## Cause

What a page has just picked up stands beside the character's record as a bare count until the next pack, up to two seconds later. A drop was judged by the
stacks of the record alone, and paid for with the bare count first.

## Fix

Before a drop or a put is judged, what is known to be the character's among the bare count goes into the record, as a thing that is new. From there the
rule for two stacks works, as it does two seconds later. Only when the record holds a stack in a state of its own; else nothing changes. Server only.

The first run showed one thing more (`server/src/core/dropstate.ts`, `nearest`): a stack without a figure, which is as new, counted as near to what was laid down as the worn stack itself, and the later one won. The worn sword lay there, and the record kept its wear for the new one.
Such a stack is now as far away as a full one is.

## What is left

A thing taken from the ground with the inventory open is not among what is known in this way, and waits for the next pack as before.

## Proof

`server/test/changedplaces2773.test.ts` (five cases) and `dropstate.test.ts`, run, green, 27 December. Not played.
