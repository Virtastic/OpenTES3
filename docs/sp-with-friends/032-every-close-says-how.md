# 032: A dropped session left no reason: the server logged only its own closes, and the client lost the close code behind the error callback

| | |
|---|---|
| Category | observability, sessions, live log |
| Severity | medium (operations): 7 of 10 live leaves on release 3c could not be told apart (a background tab, the edge, a wifi hop, a closed tab) |
| Who | every session; matters most for the background-tab reconnects of finding 028 |
| Status | fixed, unbaked: b35ea7186 (branch ot3-fan-sp1063l). Peer (server TS) and engine rebake (client Lua, C++) |
| Ticket | OT3-1063 (pass 12, queue item 1) |

## Where

- `server/src/net/connection.ts`: `ws.on('close', () => this.cleanup())` dropped the code and reason; `conn.disconnect`
  is logged only by `disconnect()`, the server's own close.
- `server/src/net/ws.ts`: the keepalive's `ws.terminate()` (no pong for 50 s) logged `ws.pong_timeout_drop {}`, with no
  player, and the socket then closed 1006, the same as a cut.
- `openmw/apps/openmw/mwmp/netmanager.cpp`: both transports fire the error callback before the close (the browser's
  "fail the WebSocket connection", and the native reader's Error then Close). The error callback reported the close as
  `(0, "websocket error")` and marked the socket dead, so the close callback right behind it, which carries the code,
  was ignored. `mp.status().closeCode` was 0 for every abnormal close, and no Lua printed it anyway.

## What the live log showed (release 3c, finding 028 "Open")

`player.leave_world` with no `conn.disconnect` for 7 of 10 leaves; the client said "Reconnecting" with no "nothing
received" or "no answer" line, so the socket closed under both sides.

## Fix (b35ea7186)

- Server: one `conn.close` line for every socket (`net/closeinfo.ts`): `code` and `codeName` (going_away, abnormal,
  ...), the peer's `reason` (cut to 123 bytes, control characters out), `by` = `server` (with its `serverCode`),
  `keepalive` (with `pongSilentMs`: ws.ts marks what it terminates) or `client`, the session `state` before the
  teardown, `hidden` (the tab's last word), `leaving` (PlayerLeaving), `silentMs` since the last inbound frame and the
  socket's `ageMs`. Info level; no harness classifier matches it.
- Engine: the close callback's code and reason replace the error's placeholder (once per socket).
- Client Lua: `net.onClose` prints `[mp] socket closed: code N (reason) in <state>, last frame N s before` (or
  "nothing received yet" before the socket opened), which reaches the client log.

How to read it: `by:keepalive` with `hidden:true` = a background tab frozen by the browser; `by:client code:1001` =
the tab closed or navigated; `by:client code:1006 silentMs` small = the connection cut under both (wifi, the edge);
the client's own line then says what its side saw.

## Proof

`server/test/closeinfo.test.ts` (a client's 4001 "tab frozen" close and a server BAD_PROTO close, both logged with
code, reason and closer; the field rules) fails on the old code (no conn.close). Lua runner 3949/0 (the line before
open and in the world; the netmanager wiring). tsc clean. netmanager.cpp read, not compiled.
