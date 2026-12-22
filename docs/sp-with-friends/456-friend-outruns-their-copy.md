# 456: a friend faster than their copy ran away from it and was teleported after

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (steering), `server/src/core/playerstate.ts` (`baseSpeed`).
- **What:** a copy moves with its own body's stats. The bars carry the friend's *base Speed* (backlog 134) and
  nothing else that sets a pace. A run is (100 + Speed) x (1.75 + Athletics / 100), so Athletics, a Speed potion, a
  spell or the Boots of Blinding Speed left the copy slower than the friend. The engine lets a copy go 1.25x its
  own speed; past that the gap grew to 256 u, the copy was teleported, and it began again.
- **Live (nine days, anonymised):** the drift telemetry of one player's three sessions with a friend has a window
  maximum of 240-310 u (the snap line) in 13 of 170, 21 of 99 and 19 of 163 ten-second windows. The friend's view
  back: 5 of 376 and 4 of 144. The simulated case gives the same figures (p50 140-190, max 285-310). The
  players' real Athletics and Speed are not in the log, so the cause of those windows is inferred, not proven;
  doors and walls can produce the same maximum. Frame rate alone does not produce it (simulated at 20-22 fps).
- **Reproduce:** a friend with Athletics 70, or on a +50 Speed potion, runs in a straight line past you.
- **Who:** everyone who watches a friend run. **Severity:** high (movement looks broken; you swing at a copy
  that is up to 256 u from the friend).
- **Fix:** `friend.keepPace`: when the stream has outrun the body's own top speed for 0.3 s, the body's Speed is
  raised to match. It is this screen's copy only and nothing goes on the wire. The 1 Hz bars keep the raise. A
  swimming or flying copy is steered by its real top speed (`getMaxSpeed`), which is about half its run speed.
- **Proof:** Lua runner, block 456: Athletics 70, a +50 Speed potion, the Boots, 20 fps and swimming all snapped
  before and none do after. Needs an engine rebake (client Lua). Not seen in a browser yet. OT3-1862.
