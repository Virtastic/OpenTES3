# 1028. A log line a second for every player who moves

- **Where:** `openmw/files/data/scripts/mp/avatar.lua`, `onUpdate`.
- **Who is affected:** whoever reads the live log after a full evening; players see nothing.
- **Severity:** medium with 200 players.
- **Ticket:** OT3-2565.

## Cause

The peer once walked each player's body by the player's keys, and a line a second said how that went. Since the owner's
own position counts (`[limits] clientAuthority`, on by default and live), the body is placed and does not walk. The line
was still written, with `speed=0`, for every player who moved: about 230 bytes each. In the live log it was 18,527 of
358,362 lines, with few players online. With 200 it would be up to 200 lines a second.

## Fix

Only a body that walks by its owner's keys says how. Scenario s172 prints these lines when there are any and judges
nothing by them.

## Proof

`wasm-build/lua-tests/run.lua`: 5 s of walking give 5 lines for a walking body, and none for a placed one (5 before).

Peer rebuild and engine rebake, because the Lua is shared.
