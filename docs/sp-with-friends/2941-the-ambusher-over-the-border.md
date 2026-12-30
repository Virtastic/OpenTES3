# 2941: whoever interrupted a rest close to a cell's border belonged to everybody and fought nobody

**Status:** mended for the release of 1 January 2027, tests green, not played. OT3-3837. Server only.

- **Where:** `server/src/core/worldstate.ts`, `takePrivateAsk`.
- **Seen live:** no. Found while looking for finding 2940, which is what the report of 26 December was.
- **Who:** whoever sleeps outdoors within 220 units of a cell's border (or runs a script there that places somebody beside them).
- **Severity:** medium, rare.

## Cause

The page asks for the ambusher under the sleeper's cell. The engine puts it up to 220 units away, where there is room, and the simulator names it in the cell it stands
in. The server looked for the ask under that cell only, found none ("unasked") and made it an ordinary person of the world: shown to strangers, never taken
away, and with the simulator's mark of a world no avatar was in, so that nobody could be met by it.

## Mend

Not found under its own cell, the ask is looked for in the cells around it: same player, same record, within the same minute. It is spent as before, so a second body under it is nobody's.

## What was checked beside it

- Whoever interrupts a rest is made by the simulator, told to the sleeper, and to party friends who share the sleeper's world: `privatespawn.test.ts`, s345.
- None comes where resting is safe: the page rolls for one only while asleep and outdoors, in a region that has a list for it, as the original does (`waitdialog.cpp`,
  `startWaiting`). Indoors only the assassins' own script asks.

## Proof

`privatespawn.test.ts`, one case: red before (the bystanders were shown the assassin), green after. To play: `s2511-ambusher-over-the-border`.
