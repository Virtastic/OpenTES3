# 001: A werewolf who waits several hours dies from its hunger (OT3-1031)

| | |
|---|---|
| Category | gameplay and mechanics (lycanthropy, rest and time) |
| Severity | high: an honest player dies, where vanilla leaves them at 7% health |
| Who | anyone, solo or with friends, on the multiplayer client (the peer rules the body) |
| Status | fixed in the code; needs an engine rebake and a run to prove it |
| Ticket | OT3-1031 (found while diagnosing OT3-1028) |

## Where

- `werehungerScript` (Bloodmoon.esm, a global script run by the player's client).
- `openmw/apps/openmw/mwscript/statsextensions.cpp` `withholdSelfLoss` (OT3-622).
- `openmw/files/data/scripts/mp/identity.lua` (the script-loss claim) and `player.lua`
  `MP_SelfStats` (the peer's report written to the local bar).

## What

`werehungerScript` drains an unfed wolf once per game hour:

```
set curhealth to ( Player->GetHealth )
set newhealth to ( curhealth * -0.23 )
Player->ModCurrentHealth newhealth
```

In vanilla the drain is geometric: 0.77^10 leaves 7% of the bar after 10 hours.

While the sim peer rules the player's body, OT3-622 withheld any loss a client script made to its
own player and claimed it from the avatar as `hp.script`. The local bar did not move, so the
script's next `GetHealth` read the bar from before the last drain. It kept reading it until the
peer's report came back, which takes a claim step (0.25 s), the server, and the peer's 4 Hz report.

The Wait dialog advances one game hour per 1/60 s (`timeadvancer.cpp`), and scripts run every
frame while it is open. A werewolf may Wait, though it may not Rest. So every hourly drain in one
claim round trip took 23% of the **same** stale bar, and the drains added up linearly instead of
geometrically. Five hours took 115% of the bar, and the wolf died.

A peer report sent before the avatar received the claim also lifted the bar back up, so that part
of the loss was read again by the next drain.

## How to reproduce

1. A character with lycanthropy (`PCWerewolf` 1), in wolf form at night, not fed, so
   `werehungerScript` has posted "Your lust for blood saps your strength".
2. Open the Wait dialog (T) and wait 10 hours.
3. Before the fix the wolf dies within about five hours. In vanilla, and after the fix, it ends
   at about 7% of its health.

## Root cause

A withheld loss was invisible to the next read of the same bar on the same engine.

## Fix

- `statsextensions.cpp` `withholdSelfLoss`: a **non-lethal** health loss is also applied to the
  local bar at once, as vanilla does, and recorded as "shown" (`MWMP::recordSelfScriptLossShown`).
  The claim to the avatar is unchanged. A lethal loss stays withheld: the avatar does the killing.
- `mp.takeSelfScriptLossShown` (luabindings.cpp, puppets.cpp/hpp).
- `identity.lua`: the shown part is taken with the loss. When a claim carries it, it is held "in
  flight" for 2 s. `identity.heldBar` writes a peer report as
  `min(report, max(localBar, report - held))`: a report taken before the avatar got the claim
  cannot put the shown loss back. A report that already carries it is taken as it is. A real raise
  on the peer larger than the held loss (a revive) still shows, and after 2 s the report rules
  again (for example, after the server refused the claim). When our own bars rule
  (`applyScriptLossLocally`), the shown part is not applied a second time.
- `player.lua` `MP_SelfStats` writes the held health bar, except while the engine holds the
  player dead (the stand-up needs the peer's bar as it is).

## Proof

- Lua runner (`wasm-build/lua-tests/run.lua`, OT3-622 block): ten hourly 23% drains, with a stale
  peer report of 100 after each one and a claim every third hour, end at 0.77^10 of the bar. The
  in-flight total equals the drained amount. A fresh report, a blow, a revive and the end of the
  hold each behave as described above. Only the part that was not shown is applied when our own
  bars rule. The old code has no `heldBar`, so the block fails on it.
- em++ `-fsyntax-only` (MEMORY64, SDL2 port): `statsextensions.cpp` and `puppets.cpp` pass.
  `luabindings.cpp` cannot be checked locally (no Recast headers in `deps/wasm64`). The change
  there is one line, beside the existing `takeSelfScriptLoss` binding.
- **To prove in a run:** s724 (lycanthropy) or a new scenario: a fed-then-hungry wolf waits 10 h
  through the Wait dialog and ends at 5-10% health, with about 3 `hp.script` claims.

Needs an **engine rebake** (C++ and client Lua). The peer image rebuilds with it.
