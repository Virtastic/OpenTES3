# 1493: A death kept for later was kept too long: somebody stood there alive, or was struck down after coming back to life

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`pendingDeaths`, `MP_ActorDeath`, `noteCellDeaths`).
- **Background:** a page lets a body die only while the simulator's stream drives it (it is a "puppet"). A death told in between is kept until
  the body's next pose (OT3-1163). In the player's own cell a sweep once a second does the same; in the cells beside it only a pose did.
- **What, 1:** somebody a script sends into the cell beside you and kills there gets no further pose: the simulator's copy is taken away. On a
  friend's screen that person stood there alive, with their own AI, until the friend walked into that cell.
- **What, 2:** nothing dropped a kept death when a later record of the cell left it out. You walk past a cell with a dead guard and are gone
  before his first pose; he comes back to life; you return: his first pose struck him down on your screen alone. His living bars do not raise
  a recorded death, so he lay there until he struck at somebody or the cell was told again. Since OT3-2679 he does not even fall.
- **Who:** 1: a friend beside the player whose quest does it (finding 1492 sends that death). 2: anybody. **Severity:** medium.
- **How it was found:** by reading tonight's changes together, and a question from the author of 1492. Not seen in a run.
- **Fix:** a kept death knows its body, its time and its cell. With no pose for 3 s the body dies all the same, if it stands in a cell in sight
  that the simulator holds. A later record of the cell that leaves the death out drops it, as it already does for a body lying dead (OT3-839).
- **Proof:** the Lua runner's "finding 1493" checks (one fails for each half without the fix; four controls). Not seen in a browser.
- **Needs:** client Lua (engine rebake). **Ticket:** OT3-2719.
