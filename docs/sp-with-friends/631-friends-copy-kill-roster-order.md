# 631: two friends killed a quest's actor together, and only the leader's quest counted it

- **Where:** `server/src/core/worldstate.ts` `actorDeath`, the loop over a phase copy's witnesses (OT3-803, OT3-1472, finding 066).
- **Who:** a party member who follows the leader's world, when **the leader joined the server before them**. With the friend
  first, both were credited. Alone, or beside strangers: not affected.
- **What:** an actor a quest enables (the Skaal's werewolves, the tomb's hunters, Raven Rock's draugr, Almalexia's fabricants)
  dies as each owner's own `dead` fact. A follower takes the death only if their own world has the actor too. That question was
  asked inside the loop, after the leader's `dead` fact had been written, so the friend's untouched world no longer matched the
  leader's: no fact, no OnDeath (`quest.ondeath_not_own_world`), and a script counting the kills stayed short in the friend's
  quest. The friend saw the body fall, and may have landed the last blow.
- **Severity:** high: the usual party (the host is in the world first, the friend joins) and every quest-enabled kill.
- **Fix (OT3-1965):** whose world has the copy is read for every witness before any death is written, as OT3-1472 did for who
  sees it. An actor only the leader's quest shows is still the leader's kill alone.
- **Proof:** `server/test/friendcopykill.test.ts`, six cases (both join orders; shown by a quest's fact, by a script, to the
  leader only). The two "leader joined first" cases of a shared actor fail on the old code. Server only: peer rebuild, no engine rebake.
- **Not repaired:** a friend already short of a kill count keeps the actor in their own world and can kill it again there.
