# 042: Bouncing through one door could trip the 8-loads-per-10-s cap, and the refused door left the client in the wrong room

| | |
|---|---|
| Category | anti-cheat false positive, doors, sessions |
| Severity | medium when it happens: the client is in one room and the server and the peer in another until the next door |
| Who | a player who goes back and forth through one door quickly: shaking off a pursuer, dodging a fight at the threshold, a door game with a friend, checking outside and stepping back in |
| Status | fixed, unbaked (a86caa850). Peer (server TS) |
| Ticket | OT3-1063 (pass 15, queue item 1) |

## Where

- `server/src/net/connection.ts` `cellLoadRefused` (OT3-278): every load-type cell change (an interior on either side, or
  an exterior jump beyond the visible grid) counted against `[limits] cellLoadsPer10s` (8). The 9th in any 10 s was
  refused.
- `handleCellChange` returns on a refusal: `player.cellKey` stays the old cell, and nothing goes back to the client.
- `openmw/files/data/scripts/mp/player.lua`: the cell watcher sets `lastCellKey` when it sends `PlayerCellChange`, so a
  refused change is never resent.

## How fast honest door hops are (read from the code)

- `scene.cpp` `changeToInteriorCell`: the fade out (0.5 s) and fade in are visual only. The load is synchronous, in the
  same frame as the activation, and nothing blocks the next activation.
- A room the player just left is still in the engine's cell and resource caches, so the reload is short. The cost of a
  hop is mostly the human's: turn round to the door (the arrival marker usually faces into the room) and press Activate.
  That is roughly 1 s.
- 8 changes in 10 s means 1.25 s per hop, sustained for 8 hops. A deliberate bounce reaches that. Walking to a different
  door never does.
- Arrival time also matters. The server timestamps a change when it arrives, so a stalled socket (Wi-Fi, mobile, up to
  the 50 s pong deadline) delivers a burst of queued changes at once.
- The live logs I have don't show it: there are no `conn.cell_load_flood` lines on release 3c or 4, and the busiest
  human had 1 load in 10 s. But few people played those releases, and `config.default.toml` itself says the cap should
  never trip in honest play.

## What a refusal did

The client stood in room B. The server and the peer's avatar stayed in room A, so:
- B's positions were judged against A (speed envelope, reconciliation);
- hits, takes and talk with B's NPCs and containers were refused as "another cell";
- friends saw the player at B's coordinates inside A.

This lasted until the next door. Each refusal also added a `cell_load_flood` moderation anomaly against the account,
and 30 refusals in 60 s disconnected it.

## Root cause

The cap is there to protect the shared peer from a client naming new cells nonstop. A room the player left or entered
a moment ago is one the peer has just held, but the cap counted a return trip exactly like a new room.

## Fix

`cellLoadRefused` now remembers the cells each player left or entered through a load-type change in the last 10 s
(`Player.cellsSeen`):
- A change into one of those cells is a hop. It does not count against `cellLoadsPer10s`.
- A change into any other cell is a load and counts as before (8 per 10 s). Reaching a new room means walking to its door.
- Hops of any kind are capped at twice the load cap (16 per 10 s). A modified client bouncing two rooms as fast as it can
  send is still bounded.
- The flood line now also reports `hopsLast10s`. `config.default.toml` documents the rule.

## Not changed (noted)

- A refused change still isn't reported back to the client, so it stays desynchronised until its next door. With this
  fix that should only happen to a client past the cap that honest play cannot reach.
- Sending the client back would mean the engine moving the player through a load screen on the server's word. That is
  a larger change, and nothing honest needs it now.

## Proof

`server/test/cellloads.test.ts`:
- **New test.** With the cap at 4, the player goes out through a shop door and back in 8 times, and every hop is taken;
  the 9th hop (twice the cap) is refused. On the old code it fails at hop 5 ("hop 5 through the same door is taken").
- **Existing test.** It now uses distinct rooms: a 5th new room in 10 s is refused, and the kick still comes after more
  than `cellLoadKickAfter` refusals.

doorlinks, fartravel, moveenforce, cellbudget, respawntown, configcheck and playtest-profile pass, and tsc is clean.
