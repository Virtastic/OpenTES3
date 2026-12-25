# 564: an NPC you had won over still attacked you

- **Where:** `mwmechanics/mechanicsmanagerimp.cpp` `getDerivedDisposition` (read by `combat.cpp`
  `getFightTerm`), `scripts/mp/actors.lua` `notePersonalFor`, `server/src/core/quests.ts`.
- **What the player sees:** you admire or bribe a short-tempered NPC until they like you. The talk shows it,
  but they still attack you as if you had never met. The other way round, one you insulted does not.
- **Who:** the player whose standing changed, with an NPC whose temper is just under hostile: 94 retail NPC
  records have a Fight from 60 to 89, among them the orc strongholders (80). In the original game a
  disposition of 100 instead of 50 takes 10 off that number, and 100 is the point where they attack.
  **Severity:** medium.
- **Root cause:** two gaps.
  1. How an NPC feels about one character is kept per character, and the player's client adds it for the
     talk. Who the NPC attacks is decided on the sim peer, whose engine read the shared value only. The peer's
     Lua had the number and a comment that the engine did not use it.
  2. That number was sent to the cell's holder when the player walked in. A room nobody was in has no holder
     yet (the peer takes it up to 2 seconds later), so in the usual case nobody was told.
- **Fix:** the engine adds the character's own modifier toward their avatar only. The server also tells the
  holder when it first reports the NPC. It follows the character over a relog, and it is forgotten when the
  player leaves, so the next player with the same session number inherits nothing.
- **Limit:** in a room the peer has just taken over, an NPC can still draw in the moment before the number
  arrives.
- **Proof:** `personaldisposition564.test.ts` (the store compiled with the host compiler, and where the engine
  asks it), `worldstate.test.ts` "finding 564" (a holder that arrives after the player), Lua runner
  `finding 564`. All failed first. Not run in a game. Needs a server and sim peer rebuild; no change for the
  browser. Plane OT3-1996.
