# 2663: a quest target died behind an open menu, and the page went before the menu did

- **Where:** `server/src/core/deathscene.ts` (`clock`, `tryPlay`), `inMenu` in `server/src/server.ts`.
- **What:** the part of finding 2599 that was left open there. 61 of the game's scripts do nothing while a menu is open, so they read a
  death only when it closes. Until then the page keeps the death for them (2599). The server keeps it too, on the character, until the
  script has had it on the screen (finding 1430), but it counted eight seconds as enough, menu or not. If the page went in between
  (closed, reloaded, crashed, the connection lost for good), nobody had the death any more.
- **How to reproduce:** a target dies behind an open pack, map, journal, talk or Social panel (a poison that goes on working, a
  summon, a follower, a friend's blow). Nine seconds later reload the page with the menu still open.
- **Who is affected:** as in 2599: the killer alone, or a party in which nobody's page read the death.
- **Severity:** high, rare: the target is dead, the stage is never written, and the quest stands still for good. Live has it.
- **Fix (OT3-3633):** the eight seconds stand still while the page says that a window is open (`UiBusy`, renewed every 20 s; the arrest of
  finding 1534 goes by the same word). An owed death is not played behind an open window either: it waits until the window closes.
  A stage or a count that the page reports strikes the death off at once, as before.
- **Side effect:** a script that reads the death and writes nothing leaves it owed while a menu is open. If the page goes then, the body
  falls once more at the return, and the script again writes nothing.
- **What it does not mend:** the menu stays open for over a minute, is then closed, and the page stays. The engine has dropped the death's
  credit after 60 seconds: finding 2599 (OT3-3632), which needs an engine of its own.
- **Gap in the two forms for the live release** (they stand without finding 2595): a line that dies silently with a window open. The page's
  word for the window can lapse up to about 24 s before the server drops the line; in that time the death is still struck off as seen.
- **Proof:** tests in `server/test/deathscene1430.test.ts` ("finding 2663"), some of them on a running server: the page closed behind the
  window, a window open for three hours, a counted hunter, a script that writes nothing, two more logins. s2441 (a poison, an open pack, a
  reload after 15 s) with `s2441plan.test.ts`. The tests are green (27 December); s2441 passed on January's images (tree d89ed4280, 26 December).
- **In the release of 1 January** with finding 2595, whose clock it shares, so the gap above is closed there: the page must have been heard as well.
- **Another way that was not taken (ec9c84c25, OT3-3632):** tables that mark 50 of the 61 scripts, and a death shown once more when no stage has come. It covers fewer scripts and shows one death too many to whoever
  rightly gets nothing. With the clock standing still behind a window nothing is left for it to do.
- **Second readers:** two, yes to all forms, by reading.
- **Needs:** the server (peer image). No engine rebake.
