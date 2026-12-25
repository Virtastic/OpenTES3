# 2364: the body of somebody killed in a private fight was taken away for good when the simulator was late

- **Where:** `server/src/core/worldstate.ts` (`forkCorpseUnanswered`, `forkCorpseAnswered`, `parkOnForkCorpse`, `clearBody`).
- **What:** whoever dies in somebody's own world (a private fight, an enemy a quest brought in) is dead for them for good, and his body is theirs alone
  ([069](069-forked-kill-corpse-unlootable.md), 780). The server asks the simulator what is on it and waits eight seconds. Without an answer it takes the body off
  the killers' screens. The answer that came after that was thrown away.
- **What the player sees:** the body vanishes a few seconds after the kill, and nothing that was on it can be had again. Only a quest's things are paid at the death.
- **How to reproduce:** the simulator, or the server, stands still for more than eight seconds right after such a kill.
- **Who:** the killers, alone or with friends. **Severity:** medium (things lost for good; rare: no line of it in the one live log at hand).
- **Fix:** the late answer is still taken for three minutes, and the body lies there at the killer's next visit. The simulator reads the body when it comes to the ask,
  before the order that takes it away or stands him up again, so a late answer is still about that body. Not for whom a quest's script has cleared him away, and
  never for somebody who has a body of his already: nothing can be had twice.
- **Not covered:** a simulator that goes down before it answers. The body stays lost, as before. An escort's body keeps the eight seconds.
- **Read beside it:** the 2.5 s limit on what is in a chest nobody has opened before (`containerSeedWaitMs`). It never puts an empty chest in place of a full one: the
  player's own game says what is in it. A living trader or an NPC a quest has moved gives no answer then; what is taken comes back with "still opening", and
  a second click gets it.
- **Live:** the build of 2026-12-09 has the same eight seconds and throws the late answer away too (read).
- **Proof:** `server/test/phasefork.test.ts` ("finding 069 wired: no answer for the body"), `phasecopyloot.test.ts` ("findings 780, 2364 wired") and `grouploot1140.test.ts` (cleared away by a script). Not played in a browser.
- **Ships with:** a server rebuild only. **Ticket:** OT3-3404.
