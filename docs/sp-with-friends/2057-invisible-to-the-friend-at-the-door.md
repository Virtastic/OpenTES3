# 2057: a creature that came through a door was invisible to a friend who had never been in the room it came from

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`MP_ActorCellChange`), and what the server tells with it (`server/src/core/worldstate.ts`).
  **Ticket:** OT3-3132.
- **Who:** whoever waits outside, or in the next room, while a friend comes out with something behind them. **Severity:** high.
- **Live:** yes, 8093645c has it.

## What

A page can name a placed creature only once it has loaded the room the game's files place it in. When a creature goes through a door, everybody who sees
either side is told. A page that had never loaded that room did not know the creature, dropped the message without a word, and dropped every place the
creature was said to be at after it. It stood, walked and struck beside the friend, unseen, until the friend left the room and came back.

Seen with a rat under Command Beast (s1982 on 60271e3a, 2026-12-23): on its owner's screen, not on the friend's for 30 seconds. From the code the same
holds for an enemy that chases somebody out of a cave to a friend at the entrance, and for a companion fetched from a house. Those two were not played.

Creatures from a levelled list, which many of a cave's enemies are, had the same gap for another reason. The server gives each a number, and tells it to
the pages that see the cell it was spawned in. When it crossed into another cell, those who saw only the new cell were not told. The same outdoors, for one
that walks into a friend's nine cells from beyond them. Seen in the server test, not played.

Not touched by it: whoever comes into the room later (finding 048).

## The other way round

A creature that goes INTO a room the friend has never loaded, and comes out again, is right: the friend's page has its body by then, and moving it loads
the other room. Checked in the Lua runner.

## Fix

A page that does not know the creature loads the room it came from, once, and then carries it to where it stands. The server adds the creature's home when
that is not the room it just left (out of a cave by way of a second one). A spawned creature is placed, where it stands now, for everybody who sees the cell
it comes into and did not see the one it left.
One made for a single player (OT3-3158) is placed for that player, whose page may be new; whoever else sees it is told in its own way (finding 744).

## What it costs the friend who waits

The list of things in that room is read, no models and no pictures: a part of what every door does. The largest cave has 763 things (Vassamsi Grotto),
half of all rooms have 135 or fewer. Not measured yet. The page now says how long it took ("came out of ..., which was not loaded here: loaded in ... ms"),
and s1982 fails if the largest cave would take 500 ms or more at that rate.

## Proof

Lua runner "Finding 2057" and `awayhome.test.ts` (both failed before). **Needs:** an engine rebake (client Lua) for placed creatures, the server for spawned ones. `s1982` plays
it with two clients. **Played with the fix** on 65b8c54f, 24 December, WebGPU, script classes on: PASS, the friend saw the rat
(`n0door-on.out` line 112). That is the placed creature; a spawned one, an enemy in pursuit and a companion were not played.
