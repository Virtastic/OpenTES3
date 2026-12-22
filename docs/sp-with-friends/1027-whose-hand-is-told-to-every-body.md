# 1027. Whose hand is whose, told to every body one by one

- **Where:** `openmw/files/data/scripts/mp/avatars.lua` (`pushAvatarPolicy`), `avatar.lua` (`pvp.handOf`).
- **Who is affected:** everybody on a full evening; nobody can tell with 30 players.
- **Severity:** high at 200 and more, none at 30.
- **Ticket:** OT3-2564.

## Cause

On the sim peer each player's body judges the blows it takes: is this another player's hand, and may that player hurt
me? For that it needs to know which body, follower or summon belongs to whom. That list is the same for all, but each
body got its own copy in its own event: packed once and unpacked once for each player, with a line for each player in
it. It goes out whenever anybody joins, leaves or enters another cell, and every 2 seconds.

## Fix

The list is written once, in the storage all scripts of the peer share, and a body looks into it when a blow or a
harmful spell arrives. Its own event keeps what is its own: who it is and who may hurt it. If the storage refuses, the
list travels with the event as before, because a body without it would judge nobody. The answers are the same.

## What it costs

The engine's real event packer (`openmw/components/lua/serialization.cpp`) under LuaJIT on the laptop, which was busy
and about half as fast as when idle. Best of 15, run twice.

| players | one push before | after |
|---|---|---|
| 50 | 1.8 to 2.5 ms | 0.2 to 0.3 ms |
| 100 | 6.2 to 7.0 ms | 0.6 ms |
| 200 | 26 to 30 ms | 1.2 to 1.3 ms |
| 256 | 48 to 49 ms | 1.1 to 1.6 ms |

A frame of the peer is 50 ms. With 200 bots that walk between cells, the server sent 4.9 pushes a second, so this was
about 13 to 15 % of a core on the busy laptop, about 7 % on an idle one by estimate. The real peer has not been measured.
The soak's bots stand still, so a soak hardly shows it.

## Proof

`wasm-build/lua-tests/handshare.lua` runs the two real scripts, one body per player. Four times the players pack less
than five times as much (sixteen times before: the failing test). Every body is asked about every other player's blow,
summon and follower, and about an NPC's: with nobody allowed, in a duel, with a one-way pair, for a newcomer, for one
who left, for a reloaded script and with a storage that refuses. All answers follow the rule. Lua runner complete, 5,960
passed.

Peer rebuild and engine rebake, because the Lua is shared.
