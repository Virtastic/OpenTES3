# 2599: A quest target died while a menu was open, and its script never read the death

- **Where:** `openmw/apps/openmw/mwmp/puppets.cpp` (`grantOnDeath`, `takeOnDeathGrant`), `openmw/apps/openmw/engine.cpp` (`executeLocalScripts`).
- **What:** 61 scripts of the game that run on the player's page return at once while `MenuMode` is 1, before they ask `OnDeath`. The page lets such a script read `OnDeath` only with the server's credit for that death
  (OT3-292), and the credit was good for 60 seconds of the clock. In the original a menu stops the world; here the world goes on. Whoever had the pack, the map, the journal or a talk open when the target died, and closed it after more
  than a minute, closed it to a script that was told nobody had died.
- **No rescue:** the server notes a death as shown after 8 seconds (finding 1430), menu or not, and does not play it again (until finding 2663).
- **Who is affected:** the killer alone, or a party in which everybody's page missed it; where one page read the death, party credit brings the stage to the others. The Morag Tong's and the Hlaalu writs, Larienna Macrina, Falco Galenus,
  Tharsten Heart-Fang (Hircine's ring), Golena Sadri, Almalexia, the Dark Brotherhood's assassins, the first Dagoth Ur (his doors). The live game and the Christmas build have it.
- **How to reproduce:** a target dies behind an open pack (a poison that goes on working, a summon, a follower, a friend's blow), and the pack stays open for over a minute.
- **Severity:** high, rare: the target is dead, the stage is never written, and the quest stands still for good.
- **Fix (OT3-3632):** a credit has an age instead of a time. It grows once a frame, just before the scripts run, and not while a menu is open (`mwmp/deathcredit.hpp`; the menu is the same question `MenuMode` asks). In play it is good for 60 seconds as
  before, and one frame counts for a second at most, so a long load or a hidden tab does not eat it. One credit a body, a later one takes its place; at most 256, the oldest goes first, so a menu left open for hours holds no growing list.
- **Not covered here:** a page reloaded or closed more than 8 seconds after the death and before the script read it, with the menu still open or the tab hidden. The credit goes with the page. That is the server's part, finding 2663 (OT3-3633).
- **Proof:** `server/test/deathcredit2599.test.ts` (the rule compiled and played against such a script; the engine's side read). Not run. s2437 passed on January's images (26 December).
- **Needs:** engine rebake. Works with any server.

## Whoever rises again behind the menu (OT3-3612)

- **What:** the six spriggans who raise themselves (Raven Rock's four, `CO_10`; the forest's; the seed grove's) count their deaths in a variable of their script, on every player's page. If she dies and rises while a friend has a menu open, the rise
  ended the death on that page (OT3-831: whoever stands up again is no longer the one who died), and the closed menu found nothing to read.
- **Severity:** low to medium. That friend counts one death too few, and their page then orders one more rise: she has to be felled once more. No quest stands still, nothing is lost. The live game has it.
- **Fix:** when an actor's own script raises them and the server's credit for the death still waits on this page, the death stays to be read (`mp.resurrect(obj, { script = true })`, `luabindings.cpp`; `actors.lua` `reviveLocal`). Every other
  rise ends the death as before: a reset, a respawn, a death the server forgot. Without a credit nothing is kept, so a bystander reads nothing.
- **Not covered:** two deaths behind one menu count as one. Death and rise within one frame of over a second (a cell load, a slow hidden tab): the page then still has her standing when the rise comes, and may leave her lying until her next bars;
  from reading, not seen.
- **Proof:** Lua runner, "OT3-3612" (what the page tells the engine, and the engine's lines read). Not run. Not played: s2440.
- **Needs:** engine rebake, with the first part of this page (without it the credit is gone after a minute).

**Played on 28 December (s2440, engine 8896145e6d55): not enough.** The friend's page read two of three deaths, and she rose a third
time. Where she dies in a phase, the simulator stands its own body up again at once, so her script's order found her alive there and the
rise went out without the word that her own script had raised her; the friend's page took her for somebody forgotten and dropped the
unread death. `actors.riseUntold` (actors.lua, scriptorders.lua) marks that rise too. The page's own log (second play, the same day) showed the rise that came first: the `ObjectEnabled` with `revive`, a tenth of a second before
the `ActorRevive`. `objects.reviveBody` raised her without `script`, and the unread death was gone. It says `script` now. Lua runner,
"finding 2599". Engine and server image.
