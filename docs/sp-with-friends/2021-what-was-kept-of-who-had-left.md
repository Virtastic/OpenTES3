# 2021: what the simulator kept of everybody who had left

- **Where:** simulator Lua: `avatars.lua` `forgetPlayer`, `actors.lua` `forgetFollowers`, `global.lua` `MP_PlayerLeaveWorld`.
- **What:** a player's number is not given again before 65,535 joins (`players.ts` `allocId`), so a row nobody clears stays until the
  simulator restarts. Nine tables did that for every player with a body here: their whole spell list as last seen, their cured
  diseases, the body their effects were read from, the time of the last resurrect, two times of the dead-latch mend, the hold of a
  respawn, and the two lists of NPCs a crime was claimed to. A player who left before they had a body also left their effects.
- **What it did:** memory, a few KB a visit. The crime lists cost more: every NPC's list of whom they are alarmed about goes over
  all of them, and the numbers of people long gone went out with the guard's mood to everybody near (at most 512 since 1876).
- **How to reproduce:** steal in front of a guard, log out without paying; the guard is alarmed about your old number for good.
- **Who:** the simulator of an evening with many people. **Severity:** low.
- **Fix (OT3-3096):** all of them are cleared when the player leaves the world.
- **Proof:** Lua runner: a player with a body and one without come, are resurrected, steal, and leave; then every table the shipped
  scripts can reach is searched for a row under their number. Before the mend it named these nine. The search also covers tables added
  later. Not played.
- **Ships with:** the simulator image (peer). Client Lua, but the page never fills these tables.
