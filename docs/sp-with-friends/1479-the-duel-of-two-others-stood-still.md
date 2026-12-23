# 1479: the arena duel of two others stood still for whoever came back at once

- **Where:** `server/src/core/scriptorders.ts` (`forgetCopyFight`), called from `worldstate.ts` when a private copy goes away, stands up again or goes on in
  another phase. **Ticket:** OT3-3236.
- **Who:** a Redoran at HR_CowardDisgrace 50 who leaves the Arena Pit and is back within ten seconds, or who comes in within ten seconds of somebody at the same
  step (a stranger or a friend). **Severity:** medium to low: going out and in again later helps, but nothing says so.

## What the player sees

Rothis Nethan and Brethas Deras stand in the pit and look at each other. The duel does not begin.

## Cause

The arena's script brings both and sets Rothis on Brethas whenever the player enters. Their copies go away with the last player who sees them, and the next ones
are fresh bodies that fight nobody. The server drops an order that it has passed on within the last ten seconds, and it took the order for the
new body as a repeat of the one for the old body.

## Fix

When a copy goes away, stands up again or changes its phase, the fight ordered of it no longer counts as said. Only orders to fight; every other order
is treated as before.

## The bets and shows where something happens to others while the player may walk out

| what | leave | reload, dropped line | a stranger does the same at once |
|---|---|---|---|
| Ignatius's robots | 1478 | 1478 | own result each (1478) |
| Rothis against Brethas (HR_CowardDisgrace) | begins again (697 and this finding: test) | goes on (1478: test). If one of them falls while the player is out, it does not count, and the duel is fought again on their return: test | own duel, own end (test) |
| Venim, Trebonius, Vatinius, Garding against the player | begins again (697: test) | given again (1378) | own copy (567, 1008: tests) |
| "The Horror of Castle Xyr" (MS_Performers) | not possible before the last line: the controls are off | with script classes on the play goes on at the line it had reached: its variables are kept with the character (read) | own play: the variables are the character's own (read) |
| the assassin after the play | attacks again (1378) | attacks again (1378) | own copy (read) |
| the dancers of Suran | no quest and no line of talk waits for them | the same | the same |

- **The play on the live build (script classes off), read only:** its variables are not kept. After a reload, whoever is not back on the rug within 15 seconds has
  walked off the stage (MS_Performers 150), even with the play behind them and the assassin before them. The release turns the classes on.

## Proof

- `server/test/arenaduel1479.test.ts`: a real server with a scripted simulator. Two of four cases fail without the fix (back at once; a stranger right after). The
  reload in the pit needs 1478, the friend who steps out was right before.
- Not played. `s1443` plays the duel for one player and a stranger who stays away; it does not leave the pit.
