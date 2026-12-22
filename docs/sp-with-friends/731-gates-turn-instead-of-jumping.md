# 731: a gate turned by a script jumped instead of turning

- **Where:** `openmw/files/data/scripts/mp/scriptfx.lua` (`flushPoses`, `MP_ObjectPose`), `server/src/core/scriptfx.ts`.
- **What:** with script classes on, a script that turns an object runs on the sim peer alone. The peer tells the pose when
  the object has been still for 0.3 s, or every 2 s while it keeps turning, and each client put its copy there at once.
- **What the player sees:**
  - *Arkngthand* (`arkn_doors`, the first errand for Caius and Hasphat): the crank's two stone doors take 23 s to open and
    close. They moved in jumps, one every 2 s.
  - *The trader's bar door* (`bardoor`, 13 of them, two in Balmora): nothing for the whole turn, then it stands open.
  - The same for Dagoth Ur's outer doors and the Shishi platform.
- **How to reproduce:** script classes on; turn the crank at Arkngthand and look at the doors.
- **Who:** everybody, alone or not. **Severity:** low (looks only; the doors opened).
- **Root cause:** a pose is sent seldom on purpose (one message, not one a frame), and nothing said how long the way
  to it had taken.
- **Fix (OT3-2396):** the pose carries `t`, the seconds the script took over it (at most 3). A client turns its copy from
  where it stands to the pose in that time, the short way round, so it runs up to 2 s behind the peer. The server keeps the
  pose without `t`: who comes in later sees the gate as it stands. A turn about two axes at once is still one jump: two
  sets of three angles can mean the same rotation, and the way between them could be any.
- **Old and new together:** a client or a peer without this ignores or omits `t` and it is as before.
- **Proof:** `server/test/scriptfx.test.ts` (the new test failed on the old server code) and the Lua runner, "finding 731"
  (three checks failed on the old client code; now 5637 passed, 0 failed). **Read, not run:** what the player sees; no gate was
  turned in a real engine and there is no scenario.
- **Needs:** an engine rebake (client Lua), a peer image rebuild (the peer's Lua and the server). Either order is safe.
