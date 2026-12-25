# 1636: when many logged in at once, everybody got the last part of their login only when the last of them was through

- **Where:** `server/src/net/connection.ts`, `wsSend`.
- **What:** a message of 512 bytes or more is compressed outside the main thread. It is ready one or more turns of the event loop later, and
  the next message of the same player waits for it. A login is a long row of such messages. While many arrive, each turn is somebody
  else's login (0.1 s), so a player's own row moved on one step at a time and ended with the crowd.
- **Measured, 200 made-up characters at once, real server code and tables, busy laptop:** half of them had their welcome after 10 to 11 s and
  their first cell after 22 s; the last one was through at 23 s. More compression jobs side by side (1000 instead of 10): the same.
  Without any compression: first cell for half of them after 7.1 s (welcome 6.9 s), the last at 15.6 s, and a quarter less work for the thread.
- **Who:** whoever comes back in a crowd, such as after a restart. Alone nobody notices. **Severity:** medium. The live version has it.
- **Fix (OT3-2893, server rebuild):** until 10 s after the entry a player's messages go out uncompressed; after that as before. It costs about
  300 KB for each login instead of the compressed size, against some 14 MB for the engine alone.
- **After, two rounds, on a busier machine:** first cell for half of them 0.3 s after their welcome (12.6 and 12.9 s; 19.6 and 19.9 s), no
  longer at the end (37 and 43 s).
- **With 256 at once, busy laptop:** before, half of them were in after 47 to 49 s and the last after 48 to 50 s (one earlier round lost 32 to the
  bench's own limit of 60 s); now 12 to 14 s and 31 to 33 s, two rounds, nobody refused, no stop of the server above 0.63 s.
- **Not touched:** the simulator's link never was compressed.
- **Proof:** `server/test/loginplain1636.test.ts` (fails without the change); `turnwriter.test.ts`, `worldline.test.ts`, `loophold.test.ts` as before.
