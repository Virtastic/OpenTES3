# 2921: one blow at a quest NPC switched off that NPC's script for every other player, for up to six hours

**Status:** mended for the release of 1 January 2027, tests green, not played. OT3-3839. Server only, no new engine.

- **Where:** `server/src/core/quests.ts` (`noteFought`, `actorFought`), `core/greetowners.ts`, the fork in `server.ts`.
- **Seen:** s2366, 233201, twice on 26 December. A friend had killed Lette in a world of their own; the player gave their Lette the potion, she was
  cured, and her script never wrote `TT_CuringTouch` 50.
- **Who:** everybody who meets an NPC somebody else has struck in the last six hours, also when they come later. Only NPCs whose own script says
  something after the talk, or who come up to the player to speak, show it: the quest stands still or the greeting never comes.
- **Severity:** high (a quest that stops, by a stranger's blow). Old: the live server has the same code. January also keeps the rows over a restart.

## Cause

A blow at an NPC everybody sees gives the striker a private copy of it. The simulator tells the server of the first blow while there is no copy yet,
about 0.1 s before the fork. The row "who fights this one" was therefore written on the shared NPC, and written again on the copy with the next blow.
Nobody took the first one back. Every other player was told "you are a bystander of this fight", and a bystander's page holds the NPC's script and its
forced greeting (`engine.cpp`, `fightBystanderScriptHeld`). The shared NPC stood there unhurt, and mute, until the row lapsed.

## Mend

When the copy is made, the blows of those who see that copy go with it, to the copy's row. If nobody is left on the shared NPC's row it is deleted and
the pages that held it are told so. A blow whose word comes after the fork names no copy; the server now looks up which one the striker sees.

## Proof

`forcedgreeting.test.ts`, two cases, red before: the stranger is let go at the fork, and one who comes later is told nothing; a word that comes late goes
to the copy. Played: not yet (`S2366_ONLY=233201`). What the page held was read from the server's log and the code, not from the page's own log.
