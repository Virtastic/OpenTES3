# 025: Recall and Intervention carry your followers and escorts with you (vanilla leaves them)

| | |
|---|---|
| Category | followers and escorts; magic (Mark/Recall, Almsivi and Divine Intervention); vanilla rules |
| Severity | low-medium: a convenience in most cases, but an escort quest can be finished by teleporting the escortee (Recall or an Intervention to a temple or shrine), which vanilla does not allow; quest followers arrive in places their scripts never expected |
| Who | every player with a follower or escort who casts Recall or an Intervention (spell, scroll, ring) to a destination beyond FOLLOW_RANGE |
| Status | OPEN, DECISION for the maintainer (vanilla rule versus the current convenience); proposed fix below, not implemented |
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
