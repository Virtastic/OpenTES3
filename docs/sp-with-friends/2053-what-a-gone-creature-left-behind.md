# 2053. What the server noted about a creature stayed when the creature was gone

- **Where:** `server/src/core/worldstate.ts`.
- **Who is affected:** nobody yet, as far as the log shows. On a server that runs for weeks: whoever meets a person or thing with a script of
  its own in a place where many creatures have come and gone.
- **Severity:** low today, medium on a world that is never emptied.
- **Ticket:** OT3-3141.

## What

A creature that a list rolls, a script places or a spell calls gets a name of its own from the server (`n:<number>`), and that name is never used
again. Nine tables of the server and one in the cell's saved record are kept under it: how it feels about people, its courage, whom it
fights and hunts, whether it is switched on, and the variables of its script. A creature that died lost only its fight there. One that
went without dying (its simulator gone, a spell over, a list rolled again, taken away by a script) lost nothing.

The tables in memory grow until the next restart; that is little. The variables matter more, because they are saved. A place may hold 2000 saved
variables. Once it is full, the first value of any variable that is new there is refused. A person's or a thing's script in that place would
then begin from the start after the next restart of the simulator, although the player had already been through it.

How long that takes is not measured. The live log of nine days (never more than two players at a time) has no refusal of this kind.

## Fix

When a named creature's row goes, everything noted under its name goes with it (`forgetNet`), wherever that happens: a purge after its simulator
left, a private one taken back, a deletion, a list rolled again. People and things of the game's own files (`c:...`) are left alone: they come back under the same name.

Variables of creatures that had gone before this change stay in the saved record; nothing looks for them.

## Proof

`longlived2053.test.ts` watches every table the server makes, from its birth, so it also sees one that somebody adds later. One character comes
back 12 times, and each time a creature notices them, fights and is taken away. Without the fix the variables of all 15 creatures (three from
the warm-up) are still in the place's record; with it nothing grows by a row for each visit, but for six tables that have an end of their
own, each named in the test with what ends it. The second test in the file, that a character's file leaves the memory with them, passed before the change too.

Server only.
