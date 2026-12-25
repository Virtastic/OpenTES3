# 211: a companion still fighting is left in the street when its leader goes through a door

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`canFollowThroughDoor`, the peer's
  follow-teleport in `MP_PlayerCellChange`).
- **What:** the peer carried a leader's followers through a door, onto a strider or boat, only if
  they were not in combat (`actors.inCombat`, any fight). Vanilla's `ActionTeleport::executeImp`
  calls `getFollowers(actor, ..., includeHostiles = true)` for the player: every follower within
  800 u comes along, fighting or not; only `stayoutside == 1` keeps one out of an interior.
- **Reproduce:** A hires a companion; A and B fight a mudcrab beside the Seyda Neen tradehouse;
  while the companion is still on the mudcrab, A goes through the door (or takes the strider).
  The companion stays outside, finishes the fight and stands at the door; A is a cell away.
- **Who:** any party: with friends the companion is often still on a friend's target when its
  leader moves on (alone, the player usually finishes the fight first).
- **Severity:** medium (a hired companion left behind; the player walks back to fetch it).
- **Root cause:** the backlog-159 rule read "a follower mid-fight should not be yanked", a
  deliberate departure from vanilla's includeHostiles=true for the player.
- **Fix (OT3-1705):** `shared.followsThroughDoor(dist, stayOutside, fromExterior, toInterior)`,
  vanilla's rule (800 u, stayoutside), used by `canFollowThroughDoor`; combat is no longer read.
- **Proof:** Lua runner "finding 211" checks (fail before, 4414/0 after). Peer Lua: engine rebake
  and peer rebuild. Scenario: none yet.
