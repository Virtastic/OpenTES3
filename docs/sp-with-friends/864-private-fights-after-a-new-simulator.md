# 864. A private fight started over at the wrong place after the simulator restarted

- **Where:** `server/src/phase/variants.ts` (the row a peer gets for a private copy), `server/src/core/worldstate.ts`
  (`noteCopies`); `openmw/files/data/scripts/mp/variants.lua` (`trySpawn`, `copyState`), on the sim peer.
- **Who is affected:** a player, or a party, in a private fight or a private escort when the simulator starts again (a
  crash, a kill for memory, a deploy). With several simulators (off today): also at a handover of the area.
- **Severity:** medium.
- **Ticket:** OT3-2172.

## What a player sees

A blow at a townsperson or a quest opponent makes a copy of them for that player or party. After the restart:

- the opponent jumps back to where the original stands, however far the fight had moved;
- it turns on whoever struck first, although it was fighting a friend, or had been calmed;
- or it does not fight at all, if the player's body was not on the new simulator in that very moment;
- a Paralyze or a Drain on it is gone, and so is what a script had changed about its mood;
- one its own script had raised from the dead cannot be killed for credit any more.

Its health was kept before this fix.

## Cause

Of a copy the server kept the health and the first opponent. It was left out of the 5 s snapshot on purpose (that is
the shared world's), and nothing else carried its place or state. The death numbers of a copy start at 1 on every
new body, and the server still held number 1 from the first life, so the second death counted as said twice.

## Fix

The 5 s snapshot carries the copies beside the shared actors (`copies`): place, own mood where it differs from the
original's, timed effects. The server gives them back with the copy's row, and with them whom it was last reported
fighting. `false` means it had stopped. The new peer waits up to a minute for that player's body. A place under the
original's floor is not used, as for shared NPCs. A resurrection starts the death count again.

## Not kept

What the copy picked up or used in the fight, and a spell in the air.

## Proof

- `server/test/phasevariants.test.ts` "finding 864" (two tests) and Lua runner "finding 864": they fail without the fix.
- Not run with a real peer. **s2014** is the play: a private fight 900 units from the original's place, the peer is
  killed, the same wounded opponent goes on there, and it dies for that player alone.

Needs the peer image (server and peer Lua).
