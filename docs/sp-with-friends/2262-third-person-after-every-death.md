# 2262: after a death everybody stood in third person

- **Where:** `openmw/files/data/scripts/mp/player.lua` (`downedTick`, `downedCamera`). Page Lua: engine bake. **Ticket:** OT3-3322.
- **Original:** the game ends in third person and the loaded save begins in the view it was left in (OpenMW: first person).
- **What the player saw:** first person, a death, the minute's wait, and up again in third person, at every death. The view key brought first person back.
- **Who:** everybody who plays in first person, however they died (by falling, in water, as a werewolf: one path). Who plays in third person kept it. **Severity:** medium: nothing is lost.
- **Cause 1:** the view somebody had while alive is noted by `downedCamera`, in every frame. `downedTick` came that far only with `[rules] downed` on; the game runs with it off (OT3-406). So nothing was ever noted, and what is given back then is third person.
- **Cause 2 (behind it, and with `downed` on too):** first person waits until the body is up, and any other mode set meanwhile ends that wait. Whoever touched nothing for 30 s of the minute had the slow turn of `Camera.lua` (vanity) set in the very
  frame its mode control came back, and at the first key it went on from the death camera's third person.
- **Fix:** the view is noted with `downed` off too; the mode control stays off until that view is back (10 s at most, then as it is). The view key between the death and the stand-up counts: that is the view they get. Who came back to the game lying
  dead stands up in first person, as after any login. A scene that takes the view meanwhile keeps it, and the slow turn around somebody living is not touched.
- **Proof:** Lua runner, eleven lines under "finding 2262": the two functions out of `player.lua`, run through whole deaths against a stand-in for `camera.cpp`'s `setMode` and `Camera.lua`'s idle turn (a minute without a key, with the mouse, the view
  key, dead again before the view was back, the Escape menu, a talk, `downed` on). Seven of the first ten are red on the old file; the other three hold there too. The eleventh (a tap of the view key while the body is still rising, found by the reader) is red on the first version of this mend. Seen: two clients of s2005 on 23 December (respawns from 16:37 on), third person ever
  after. The mend has not been run in a browser. By reading: falling, water, werewolf.
- **Not mended:** dying in the middle of one's own swing, or while flinching, can leave the first-person view for the wait (the engine's own switch waits for the arms as well). The view after it is right.
- **Live build 8093645c:** has the fault.
