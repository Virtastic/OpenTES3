# 2780. After an update, whoever's page loaded longer than two minutes was a newcomer at the login

- **Where:** `refuseFull` in `server/src/net/connection.ts`; the list is `InsideBefore` in `server/src/core/worldline.ts`.
- **Who is affected:** whoever was inside when the server stopped for an update and needs more than two minutes to load the new game: a slow line, a slow computer.
- **Severity:** high on a full evening, nothing below 20 players. Not seen live. Nothing is lost: they wait.
- **Ticket:** OT3-3722. Found by reading.

## What

A place is kept for two minutes after the server has started. Every page has to load the new engine first. Finding 2155 lets those who had been inside past the
area valve for fifteen minutes, but the door before it, at the login, did not know of them:

- **The world runs slow** (`[server] holdJoinsSimReal`, 0.95 live): from 20 players on, newcomers wait while the simulator is under the mark. It is judged from a minute after its start,
  so the door can shut just as the two minutes end, with everybody's places being loaded. It opens over 0.97; on a full evening that may be never.
- **The world is full:** their place went to the line.

Staff, and whoever has a party member inside, came in all the same.

## Fix

Whoever was inside when the server stopped has their place for the fifteen minutes of finding 2155: they pass the slow world's door, and in a full world newcomers see the place as taken.

- Never above `maxPlayers`: if the limit was lowered meanwhile, who comes last waits.
- Not for somebody who signed out on purpose, was removed or is banned, before the restart or after it. After a crash there is no list and the records are asked (finding 1564);
  a record says now that its player had signed out (`exited`, gone at the next login).
- A second stop within the fifteen minutes (another update on top, or one taken back to a build that has this mend too): who is not back yet keeps what is left of their time
  (`inside-before.json`, written at the stop, read once), at the area valve too. A server that is killed writes no such file. An older build knows neither the list nor the file:
  taking back the first update that brings this leaves the two minutes of before. The file it leaves lying does no harm: rows whose time is over are dropped.
- Who comes back as another of their own characters takes the place of the first one; not with a second tab of a character that is inside already.
- Not for somebody who had dropped out so long before the stop that their two minutes were over, nor for who was only waiting.

**The price:** in a full world somebody new waits up to fifteen minutes after a restart for the place of a person who does not come back, or came back and closed the page without Exit.
While the world runs slow the kept places count as well, so newcomers wait longer then even when it is not full. After a crash the list can be longer than the places there were: it has
everybody seen in the last five minutes. Then the first of them to come are in, up to the limit, and newcomers wait.

## Proof

`seats2780.test.ts`: a real server stopped and started again on the same data, the reconnects run out as after five minutes. A slow world with 20 inside lets the late one in, and not a
newcomer, one who had signed out, or one who was banned; a full world keeps the place and stays at its limit; after the fifteen minutes the place is free; the same after a crash;
a second stop; another character of the same account; two characters of one account at once. Written, not run.
Not played.

Server only.
