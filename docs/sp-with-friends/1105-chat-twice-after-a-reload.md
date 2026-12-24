# 1105: after a reload or a reconnect the whole conversation stood in the chat twice

- **Where:** `play/index.html` (the kept chat), `openmw/files/data/scripts/mp/player.lua` (`pushMessage`),
  `server/src/core/chat.ts` and the replay in `server/src/server.ts`.
- **What:** press F5, or lose the connection for a moment (every deploy does it to everybody): the last lines of world,
  global, fellowship and guild chat were repeated under the ones already there, up to 50 of them, again on each
  reconnect. Whispers and party lines are not sent again, so the repeats pushed them out of the 50-line log.
- **How to reproduce:** say two lines in World, reload the page, press Enter: four lines.
- **Who:** everybody who reloads or reconnects. **Severity:** medium.
- **Root cause:** two fixes for one loss. The page keeps its lines over a reload and the game keeps its log over a
  redial, and the server sends its last lines on every join for those who have none. Nothing told a repeated line from
  a new one.
- **Fix (OT3-2163):** a line that is kept for the replay carries when it was said, both live and when it is sent again,
  and the replay is marked. The game's log and the page drop a replayed line that is not newer than the newest they
  hold. What was said while the player was away still arrives; a new tab still gets everything.
- **Proof:** `chatreplaytwice.test.ts` (2 tests) and the Lua runner (5 checks, 4 failing before: "one, two" became
  "one, two, one, two"). In a browser: s2081, passed on `65b8c54f`, 24 December.
- **Ships with:** the server image, an engine rebake and the page. Any one of them without the others behaves as before.
  Lines a tab kept from the release before carry no time, so the first reload after the release can still repeat them.
