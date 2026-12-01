# 025: Recall and Intervention carry your followers and escorts with you (vanilla leaves them)

| | |
|---|---|
| Category | followers and escorts; magic (Mark/Recall, Almsivi and Divine Intervention); vanilla rules |
| Severity | low-medium: a convenience in most cases, but an escort quest can be finished by teleporting the escortee (Recall or an Intervention to a temple or shrine), which vanilla does not allow; quest followers arrive in places their scripts never expected |
| Who | every player with a follower or escort who casts Recall or an Intervention (spell, scroll, ring) to a destination beyond FOLLOW_RANGE |
| Status | DECIDED (2026-12-01, delegated): the vanilla rule. Fixed, unbaked (see INDEX: engine + peer) |
| Ticket | OT3-1063 (queue item: "Almsivi/Divine Intervention and Recall with followers") |

## Vanilla (the engine's own rule)

OpenMW passes `teleportFollowers` to every `MWWorld::ActionTeleport`:

- doors (`mwclass/door.cpp`) and travel services (`mwgui/travelwindow.cpp`: `ActionTeleport(cellId, pos, true)`):
  followers come along;
- Recall (`mwmechanics/spelleffects.cpp`: `ActionTeleport(markedCell, markedPos, false)`), Almsivi and Divine
  Intervention (`mwworld/worldimp.cpp` `teleportToClosestMarker`: `ActionTeleport(cellId, marker, false)`): they
  do NOT. The companion stays where it stood; the player goes back for it.

## What the multiplayer game does

On the sim peer a follower follows an AVATAR, which the engine does not treat as a player, so
`global.lua` `MP_PlayerCellChange` carries the followers itself (`actors.followersOf`, "COMPANIONS COME THROUGH THE
DOOR TOO", line ~2793). It does not know WHY the avatar moved: every cell change that is not a short outdoor hop
(`shared.followersWalkTo`, FOLLOW_RANGE; OT3-1002 already left a short outdoor Recall to walking) carries them.
So a Recall from Balmora to Caldera, or a Divine Intervention from a dungeon to Wolverine Hall, brings every
follower and escort along.

The client knows the cause (its own engine ran `ActionTeleport(..., false)`); the server knows a cast happened
(`player.lastCastAt`, `casts`) but not its effect for a scroll or a ring (an enchantment id). The peer gets neither.

## Proposed fix (if the maintainer chooses vanilla)

1. Engine: `ActionTeleport::execute` on the player with `mTeleportFollowers == false` notes the move
   (`MWMP::noteSelfLoneTeleport(cell, pos)`, the same pattern as `takeSelfScriptMove`, OT3-349).
2. Client: player.lua's cell-change send (`selfReconcileTick`) takes that note when it matches the jump and adds
   `alone = true` to PlayerCellChange.
3. Server: connection.ts relays `alone` to the peer (line ~2184). It can only make the peer carry less, so it
   needs no trust.
4. Peer: `MP_PlayerCellChange` skips `carryFollowers` when `data.alone`. The followers keep their Follow package
   in the old cell, as in vanilla (their follows persist, CellDoc.follows).
5. A scenario on s452 (Mark and Recall) with a recruited follower: after a far Recall the follower is still in the
   old cell; after a door it comes along.

## Not a defect

- The followers of OTHER party members are not carried by your Recall (only `followersOf(<your id>)`), as in
  vanilla.
- Travel services and doors carry followers, as in vanilla.

## Decision (2026-12-01, delegated; DECISIONS-V2 "Finding 025")

The vanilla rule: Recall, Almsivi and Divine Intervention (and the console's COC/COE and the engine's void reset, every
ActionTeleport with teleportFollowers false) leave the followers and escorts where they stood. Why: it is the
single-player game's rule; an escort quest must be walked, never teleported (Recall to the goal finished it); quest
followers' scripts expect to be walked to places; a companion left behind is fetched as in vanilla (it keeps its
Follow package and its persisted follow). Doors and travel services still carry them.

## Fix (pass 24)

1. Engine: `ActionTeleport::executeImp` asks, BEFORE the move (the player's Ptr changes with its cell), whether it
   moves the local player without its followers; after it, `MWMP::noteSelfLoneTeleport` keeps where it put them
   (client only), taken by `mp.takeSelfLoneTeleport` (luabindings). C++ read, not compiled.
2. Client: player.lua drains it every frame; `shared.loneJump` (same cell, within SNAP 256, within SCRIPT_MOVE_S)
   marks the jump's PlayerCellChange `alone = true`.
3. Server: connection.ts takes `alone === true` from a human and hands it to the peer only (it can only make the peer
   carry fewer followers, so it needs no trust).
4. Peer: global.lua `MP_PlayerCellChange` carries followers only when `shared.carriesFollowers` (not `alone`, not a
   short open-world hop, OT3-1002).

**Proof.** server/test/lonerecall.test.ts (the peer gets `alone`, a watcher never does, only `true` counts; fails on
the old server). Lua runner 4038 passed (6 new: a far Recall and an Intervention into an interior marked alone carry
nobody, the same moves unmarked still carry, the short hop still walks, loneJump's window, the player.lua wiring;
OT3-1002's wiring check follows the new call). To play: s452 (Mark and Recall) with a recruited follower: after a far
Recall the follower is still in the old cell; after a door it comes along.
