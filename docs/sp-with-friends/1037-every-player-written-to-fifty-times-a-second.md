# 1037. In a full world the server writes to every player over 50 times a second, a quarter of its work

- **Where:** `server/src/net/connection.ts` `corkTurn`; switch `[limits] crowdWriteMs`.
- **Who is affected:** everybody in a world with 150 players or more, by the server running out of time.
- **Severity:** medium at 200 players, high at 256.
- **Ticket:** OT3-2245.

## Cause

What is sent to one player within one turn of the server leaves in one write (OT3-525). In a crowd the poses of players, the poses of
NPCs, bars and events each come in a turn of their own, so everyone still got 45 writes a second at 200 players and 54 at 256 (Node
bench, three towns, everybody questing). Socket writes were the largest single cost: 23 to 27 % of the busy time.

## Fix, off by default

With 150 or more online and `crowdWriteMs` above 0 (16 is the value meant), these wait up to that long for each other: poses and bars
of others and of NPCs, others' looks, equipment, titles and effects, somebody leaving the view, presence, chat.

- **Everything else goes in its own turn as before** and takes along what waits, so the order never changes: blows, death,
  dialogue, journal, cell changes, containers, items, acknowledgements.
- **Somebody fighting waits for nothing:** a weapon drawn, a spell ready, or hurt in the last 5 seconds. The added delay in a fight is 0.
- The simulator waits for nothing, and a world with fewer players is written to exactly as before.

## Proof

`server/test/crowdwrite1037.test.ts`: which messages may wait and which may not, one by one; a fighter; the simulator; 149 players;
the switch off; and somebody sent away while frames wait still reads them.

In a crowd only the first version was measured, in which everything waited: 9,122 writes a second became 5,740 at 200 players, on
a machine too busy to compare the time. **The version described here is not measured in a crowd yet**, nor is the gain in time. Until it
is, the switch stays off.

Server rebuild.
