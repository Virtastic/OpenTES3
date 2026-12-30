# 3851: a creature that counts its own deaths forgot the count, and rose once more each time

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`flushMemberVars`, `quests.freshRise`), `actors.lua` (`reviveLocal`), `global.lua`; it runs on the simulator.
- **Seen:** s2074, 26271, on 28 December (engine 32d31525368b, server of c340b05443): Raven Rock's grove (CO_10) with two friends, script classes on, a line with a delay.
- **What the player sees:** a spriggan who should stay down after her third death gets up again. For the friend whose count was lost she never counts as dead, and the other three spriggans, who come only then, do not come at all. In the run that friend got CO_10 30 only by the other's.
- **Who:** whoever touched the creature last before it fell, in their own or their party's private copy of it. By the code somebody alone can have it too; s2172, which plays the grove alone on a quick line, passed. It can hit any script that pages alone run, on somebody who dies and rises. **Severity:** high where it hits (the errand can stop), seldom.

## Root cause

- A spriggan keeps her deaths in a number of her own script. That script runs on the players' pages only; the simulator holds a copy of the numbers.
- As a private copy dies, the simulator stands its own body up fresh (OT3-826) and sets that body's numbers to 0.
- Its watch saw them change and reported the zeros. The server takes a report of the simulator within three seconds of a player's touch for that player's doing (OT3-319): it filed them on that character and sent them to that page.
- Finding 2627 (OT3-3562) was the same loss by another way, on the page itself.

## Fix

For 2.5 s after the simulator has stood a body up fresh, a number that reads 0 is noted and not reported, if the script is one that pages alone run. Any other number is, and so is every number of a script the simulator runs itself.

## Proof

- Lua runner, "finding 3851" (8,313 passed), and the case is red without the mend.
- s2074: red without it, as above. To be played again on the final image. **Needs:** the server image.
- Related: 2598, 2599, 2600, 2626.
