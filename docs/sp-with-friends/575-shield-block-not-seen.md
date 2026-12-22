# 575: a shield block was a sound and nothing else, and nothing at all for friends

- **Where:** `player.lua` `MP_SelfStats`, `server/src/core/playerstate.ts` (the peer's bar report), `global.lua`
  `MP_PlayerStatsDynamic`, `puppet.lua` `MP_Blocked` (new), `shared.lua` `newFlinch().block`.
- **What:** when your shield stops a blow you heard the clang and your shield arm did not move, in either view. A
  friend beside you saw and heard nothing: a blow that landed on you and did no harm.
- **Who:** everybody with a shield, and whoever fights beside them. **Severity:** low (looks and sound only).
- **Root cause:** the block happens on the peer (`combat.cpp` `blockMeleeAttack`), and only the peer's engine is told to
  play it. The owner was sent the sound (backlog 312); nothing was sent to anybody else.
- **Fix (OT3-2000):** the owner's body plays the shield animation as the engine does (the shield arm over
  everything, the legs left to the walk). The server puts the same checked sound name on the bars it already
  sends to those near, and their copy of the blocker raises its shield and sounds it.
- **Traffic:** 0 bytes per second until somebody blocks, no extra message. A block adds 21 bytes to a message that
  goes out anyway, per player near the blocker; at one block a second that is 21 bytes per second each.
- **Proof:** `avatarstats.test.ts` "backlog 312" (a watcher gets the block; it failed first; a name off the list
  still goes to nobody). Lua runner "finding 575": the player's own body, the relay to the copy, and the copy
  (four checks failed first). Needs a server rebuild and an engine rebake. No scenario has run.
- **Left:** when an NPC's shield stops a player's blow, nothing is shown or heard: the peer notes blocks for
  players only.
