# 862. A new simulator reset the NPCs: wounds, places, anger and companions' orders were lost

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`MP_ActorAuthorityGrant`, `MP_ActorAI`, `snapshotCell`),
  on the sim peer.
- **Who is affected:** everyone, each time the simulator starts again: a crash, a kill for memory, a hang that the
  server ends, and every deploy.
- **Severity:** high. An enemy two blows from death is whole again. An NPC a quest made hostile is friendly,
  one that walked somewhere stands on its first spot, a companion does not follow.
- **Ticket:** OT3-2118. OT3-467 made the server keep this state; it was proven with unit tests only.

## Cause

The server tells a new peer which places to load and grants it their cells in the same pass. Naming the places
only asks the engine to load them. Until that is done, no reference to an NPC in them resolves. The grant
carries the last snapshot of each cell, and the claims (who follows whom, who fights whom) come right after it.
Every entry for a living NPC was looked up once, not found, and dropped.

Up to 5 s later the peer sent its own snapshot of a cell that had nobody in it, or had everyone as the game files
have them. That replaced the good copy on the server, so nothing could be put right afterwards.

The dead had this fault before (s157) and got a retry of their own. A companion away from home was also handled
(finding 048), but its health and mood were sent to a body whose scripts did not exist yet.

## Fix

What the grant and the claims say about an NPC that is not here yet is kept with the held cell. When the NPC
becomes active, it gets its place, bars, mood, travel and effects, and then its claims. For the next three frames
it is not sent to anyone, so its first values are never seen. A snapshot sent before that repeats what is still
waiting. An NPC that died after its last snapshot is laid where it was last seen and does not get its health back.
A fight whose player has no body on the peer yet waits for the body for up to a minute.

A peer that already has the cell loaded does what it did before.

## Proof

- Lua runner, "finding 862": the empty snapshot, the lost place, health and mood, the late death, the fight and the
  companion. All of them fail without the fix.
- The load order was read in the code (`Scene::setSimAnchors`) and fits the live log, where all grants come within
  two milliseconds of the anchors. No real peer has run this yet: **s2013** does (one blow that kills only a
  mudcrab that kept its wounds; a townsperson would become a private copy, finding 864).

Needs the peer image (peer Lua).
