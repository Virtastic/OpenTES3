# 1875: the packs of a crowd in one message closed the simulator's connection

- **Where:** `server/src/net/ws.ts`, `server/src/net/connection.ts`, `server/src/proto/lser.ts`; the simulator's `avatars.lua`.
- **What:** `[limits] maxMsgBytes` (262,144 bytes) held for the simulator too. A larger message makes the socket library close the
  connection (1009): the simulator is gone and the world stands still until it has dialled again. Below that size but above
  65,536 values, the message was thrown away (`conn.bad_lser`, `NODES`). The report on the wear and charge of each player's
  pack lists every stack, and all packs due in one frame went out in one message.
- **How many:** 100 stacks are 5,358 bytes and 707 values, 300 stacks 16,208 and 2,107 (measured with the encoder). So 48 players
  with 100 stacks, or 16 with 300, in one frame. The looks are spread over 2 seconds (finding 614): it takes a hitch of about
  1 s with 100 players, 0.5 s with 200, if all of them have something to report (calculated).
- **Who:** the whole world at once. **Severity:** high from 100 players on. The live build has every player in one report every two
  seconds, so 30 players with more than about 160 stacks each would do; its log of 14 days shows no such case.
- **Fix (OT3-3039):** (a) once a connection has proved to be the simulator, it may send 16 MB and 2,000,000 values; for all others, and
  before the login, the bound stays; above 8 MB an error line `simpeer.message_near_limit`. (b) The simulator starts a new
  message after 1,500 stacks.
- **Proof:** `server/test/peerbigreport1875.test.ts` (before: the socket was closed), `wasm-build/lua-tests/peerstream.lua` for (b).
  Server rebuild for (a), which is enough alone; peer rebuild for (b). No scenario has run.
