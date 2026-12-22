# 866. The NPC you were talking to walked off when the simulator restarted

- **Where:** `server/src/core/quests.ts` (`holdForDialogue`), `server/src/server.ts` (`onHolderGained`); on the sim peer
  `openmw/files/data/scripts/mp/actors.lua` (`MP_ActorAI`).
- **Who is affected:** a player with a conversation, a shop or a trainer's list open when the simulator starts again.
  With several simulators (off today): also when the area passes to another one.
- **Severity:** low. The conversation itself, its topics and its purchases go on.
- **Ticket:** OT3-2266.

## What a player sees

The window is open, and the NPC goes back to its rounds: it walks out of the shop or down the street while you
read. Everybody else sees it leave too.

## Cause

The game does not pause for a conversation here, so the simulator parks the NPC for as long as somebody talks to it.
The order went once, to the simulator that held the cell at that moment.

## Fix

A simulator that is given a cell is told who is in a conversation there. It waits for the NPC like the fights and
follows of finding 862. It does not turn the NPC to the talker again: that is a move, measured from the place the
game files give, and it would undo the place the NPC has just been put back to.

## Not covered

A conversation with a private copy (after a private fight) is told too, but the order is lost if the copy has not been
stood up yet.

## Proof

- `server/test/peerfights.test.ts` "in a conversation": failed before the fix; one that had ended is not told.
- Lua runner "finding 866": failed before the fix.
- Not run with a real simulator, and no scenario written: s119 kills the simulator and s1338 keeps a follower across
  that; a talk held open through it would show this.

Needs the peer image (server and peer Lua).
