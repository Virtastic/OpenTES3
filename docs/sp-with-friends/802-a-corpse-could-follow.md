# 802: a dead friend could press Follow, and paid for it

- **Where:** `server/src/server.ts` (what the social module and `/stuck` ask before moving a player).
- **What:** a dead player lies for 60 seconds before the respawn. The checks before a Follow, an invite, a summon and
  `/stuck` asked only whether the player was "downed", a state that is off by default. A corpse counted as standing.
  The dead friend paid the fare, the body was moved to the leader, and the respawn then took them to
  their last town. The leader and the fare were both gone.
- **Live:** no case seen. Found by reading the code.
- **Reproduce:** `server/test/partytravel-honest.test.ts` and `server/test/stuck.test.ts`, "finding 802".
- **Who:** a party where one friend dies as the leader leaves by strider, boat or guide. **Severity:** medium.
- **Fix:** the death wait counts as down for all four, as it does for trades since finding 370. The Follow card comes
  back for the rest of its minute (finding 461), so a friend who respawns in time can still use it.
- **Proof:** both tests failed before (the corpse was moved) and pass after. Server rebuild only. OT3-2082.
