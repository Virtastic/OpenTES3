# 313: a warm resume snapped the player back to the server's last-heard spot

- **Where:** client Lua, `openmw/files/data/scripts/mp/global.lua` (restore step `position`), `restoregate.lua`.
- **What:** after an in-page reconnect (wifi blip, socket redial), the restore teleported the player to the record's position (the server's last-heard pose from before the outage) and re-asserted it for 8 s. A player who walked on during the outage snapped back; one falling when the link dropped was put back in the air and fell again.
- **Reproduce:** walk (or jump off a ledge), pull the network for 3 s, restore it: on the resume the character is put back where the last pose before the drop was.
- **Who:** every player on a flaky connection. **Severity:** medium (a second fall can kill: a teleport never resets the engine's fall height, only `CreatureStats::land` does, `mwphysics/mtphysics.cpp`, so the damage counts from the old height).
- **Root cause:** the 8 s hold exists to undo the engine's own late placement on a PAGE LOAD; it ran on warm resumes too, where there is no late placement and the client's live position is newer than the server's.
- **Fix:** `restoregate.keepLivePosition(warm, liveCell, livePos, stored)`: warm (live engine, same character) + same cell + within 8192 u keeps the live spot, no teleport, no hold. The server judges the next pose on its usual speed envelope. Cold logins, another cell or farther: teleport and hold as before.
- **Proof:** Lua runner block "finding 313" (7 checks). Needs an engine rebake. OT3-1773.
