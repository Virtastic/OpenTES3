# 2597: a character without any stored story global was not sent the list of them

- **Where:** `server/src/core/quests.ts` (`sendGlobalSync`); the page's side is `MP_GlobalVarSync` in `quests.lua`.
- **What:** when a player comes in, the server sends the story globals it has for them. With none stored it sent nothing.
  That message is also what makes the page compare its globals with those of the session before (findings 1158, 2624). So
  what a script had changed while the line was down, or in the moment after a quick reconnect, counted as known and was
  never told to the server.
- **Who:** only a character whose record holds no global yet, in a world with no stored world global: at most the first
  minutes of a new character.
- **What the player notices:** nothing at once. At the next login the old value is back, unless the same global changed
  again in between.
- **During character creation** too: the server files the globals such a character changes (all but `chargenstate`), so what
  a script writes between the list and the page's first look is told as well.
- **Severity:** low, rare. Older than the Christmas release; that release has it too.
- **Found by:** reading, in the review of OT3-3547. Not reproduced in the game.
- **Fix:** the server sends a player the list even when it is empty. The simulator is still sent nothing when there is
  nothing. Needs the server image; the page needs no change.
- **Proof:** `emptyglobals2597.test.ts`: the first join, a resume and a login of a new character each bring one list, before
  the scripts are let go. Lua runner, "finding 2597": the page does with an empty list what it does with a full one (it
  should pass without the mend too, because the page is unchanged). Both run, green, 27 December. Not played. OT3-3553.
