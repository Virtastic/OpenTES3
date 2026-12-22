# 1025. Players who waited for an area filled the world

- **Where:** `server/src/net/connection.ts` (the valve's refusal), `server/src/core/resume.ts`.
- **Who is affected:** everybody who comes on a full evening, when people play in many separate places.
- **Severity:** high at 256 players with one sim peer, none below the limit.
- **Ticket:** OT3-2492.

## Cause

Two rules met. When the sim peer has enough areas, the valve sends a newcomer who would open another one back to wait,
and keeps a resume ticket for them. Since finding 1257 such a ticket also keeps a place in a full world for two minutes,
meant for a player whose line dropped. The client dials every 4 to 8 seconds, and each dial renewed it. So everybody who
waited counted as a player in the world. Somebody on the way to a town, whom the valve always lets in, was told "The
world is full" while places were free, for as long as the others waited.

## Fix

Being sent away by the valve takes no place. A player who came back to a place kept for them keeps it for the rest of
its two minutes.

## What stays

Who waits at the valve has no number in line, and does not come before somebody in the line of a full world.

## Proof

`simadmit.test.ts`, on the wire: a world for two, one player in it, one waiting at the valve; the next one goes where the
first stands and gets in (refused before). `worldline.test.ts` and the resume tests pass.

Server only: no engine rebake, the peer image carries it.
