# 887: the Heart of Lorkhan and the statues of Hircine's maze stood there again after a relog

| | |
|---|---|
| Ticket | OT3-2399 (child of OT3-1063) |
| Where | server/src/core/worldstate.ts (`enabled`, `sendCellStateNow`), server/tools/scan-quests.mjs |
| Who | a player who logs in again in Akulakhan's Chamber after a second visit, or in either ring of Hircine's maze |
| Severity | low (looks only: the Heart is destroyed, the werewolf has already come out of the statue) |
| Status | after a relog: fixed in the server and seen right (s2031 on e3469d9b, 24 December, `z0ends-on.out` 124: A logs in again in the chamber, the Heart is gone and stays gone). On the visit itself: open, January |

## What

Three scripts of the retail game hide their own object once and keep a local that says it is done:

- `LorkhanHeart`: with the Heart destroyed, `if ( CellChanged == 1 ) Disable, Set doOnce to 2`, and it
  returns at once from then on.
- `werestatue1Script` and `werestatue2Script` (nine statues): near the player, `Disable`, a werewolf in
  the statue's place, `set doOnce to 1`.

They run on the character's own client. Their objects are in no quest table, so in a cell the sim peer
holds the server refuses the Disable (`world.enabled_peer_only`), but it keeps the local and gives it back
at every login. The script then believes it has hidden the object, which stands there for good.

## How to reproduce

`server/test/hiddenonce887.test.ts`: the peer holds the cell, the script hides the object and files its
local, the player logs in again. Before the fix the cell state says `doOnce 2` and hides nothing. The same
was seen on the full retail tables with the Heart itself (c:197602:0).
What the screen shows after a relog: s2031 looks at the Heart then.

## Fix

The scanner lists such a local and its value (`analysis.hidesOnce`; not for a script that may enable the
object again or that reads a death). When a character's own local holds that value, the cell state they are
sent hides the object. It is read from their own locals and is not a quest fact, so a friend who follows
them still sees the Heart they have yet to strike. Characters who already hold the value are put right too.

Not chosen: accepting the Disable as the character's fact (a party follows its leader's facts, so the
Heart would vanish for the friend beside them), or not keeping the local (each statue would let out a
second werewolf).

## Not covered: the visit in which the script hides it

Played in `s2031` on e3469d9b (24 December, 15:14 UTC, WebGPU, script classes on). A had destroyed the Heart and left, and came back into Akulakhan's Chamber while B stood in it. A's
script hid the Heart at 15:14:15.928; 0.12 s later the server's answer (`ObjectEnabled`) put it back, and it still stood there 60 s later (`rc-e3469d9b/z0ends-on.out` 105,
`z0ends-on-client-887.log`). The fix works when the cell state is sent anew, so it does not reach this visit. Looks only, after `C3_DestroyDagoth` 20. Decided by the
coordinator: January, on the list of known problems. The statues of the maze were not looked at.

## Proof

`hiddenonce887.test.ts`, 3 tests: the first two fail before the fix; on the retail masters the scripts are
found. Of the objects no quest table lists, the fix reaches exactly these ten.

**With script classes off** this was not cured until [1391](1391-forgotten-with-script-classes-off.md): the page did not file that a statue had been used.
