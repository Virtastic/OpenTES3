# 2104: a hired companion was lost at the first door when the player was alone

- **Where:** `openmw/files/data/scripts/mp/variants.lua` (`variants.tick`), told by `actors.lua` (`MP_ActorAuthorityRevoke`). **Ticket:** OT3-3200.
- **Who:** whoever hires somebody, or walks with a quest's companion, and goes through a door while nobody else is in the place. **Severity:** high.
- **Live:** yes, by reading: 8093645c has the same code.

## What

Seen in s1983 on 60271e3a (2026-12-23), with Calvus Horatius from the courtyard of the Royal Palace in Mournhold into the reception area.

Who follows a player is that player's own copy of the person. A copy crosses a door a frame or more after its player. The server takes a place from the
simulator the moment the last player leaves it, and the simulator removed every copy of a place it no longer has. His copy was in the middle of the door
just then. A body in the air cannot be removed, so it stayed: without its row, still under its old mark, and with a new public name.

He still walked after the player. But to the server he was a stranger, and the companionship ended two minutes later (`phase.escort_end`, "abandoned").

With somebody else in the first place it did not happen, because the simulator kept the place.

## Fix

For the five seconds in which the server still takes word of a place that was let go (finding 068), the simulator waits for a copy that follows somebody or
is in the air. When it lands somewhere else, its crossing is told once, for the place it left, and it keeps its row. If the next place is not the
simulator's yet, the copy waits there for the rest of the five seconds. A list of the next place that was asked for before he arrived does not remove him for
three seconds: the server's word on him is on its way. If that word does not come, he goes after those three seconds. When the time is up the copy goes, also one still in the air.

A copy that follows nobody goes with its place at once, as before.

## Proof

- The Lua runner, "finding 2104": the order of the log above; let go before, after and in the same frame as the arrival; a next place given late or never;
  two companions; told to wait in that moment; left behind by a Recall. On the old code he loses his row.
- `companiontrips.test.ts`: the server takes the late word and files him in the next room, following his own player. It did so before.
- Not played yet. s1983 goes through two doors with him.
