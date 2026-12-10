# 362: a recharge from a filled soul gem bought from a merchant is clipped (not a defect)

- **Ticket:** OT3-1775 (child of OT3-1063). **Area:** anti-cheat false positive, enchanting, economy.
- **Severity:** none (not a defect; first suspected medium).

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
**Not a defect** (OT3-1775). The code reading missed the container path: a barter's items move
through `ContainerOpRequest` on the merchant's row, and since OT3-969 a put carries the sold
gem's states into that row (`addStates`) and a take moves them back to the buyer's record
(`takeNamed` -> `valueMoved` -> `creditStates`). `BarterDone` only classifies; it never needed to
carry the soul. So a gem sold and bought back is on the stored states with its soul, and the
recharge that uses it up is credited like any other. The merchant can only hand back a soul its
row holds, so a client still cannot invent one. (A merchant's content stock never holds a filled
gem: an NPC's inventory list has no soul field.)

Proof: `server/test/containeritemstates.test.ts` "OT3-1775: a filled gem sold to a merchant and
bought back keeps its soul, and recharging from it is not clipped": sell a scamp-filled gem to a
merchant, buy it back (the record holds the soul again), declare the gem gone and a ring's charge
10 -> 60: the avatar's charge is 60. Control: a second rise to 200 with no gem left is clipped.
