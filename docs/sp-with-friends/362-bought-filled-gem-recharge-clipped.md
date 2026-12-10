# 362: a recharge from a filled soul gem bought from a merchant is clipped (open)

- **Ticket:** OT3-1775 (child of OT3-1063). **Area:** anti-cheat false positive, enchanting, economy.
- **Severity:** medium (an honest recharge is undone; the gem and its gold are lost).

## Where
`server/src/core/playerstate.ts` `staleCauses` and `server/src/core/stalestates.ts` `judgeStaleStates`.

## What
A recharge is credited only for a soul the STORED item states held and the claim no longer holds.
Any other raise of an item's charge past the record plus the natural recharge is clipped
(`unbelieved` charge). A filled gem bought from a merchant (a gem the player sold and buys back)
and used before the next declaration is in neither map. In fresh mode a soul the client names is
stored only through `pickedSoul`, so a bought gem's soul may never reach the stored states at all.
`BarterDone` credits counts only (`got` ids), never a soul.

## How to reproduce (code reading; no test yet)
Sell a filled gem to a merchant, buy it back, recharge an enchanted item from it at once: the next
inventory declaration's charge raise has no recharge cause and is kept at the record's charge.

## Status
Open, not fixed (time box). A fix needs the barter to carry the bought gem's soul, bounded by what
the merchant's stock holds, and a failing test in stalestates/curecauses first.
