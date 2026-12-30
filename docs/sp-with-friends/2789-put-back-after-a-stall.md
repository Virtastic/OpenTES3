# 2789: who ran on while the line stood still was put back to where it began

- **Where:** `server/src/net/connection.ts` (`handleMove`, `handleCellChange`).
- **Who:** anybody who runs while their line stands still for some seconds and then comes back, before the page gives it up; fast characters sooner. **Severity:** medium. Ticket OT3-3802. Live has it, by reading.

## What the player notices

A train, a lift, a bad wireless: for some seconds nobody else moves, while they themselves run on. Then the line is back, and they stand where they were when it began. Nothing else is lost, and nobody is thrown out.

## Cause

What the page said meanwhile arrives all at once. OT3-495 judges such a heap as the one long move it is, over the time that has really passed. It did so for short stalls only. After a longer one the first late step became the new
starting point, and all the others counted as made in a moment. A border between two cells, crossed in the stall, did the same.

A second, smaller fault beside it: a page speaks of its place only when something changes, and there is a limit on how many places are taken at once. Whoever ran on in the stall and then stood still stayed, for friends and for the simulator, some way behind,
until they moved again.

## Fix

After a gap in which nothing at all came from the page, measured by the server's own clock, all that comes in is judged from the last place taken before the gap and over the time since then, however long it was, also past a border. The last place over the limit is
taken a moment later. Whoever's line did not stand still is judged as strictly as before, and somebody who only stood still counts as that.

## Proof

`server/test/longstall2789.test.ts`, on a real server: three paces, a border, a line that halts once more, a door taken at that moment, standing still afterwards; and the same way without a stall, after a rest, after a stall that is over, and too far for the stall: all still refused. Not played.

- **Needs:** a server image. No engine rebake.
