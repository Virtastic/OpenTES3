# 1904: the line is lost beside a fight, and the enemy goes on striking you on your own page

- **Where:** `scripts/mp/actors.lua` `actors.reset`, `scripts/mp/puppet.lua` `MP_Detach`.
- **Who:** everybody who loses the connection (a dropped line, a server restart) while somebody near them is fighting. **Severity:** high: hits, cries and
  lost health that belong to nothing, while the keys are held.
- **Ticket:** OT3-3078. The worst of the moments looked through after "crazy noises when we load in" (findings 1900 to 1902).

## What the player notices

The line drops in a fight. The character stands still, for its keys are held (finding 588), and the enemy goes on: swings, shouts, thuds, the character's
own cries, the red flash, health going down. After the reconnect the health is what it was, and the fight stands where the simulator has it.

## Cause

An enemy's copy carries the fight the simulator told of, as a Combat package, with its own AI off. When the session is lost every copy gets its AI back
(so that nobody stands frozen), and the AI finds the package and carries it out. Finding 1901 stops the page from *beginning* fights; this one was
there already. A copy that fights another player's body loses its target with that body and is quiet.

## Fix

The word that the session is lost says so (`lost`), and a copy that hears it ends its fight before its AI starts. It stands or wanders until the line is
back. After the rejoin the simulator says each running fight again after 1.5 s (finding 536).

**Does she begin it anew by herself?** No. Every fight an actor begins of itself, and every one it joins for an ally's sake, is begun in
`Actors::engageCombat`, and its only caller leaves the loop first when the page does not judge (`mwmechanics/actors.cpp`: `const bool judges =
MWMP::judgesItsFights(...)`, then `if (!judges) break;`). A guard's hunt for a bounty asks the same in `updateCrimePursuit`. The answer does not hang on the
copy's mark, which goes with the line, but on whether somebody simulates this world, and that stays as it was when the line broke (finding 1901).

One gap was there: if the *simulator* went first and the line after it, that answer was "nobody", and stayed so. The page then began fights for as long
as the line was away, and those it had begun before went on. A server restart can look like that. Now a lost session sets the answer back at once and ends every fight and chase
of those nobody drives.

Not changed: a copy that goes to another cell or to another holder keeps its fight; with only the simulator gone the page runs the fight itself, by
design.

## What is left

An arrow of the player's own that is in the air as the line breaks, and a script that orders "StartCombat Player" in just that time, can still begin
a fight on the page.

## Proof

Lua runner, "finding 1904": six checks, four of which failed before the mends; the other two hold what must stay. s2209, claim 1904: the line cut for 15 s beside
an enemy that is striking; own health must not fall meanwhile, and she must strike again when the line is back. It prints the sounds begun in each of the
first ten seconds without the line and with it again. Unrun. Found by reading; not heard in a game. Needs an engine rebake (client Lua).
The live build of 9 December has the same code.
