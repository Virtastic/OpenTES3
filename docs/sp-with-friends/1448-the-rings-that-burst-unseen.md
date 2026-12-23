# 1448: with script classes on, somebody vanished without the burst

- **Where:** `server/tools/script-class-overrides.json` (the table built into the peer image).
- **What the player notices:** in Bloodmoon the raven of the Glenmoril witches, Hroldar the Strange and Ulfgar's ghost vanish in a burst of
  magic, and so does the wolf ritual. With script classes on they are simply gone, without light or sound. **With script classes off (live today) it works.**
- **Who:** everybody on those quests, once script classes are on. **Severity:** low, looks only.
- **Root cause:** the page's script lays a ring on the spot; the ring's own script explodes a spell, hides and deletes itself. The scanner classed the
  ring's script "world": it ran on the simulator, which has no screen, and an explosion from a thing is told to nobody.
- **Fix (OT3-2689):** the four ring scripts run on every engine, as with script classes off.
- **Proof:** `ritualrings1448.test.ts`: the class, and on the retail files that these four are all the things that explode a spell by themselves (the
  fifth, a trap, runs on the page already). The missing burst itself was read in the code, not seen.
- **Needs:** a rebuild of the peer image (its tables).
