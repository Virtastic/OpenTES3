# 614. Every 2 seconds the sim peer read every player's whole pack in one frame

- **Where:** `openmw/files/data/scripts/mp/avatars.lua` (`avatarItemStatesTick`, `avatarEffectsTick`).
- **Who is affected:** everyone, from about 100 players: every NPC in the world hesitates every 2 s.
- **Severity:** medium with 100 players, high with 200 (longer than a whole frame).
- **Ticket:** OT3-1991.

## Cause

The peer reports the wear, charge and souls of each player's items to the server every 2 seconds, and
the effects on their body every second. One shared timer started both for **all** players in the same
frame.

## Fix

Each body has its own beat (`M.beatDue`): the same 2 s and 1 s, but spread over the frames by the
player's id, so a peer that builds all its bodies at once after a restart spreads them too. The first
report still comes within one period of the body. What is reported does not change; the server gets
more, smaller messages.

## Proof

- `wasm-build/lua-tests/peerstream.lua` (Lua runner): 100 players, 20 seconds. Before: 100 packs read in
  one frame. After: at most 6, each pack still every 2 s.
- Host benchmark (the real `snapAvatarItemStates` and `json.lua` under LuaJIT, stand-in items): 0.39 ms
  for a pack of 60 stacks, 0.80 ms for 120. All in one frame that was 39 ms with 100 players and 77 ms
  with 200 (80 and 161 ms with 120 stacks); spread, about 1 to 4 ms a frame. The real peer is
  **not measured**.

Needs a peer rebuild, and an engine rebake because the browser bakes the same scripts.
