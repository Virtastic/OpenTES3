# 1379: Carnius Magius stood calm after a fight you had left, with nothing more to say

- **Where:** `server/tools/dialogue-fights.mjs` (`questAttacksOf`), `content-table.json` `questAttacks`,
  `server/src/core/worldstate.ts` (`noteLineFight`), `server/src/core/calledout.ts`.
- **Who:** whoever dies, casts Recall or loses the page in one of five fights. **Severity:** medium. **Ticket:** OT3-2608.

## What the player saw

At the end of Raven Rock (CO_13) they face Carnius, he says his line and attacks. They die and come back. He stands there,
calm, and no line begins the fight again. To end the quest they must strike a peaceful man.

## What the original does

He stays hostile and attacks as soon as the player is back.

## How many

All quest lines were read that write the journal and set somebody on the player: 36. After 31 of them the same line can be said
again (Umbra's "die like a warrior", Therana, Gavis Velas), so the player begins the fight anew and nothing is lost. Five
are barred by the very stage they write:

| who | stage |
|---|---|
| Carnius Magius | CO_13 40 |
| Mastrius | VA_VampCurse 90 |
| Lucan Ostorius | MV_ThiefTrader 90 |
| Hairan | MV_InnocentAshlanders 75 |
| Toralf | CO_13a 30 |

## Fix

The table names these lines from the game files. The server keeps such a fight on the character as finding 1378 keeps a
script's, and gives it again when they are back, until he is dead for them or the quest moves on. It counts only a line the
game has, said in a conversation the server granted.

A taunt, a blow and the other 31 lines stay as they are: broken off is over.

## Proof

`server/test/questattacks1379.test.ts`: the table on the retail files, the return, and what does not count. The return failed on
the old server. Not played in a browser. Peer image rebuild (server and tables).
