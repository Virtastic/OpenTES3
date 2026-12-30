# 2543: a script showed, locked or ordered something on a dead line, and the next page knew only that it was done

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (what a page keeps for the next one), `server/src/core/worldstate.ts` (`storedAct`, `storedSpawn`), `scriptorders.ts`, `phase/capture.ts`.
- **What the player sees:** the connection dies, a script of the place does something once, and the page is loaded anew. The script remembers that it is done and does nothing more; what it did never happened: a bridge is not there, a
  door is not locked, somebody who was to attack, to walk on or to be calm just stands there, a hunter who was to jump out never comes.
- **Root cause:** the page keeps journal, globals, the scripts' numbers, items, spells and who follows for the next page (405, 1156, 1159, 1162, 1446). `ObjectEnabled`, `ScriptEffect` and a script's `ObjectSpawnRequest` were not among them.
  They name an engine object, or were thought to be too old by then.
- **Who:** everybody, alone or with friends. The line has to be dead in the very second, and the page has to go before it is back. **Severity:** medium: the three scenes that would end a quest are repaired since
  [2320](2320-the-scene-ended-while-the-server-was-away.md); lines of dialogue since [1556](1556-the-step-without-the-person.md); this is the general cure for the rest.
- **Fix, the page:** it keeps such a report if a script of the place made it, and names the object by its place in the game files. Not kept: what a line of dialogue did (the server does that with the stage), a spell being
  thrown, things made in play, what the player's own hand did.
- **Fix, the server:** it takes such a report only in the first minute of a session.
  - *What was shown, hidden, locked, moved, killed or given:* only for things of the character's own story, as their own. This page is told too, since its engine has not run the script.
    A friend who stands beside them is not given it: they have gone on since, and it would undo what they did.
  - *An order:* any actor, by the rules of every order; it waits up to a minute until the page says where the player stands. If that is not beside the actor, it is dropped, as before.
  - *Somebody placed beside the player:* waits for the same moment, once.
- **Is a late report too old?** For the character's own story it cannot be: the page's tail is dropped if the server has heard anything newer from this character (405), and what friends did for them meanwhile is written after
  it (1560). The shared world has gone on without them, so nothing of it is changed by such a report.
- **Not covered:** a script that shows or locks something no quest lists; an order to somebody the player no longer stands beside; a page closed for good, as long as the character does not come back on the same browser;
  a friend beside them who has *not* gone on gets nothing of such a late report either.
- **Proof:** `server/test/scriptact2543.test.ts` (the acts, the order, the actor placed, what is refused); Lua runner "finding 2543". Not played.
- **Needs:** engine rebake (client Lua) and peer image (server). Plane OT3-3357.
