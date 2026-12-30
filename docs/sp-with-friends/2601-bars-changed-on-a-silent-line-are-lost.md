# 2601: bars changed on a silent line are lost

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (step `identity.dynamic`, `reset`), `server/src/core/playerstate.ts` (`handleStatsDynamic`).
- **Seen:** not in a run; found by reading what a dropped line loses (OT3-3519).
- **What the player sees:** the line is already silent, the page has not noticed yet. They drink a potion, rest or cast. After the reconnect the bars are the server's again: the healing is gone, the magicka is back.
- **Root cause:** a change of a bar is said once, in a plain message, and forgotten. What else happened in those seconds is kept: the page's pack stands (the potion is drunk), and a rest waits in the outbox (the hours pass).
- **Who:** everybody, alone too. **Severity:** medium, rare: a few seconds in front of a drop, and nothing but the bars.

## Fix

The page numbers every change of a bar it says and keeps it for 90 seconds. The record holds the newest number that arrived, in the same row as the bars. The next welcome's record names it, so the page
knows what was never heard. It adds that up and says it once, through the outbox (`PlayerBarsOwed`): the changes only, never a bar. The five ways in which saying the old claims again would have been wrong:

1. **Nobody knew which were heard:** the number says it. The bars and the number are saved in one row, so they are always equally old.
2. **A claim carries the whole bar:** this one carries only what was added or spent. It is put on top of the bar the simulator reports, so a blow taken meanwhile stays taken.
3. **It may belong to a body that is gone:** every stand-up by the server (a respawn, a friend's hand) counts one life up and tells the page. Another count than the claim's drops it, and so does a body that lies dead.
4. **The body is just being made:** the server holds the claim until the simulator has reported the new body once, one minute at most.
5. **The outbox is paced:** it comes behind what waits there, and rightly behind a rest: if those hours are refused, their healing is refused too (magicka is taken as with any claim).

The bounds are those of any claim: the maximum, the budget, the seconds after a respawn.

## What it does not touch

- **The line drops again, or the server stops, before the simulator has reported the new body** (a second or two): the server has taken the claim and holds it in memory only. It is lost.
- **After a crash of the server** every session is over and the page starts anew from the record: only a line that comes back, or a server restarted in good order, brings the page's list back.
- **Drunk after the page has found the line dead** (the seconds of the reconnect itself): not measured, as before.
- **The page loaded anew:** the numbers are in the page's memory. The bars are the record's, as before.
- **The form changed on the dead line** (finding 2531): those bars are of another size; nothing is said.
- **What a fall or a script took** in those seconds is not charged afterwards.
- **A place no simulator holds:** the claim is dropped after the minute.

## Proof

`server/test/silentbars2601.test.ts` (asked for by number, held until the body is reported, once, on top of a blow; another life; the maximum; a death during the silence stays one; a page that says it over and over stays within the budget of any claim) and the Lua runner, "finding 2601". Both run on 27 December, green. Not played.
**Needs:** server image and engine image. With only one of them new, everything is as before. OT3-3519.
