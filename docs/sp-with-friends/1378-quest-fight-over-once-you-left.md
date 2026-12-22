# 1378: a quest's opponent stood calm for good once you had left the fight

- **Where:** `server/src/core/calledout.ts` (new), called from `server/src/core/scriptorders.ts`; `PlayerDoc.calledOut`.
- **Who:** whoever leaves such a fight by Recall, an Intervention, a door, a death or a reload. **Severity:** high for
  Karrod (TR_Champion, Tribunal's main quest), medium for the others. **Ticket:** OT3-2588.

## What the player saw

They fight Karrod before King Helseth, and die, read an Intervention scroll or lose the page. Back in the throne room the
doors are barred ("while the duel is in progress") and Karrod stands there and does nothing. To go on they must strike a
peaceful man in front of the King's guards. The same with the challengers of the Arena after a reload inside the pit (697's
open point), the settlers of Raven Rock (CO_13), Gamin and Sabinus (CO_1), Heart-Fang in the hunt and others: about 50 retail
scripts set somebody on the player.

## What the original does

`StartCombat Player` runs once: `KarrodMovement` gives it and stops itself. The combat package stays with the opponent and is
saved with the game, so he attacks again as soon as the player is back.

## Cause

Online the opponent is a private copy (`phase/fork.ts`). It goes away with the player, and the shared one, who never fought,
stands there on their return. The script has done its part and says nothing more.

## Fix

The server keeps the order on the character and gives it again, once, a moment after they are back in the opponent's cell. It
forgets it when the script calls the fight off (Karrod yields), when the opponent is dead for them, or when a quest that
script reads has moved on meanwhile (a friend's credit). It is a new copy in the player's own phase: a stranger in the room
sees nothing of it, and a party friend beside them is drawn in as at the first time.

Not covered, on purpose: a fight the player began with a blow or a taunt. That one is over when they break it off.

## Proof

`server/test/questfightleft1378.test.ts`: leaving and coming back, a friend who fights on alone meanwhile, a reload, the script that writes its journal beside the
order, and the three ways it ends. The first two failed before the fix ("he fights them again", "the duel goes on"). Not
played in a browser yet: s2158 (unrun) leaves Karrod by Recall, death and reload, one verdict line each, and once beaten. Server only (peer image); it needs `[sharing] scriptClasses` on, as every script order does.
