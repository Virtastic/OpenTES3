# 382: a friend knocked down by a blow stood upright on every other screen

- **Where:** `openmw/files/data/scripts/mp/avatars.lua` (the peer's bar report), `server/src/core/playerstate.ts`
  `handleAvatarStatsBatch` (the relay), `global.lua` `MP_PlayerStatsDynamic` (the watcher).
- **What:** the peer reports each avatar's knockdown (`kd`) with its bars, but the server handed it
  only to the owner (`SelfStats`: hold still). Watchers' `PlayerStatsDynamic` carried no knockdown,
  so a friend floored by a strong blow (fatigue left) or a hard landing lay on the floor on their own
  screen and stood upright on everyone else's. A knockout at 0 fatigue already showed (the bar does it).
- **Reproduce:** A and B together; an NPC (or B) knocks A down with a heavy blow. B sees A standing.
- **Who:** every watcher of a friend in a fight. **Severity:** medium (visual; a downed friend in a fight
  looks like they are just standing there).
- **Root cause:** `kd` also covers paralysis, so it could not simply be forwarded (a paralysed body stands).
- **Fix:** the report carries `kdb` (the body's own knockdown only); the server relays it as
  `PlayerStatsDynamic.kd`; the watcher's `global.lua` lays the copy down with `mp.setKnockedDown`
  (the engine stands it up again at the end of the animation, as for any actor).
- **Proof:** `server/test/puppetknockdown.test.ts` (the relay test failed before, passes after;
  paralysis is not relayed; the Lua halves pinned). Needs an engine rebake (client `global.lua`),
  a peer rebuild (`avatars.lua` runs on the peer) and the server. OT3-1771.
