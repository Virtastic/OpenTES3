# 695: after some deaths the respawned player could not move until they reloaded the page

**Where:** `openmw/files/data/scripts/mp/deathwait.lua` (`unlock`). Plane OT3-2030.

**What a player sees.** They put on the Ring of Hircine in the middle of a fight. The screen fades while they turn, and
they are killed. After "Returning in 60..." they stand in Seyda Neen and nothing works: no walking, no attack. Only a
page reload helps. The same with a werewolf's nightly change, or a death during Almalexia's speech.

**Who is affected:** anyone who dies while a quest script has their controls, alone or in a group. Rare, but it looks
like a dead game. High.

**Cause.** The death wait switches the controls off, keeps what each switch was, and puts that back at the respawn. A
script that had called `DisablePlayerControls` left "off" to be put back. Its own `EnablePlayerControls` either came
during the wait, where it is overridden on purpose, or never came, because the room it belongs to is no longer loaded.

**Fix.** The respawn always gives the controls back. The other four switches still go back to what they were: only
character creation turns them off.

**Proof.** The "finding 695" checks in `wasm-build/lua-tests/run.lua`: the respawn check failed before, passes after.
Whole Lua run: 4752 passed. In a browser: s2036, passed on `65b8c54f`, 24 December. Needs an engine rebake.
