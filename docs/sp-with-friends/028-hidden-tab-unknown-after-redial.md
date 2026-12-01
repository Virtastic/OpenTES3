# 028: A tab in the background is shown as running on the spot after a reconnect: the new session never hears it is hidden

| | |
|---|---|
| Category | multiplayer visuals, sessions, browser; live log |
| Severity | low-medium: friends see the player's avatar run in place for the whole session; the player is neither busy nor away |
| Who | every player whose session reconnects (or first connects) while the tab is in the background: a laptop lid, another tab during the 1-minute load, a background tab's dropped socket |
| Status | fixed, unbaked: 83346416c (branch ot3-fan-sp1063k). Engine rebake (client Lua) |
| Ticket | OT3-1063 (pass 11, queue item 1: the live log's recurring warnings) |

## Where

- `play/index.html`: `vis:hidden` / `vis:shown` on each `visibilitychange` (an edge only).
- `openmw/files/data/scripts/mp/player.lua`: sent `ClientVisibility` at once, Joined or not.
- `server/src/net/connection.ts`: a new connection starts `hidden = false`; `setHidden(true)` clears the run bit of
  the last pose and stands the avatar still; a binary event before IN_WORLD is dropped (`conn.binary_before_in_world`,
  6 on release 3c).

## What the live log shows

SaintVeloth: `conn.visibility hidden:true` at 11:18:46; the session dropped and rejoined at 11:21:23 and again at
11:22:37 with no visibility word; the next one the server heard was `hidden:true` at 11:25:41, so the tab had come
back in between unheard and the two sessions in between were judged visible throughout.

## Fix (83346416c)

`pagevis.lua` (pure) keeps the page's word. It is sent at once only to a Joined session; a session that joins while
the tab is hidden is told once (player.lua `movementTick`, before its Joined gate). A shown tab needs no word: a new
session starts visible.

## Proof

Lua runner 3941/0: the behaviour (hidden, drop, rejoin: told once; hidden while connecting: kept and told on the
join; shown while connecting: nothing) and the wiring checks, which fail on the old player.lua.

## Open

The closes themselves are unexplained: the server logs `player.leave_world` with no `conn.disconnect` reason for 7 of
10 leaves (the client's "Reconnecting" with no "nothing received" or "no answer" line, so the socket closed under
both). A reason on the server's close would tell a browser's background-tab drop from an edge timeout.

Since pass 12: finding 032 (b35ea7186) logs every close with its code, reason and closer (`conn.close`), and the
client prints its own side; the next live read after it ships can tell these closes apart.
