# 1497: a tab that was open across the release stood in "Could not join the world" with no way on but F5

- **Where:** `server/src/core/manifest.ts` (`EngineGate.refusal`), `server/src/net/connection.ts` (the hello).
- **What:** the version live now (8093645c, engine `541aa95e601e`) redials by itself after a restart. The new server refuses it as an old engine
  (`enforce = "refuse"`), and that page answers with a box: "your game build does not match the server", and one button, back to the characters. It
  says nothing of reloading. Every player who is in the game in the minute of the release stands there.
- **Why:** reloading at `BAD_ENGINE` came after that version (OT3-1962). What it does have is a reload, once per tab, at `BAD_CONTENT` (#88).
- **Fix:** a tab of exactly that engine is refused with `BAD_CONTENT`. It reloads, gets the new page and joins. If the reload brought the old page
  once more, it stops in a box that has a Reload button: no loop. Every other build is told `BAD_ENGINE` as before. One log line each,
  `engine.old_tab_reloads`. Nothing to configure, and after a rollback the pin takes that version in again before this is asked.
- **What such a player loses** (read in both versions, not played): a talk, a trade and an open chest are closed, and must be opened again: a trade
  not yet closed was never sent, nothing is paid and nothing given. What was done in the last second may be undone. The old page keeps nothing over a reload (the new
  one does, finding 1157): if its line was already dead when the server stopped, what was done on it, up to about 12 seconds, is lost, journal steps too.
- **Who:** everybody in the game at the release. **Severity:** medium.
- **Proof:** `server/test/oldtabreloads1497.test.ts`: the first test failed before; the last one runs the live page's own watcher out of the git history with both
  words. Not played in a browser. Server only: no rebake of the engine.
