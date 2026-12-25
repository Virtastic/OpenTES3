# 2626: a gate of the Ghostgate is moving as the simulator restarts, or reads the cell's record again, and its switches are dead for everybody

- **Where:** `server/src/core/quests.ts` (what is saved of a script's global and told to the next simulator), `server/src/core/content-table.ts`.
- **Seen:** not in a run; found by reading (OT3-3555).
- **What a player sees:** the switch of a gate does nothing. No sound, no gate, for nobody, and another restart does not help. The other gate has a
  global of its own and may work. This is the road to Red Mountain by foot.
- **Who:** everybody, with the script classes on. **Severity:** high when it happens, and it happens seldom: see "When".
- **Live and Christmas:** live (8093645c) has the script classes off; there each page runs the switch for itself. The Christmas release (40fbfa0f6) has them on.
- **Root cause:** a press sets `GG_Gate1_State` (`GG_Gate2_State`) to 10 and the switch's own `state` to 10; 21 s later the script sets both to 0. A press
  counts only while the global is 0. Since [526](526-ghostgate-stays-down-for-friends-and-companions.md) the simulator runs these scripts. The server took what they remember of
  a run for something that lasts, saved it, and gave it back at the wrong moment. Two ways, one result: the global is 10, `state` is 0, and no script ever ends the run.
  - **The global came back after a restart.** It was saved and told to the next simulator. The switch's `state` was not there: 10 was filed under whoever had pressed.
  - **The switch's rest came back in the middle of a run, without any restart.** 20 and 0 have nobody behind them and are filed with the cell. So after one full run the
    cell's record says `state` 0. A living simulator that reads the record again writes that 0 into the running script.
- **When, by a restart:** the simulator ends less than about 18 s after a press. Or it ends at any later time, when whoever pressed was the last player in the world and left it
  before the 21 s were over: an empty world lets go of the cell and the run stands still until somebody comes (unless the simulator's own body stands near: it keeps the
  cells around itself). Going away or teleporting while others are online does no harm, because the simulator goes on at the place for longer than a run takes.
- **When, without a restart:** the record is read again in the first 18 s after a press, and that gate had made a full run in this world before. It is read again when a private fight begins
  or ends in the cell, when players come or go whose quests make the cell another one, and when the cell was let go of and is loaded again.
- **Fix, the global (server):** a global that only world-class scripts use, and at least one of them writes, is the running memory of a script on the simulator. It is
  not saved, not put on the record of whoever pressed, not told to a page or to another simulator, and not taken from a page. The rule reads the table of
  script classes and has no names in it. In the three retail files it finds these two globals and no other; no line of dialogue uses them. A count of deaths
  is left out of the rule, because a count is to last.
- **Fix, the switch (server):** the own locals of a script that writes such a global are its running memory too, every value of them, the 0 at rest as well. The simulator names the
  script with each local it reports, so the server knows them without a new table: it files none of them, sends none on, and takes out what the cell's record still holds of that object.
- **With the script classes off** nothing changes. There a page runs the switch.

## What becomes of it

| Question | Answer |
|---|---|
| A world that has the 10 saved already | heals at the first start with this fix: the saved global is left out when the simulator is told the globals, and an old `state` leaves the cell's record at the first press, within about a second. Nobody has to edit the database. The old global stays in it, unread. (Were the record read again within that one second, the gate would jam once more, until the next restart) |
| A character who has the 10 on their record | their page is not told it. It would do nothing there with the classes on: no page runs the script |
| The gate itself when the simulator ends while it is up | for the new simulator it is down, as in the game's files: a gate's place is not saved ([817](817-shishi-slab-shut-for-the-next-party.md)), so gate, switch and global all start at rest |
| The screens of those who stood there | nobody tells them, so the gate may stay up on their screens, and they can walk through. The next press puts it right: the simulator raises its own and brings it down, and says so. A companion is stopped until then |
| It ends in the last three seconds, while the gate comes down | as at any other moment of the run: all starts at rest. The gate stands at its start place and the switch works at once. Until now `state` 20 was saved with the cell, and the new simulator played the run to its end. A 20 saved by an older build still does that, once |
| The line between simulator and server drops for a moment, and the simulator lives | it keeps its own number and finishes the run |
| More than one simulator (off everywhere today) | each runs the switches of the cells it holds and has its own number. Until now the others were told it ([616](616-script-variable-stays-on-one-peer.md)) and could keep the 10 of one that had died |
| Going back to a build from before this fix | what was saved before the fix is still there and counts again for that build. Nothing new has been added since |

- **Only the first half of the fix** (the global): a gate that died without a restart is well again after the next one.
- **To see it in the log:** `quest.world_run_global` with the name and the value, 10 at a press and 0 when the gate is at rest.
- **Until this is in:** a restart does not help. With the server stopped, take the two names out of `quest.campaignGlobals` in the one row of `world_global` in `world.db`.
- **Proof:** `server/test/ghostgateseed2626.test.ts`: the rule, the retail count (skipped without the files), a press and a new simulator, a world and a
  character saved before the fix, a record read again in the middle of a run, two simulators. Not run, not played. Scenario: s2410, for the restart.
- **Not built:** a watchman who sets the global to 0 when it has stood at 10 for 30 s. The rule has no names in it, and 30 s is the measure of these two gates only: another
  script of this kind may run for minutes, and would be cut off.
- **Needs:** a server build. No new tables, no engine bake.
