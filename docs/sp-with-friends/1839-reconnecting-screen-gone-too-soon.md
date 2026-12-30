# 1839: a connection lost in the first 20 seconds can lose its "Reconnecting" screen too soon

- **Where:** `play/index.html`, `finish()` in `__omwLoading`, and `netLostWatch`.
- **What:** the loading screen waits for the character's place by asking again every 200 ms, for 20 seconds at most. If the
  connection drops during that wait, "Reconnecting" is put up on the same screen, and the old wait takes it down when its
  time is over. It does not come back. The player sees the world and cannot move until the connection is there again.
- **Who is affected:** somebody whose connection drops between joining and being placed. **Severity:** low.
- **Mend (January):** the wait takes down only the screen it was asked for, as the wait for the shaders already did (`turn`, finding 1669).
  It goes on asking after that, because the question also lifts the pause that lasts until the character is placed. Whoever puts up a
  screen later ends it themselves (read for all of them: settling, reconnect, restart, the line for a place, doors).
- **Proof:** `server/test/placewait1839.test.ts`. Not played: `s2211` cuts the connection at that moment. Page only. OT3-3016.
