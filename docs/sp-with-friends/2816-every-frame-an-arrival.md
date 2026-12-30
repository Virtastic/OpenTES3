# 2816: in a fast flight all that is known of nine cells was sent anew in every frame

- **Where:** `server/src/net/connection.ts` (`handleCellChange`).
- **Who:** whoever flies with a Scroll of Icarian Flight on a machine with fewer than about 30 frames a second; the server a little. **Severity:** low. Ticket OT3-3816. Live has it, by reading.

## What the player notices

The flight, which is hard work for a slow machine already because of the land that has to be loaded, stutters more than it must.

## Cause

A move of more than 256 units in one frame is announced as a change of place, and the server treated each announcement as an arrival: everybody in sight, and the state of the nine cells around, once more. Eighteen seconds of flight at 20 frames a second
make more than 3,000 of these messages, and the page works through every one, which makes its frames longer still.

## Fix

The first announcement of a run is an arrival. Those that follow within a second, in the same cell and at another place, only move the player: the simulator and the friends hear them as before. What changes in the cells is told as it happens, as to anybody who
stands there. A second after the last of them the page is told everything once more, so that a jump inside a cell that looks like one more frame (out of a jail, finding 2940) is an arrival too. A new cell is one at once, and so is an announcement made again on the same spot.

## Proof

`server/test/flight2816.test.ts`, on a real server: twenty frames bring nine cell states, not 180, and nine more a second after the last; a friend hears of all twenty places. Run, green, 27 December. Not played.

- **Needs:** a server image.
