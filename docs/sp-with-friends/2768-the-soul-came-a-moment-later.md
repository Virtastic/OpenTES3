# 2768: a gem picked up from the ground could be empty at the next login

- **Where:** `server/src/core/worldstate.ts` (`take`), `playerstate.ts` (`filledIn`), `opentakes.ts`, `pickedsouls.ts`, `server.ts`.
- **Who:** everybody who picks up what a friend laid down, or one of the filled gems that lie in the game. **Severity:** medium, rare. Ticket OT3-3793. The live release has it.

## What the player notices

A friend lays down a filled soul gem, you pick it up, and the connection ends in that moment. At the next login the gem is there and empty. The same when
the gem goes into a chest at once. Wear and charge of other things are lost in the same way.

## Cause

**What a friend laid down.** The server puts it into the character's record at the pickup itself, but only which thing and how many. Its state came
with the next pack, up to two seconds later.

**A filled gem that lies in the game.** The page reports the pickup at once, again only which and how many, and that count waited for the next pack.

What happened to the thing before that pack went by the count alone.

## Fix

The server knows the state, because it told the page. What a friend laid down goes into the record in the state it lay there in, as a thing out of a
chest always did. A filled gem of the game goes into the record, filled, as soon as the page reports it. So a logout, a dying server, a chest, a trade and a drop
all find it as it is. A pickup the page never showed, which the end of the session puts back into the pack, comes back in its state too.

The note of a picked-up soul (OT3-961) was good for two minutes, whatever became of the gem. Now the next pack settles it, and a gem that leaves the
pack takes it along.

Server only; the record on disk has one more field in the short list of open pickups, which an older server ignores.

## What is left

- A thing that lies in the game files worn from the start: the server has no table of these, so its wear still comes with the pack.
- A filled gem taken from the ground with the inventory open: it is in the pack before the server is asked, and its soul still comes with the next pack.

## Proof

`server/test/pickedthing2768.test.ts` (eight cases: the end of a session, a server that dies, a chest, a pack in between, a gem of the game beside an empty
one and beside a filled one, laid down and picked up again, put back by the session's end). Not played.
