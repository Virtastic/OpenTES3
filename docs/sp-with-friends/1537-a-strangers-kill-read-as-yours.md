# 1537: a stranger killed somebody named before your eyes, and for the rest of the session you had done it

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`actors.deathCounted`).
- **Who:** anybody who watches a stranger, not of their party, kill somebody named, or comes to where he lies. **Severity:** medium, rare.
- **Ticket:** OT3-2880. Found in the review of finding 1465.

## What the player sees

Lines that ask "is he dead" (`GetDeadCount`, the Dead filter of a dialogue line) answer yes, for a kill that is not
theirs and for somebody who may still stand in their own world. After the next login they answer no again.

## Cause

The server tells a bystander that a death is not theirs (`KillNotCounted`, or an `ActorDeath` marked mute), so that their engine adds none
at the end of the fall (finding 1465). The page passed that on only for a record the server had given a number for.

- **A bandit or a rat:** there is a number as soon as the character has killed one.
- **Somebody named:** he dies once, so there is none. The engine added its own 1, and the beat that puts the server's numbers back
  every half second knows only records that have one.

A test of 1465 held this up as wanted ("a record without a number is the engine's to count").

## Fix

The condition is gone. All three callers know that the death is somebody else's, or that its number comes with it or came at login. A
fall about which the server says nothing still counts by itself, as finding 1465 needs it: that is decided in `Actors::notifyDied`, which is untouched.

## Proof

- **Lua runner:** three checks (a stranger's kill, a muted death, a body that lay there already), failing before, passing now; the checks of 1465 beside them pass.
- **By reading only:** the engine's side (`killcount1465.test.ts` covers `notifyDied` with a marked body).
- Not played. It needs the engine built again (client Lua).
