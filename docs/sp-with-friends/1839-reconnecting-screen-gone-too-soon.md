# 1839: a connection lost in the first 20 seconds can lose its "Reconnecting" screen too soon

- **Where:** `play/index.html`, `finish()` in `__omwLoading`, and `netLostWatch`.
- **What:** the loading screen waits for the character's place by asking again every 200 ms, for 20 seconds at most. If the
  connection drops during that wait, "Reconnecting" is put up on the same screen, and the old wait takes it down when its
  time is over. It does not come back. The player sees the world and cannot move until the connection is there again.
- **Who is affected:** somebody whose connection drops between joining and being placed. **Severity:** low.
- **State:** open, only read; ticket OT3-3016. The wait for the shaders in the same function already asks whether the screen is still
  its own (`turn`, finding 1669); the wait for the place does not. The mend belongs there, with a look at every first arrival in a
  game, so it is left for after Christmas.
