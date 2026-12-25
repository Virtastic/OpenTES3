# 2626: the simulator restarts while a gate of the Ghostgate is up, and its switches are dead for everybody

- **Where:** `server/src/core/quests.ts` (what is saved of a script's global and told to the next simulator), `server/src/core/content-table.ts`.
- **Seen:** not in a run; found by reading (OT3-3555).
- **What a player sees:** the switch of a gate does nothing. No sound, no gate, for nobody, and another restart does not help. The other gate has a
  global of its own and may work. This is the road to Red Mountain by foot.
- **Who:** everybody, with the script classes on. **Severity:** high when it happens, and it happens seldom: see "When".
- **Live and Christmas:** live (8093645c) has the script classes off; there each page runs the switch for itself. The Christmas release (40fbfa0f6) has them on.
- **Root cause:** a press sets `GG_Gate1_State` (`GG_Gate2_State`) to 10 and the switch's own `state` to 10; 21 s later the script sets both to 0. A press
  counts only while the global is 0. Since [526](526-ghostgate-stays-down-for-friends-and-companions.md) the simulator runs these scripts. The server took their global for one that lasts: it
  saved each value and told it to the next simulator. The switch's `state` did not come back with it (it was filed under whoever had pressed), so
  the new simulator had a gate that was "moving", and no script that would ever end it.
- **When:** the simulator ends less than about 18 s after a press. Or it ends at any later time, when whoever pressed was the last player in the world and left it
  before the 21 s were over: an empty world is unloaded, and the run stands still until somebody comes. Going away or teleporting while others are
  online does no harm: the simulator goes on at the place for two minutes.
- **Fix (server):** a global that only world-class scripts use, and at least one of them writes, is the running memory of a script on the simulator. It is
  not saved, not put on the record of whoever pressed, not told to a page or to another simulator, and not taken from a page. The rule reads the table of
  script classes and has no names in it. In the three retail files it finds these two globals and no other; no line of dialogue uses them. A count of deaths
  is left out of the rule, because a count is to last. With the script classes off nothing changes.

## What becomes of it

| Question | Answer |
|---|---|
| A world that has the 10 saved already | heals at the first start with this fix: the saved value is left out when the simulator is told the globals. Nobody has to edit the database. The old number stays in it, unread |
| A character who has the 10 on their record | their page is not told it. It would do nothing there with the classes on: no page runs the script |
| The gate itself when the simulator ends while it is up | for the new simulator it is down, as in the game's files: a gate's place is not saved ([817](817-shishi-slab-shut-for-the-next-party.md)), so gate, switch and global all start at rest |
| The screens of those who stood there | nobody tells them, so the gate may stay up on their screens, and they can walk through. The next press puts it right: the simulator raises its own and brings it down, and says so. A companion is stopped until then |
| It ends in the last three seconds, while the gate comes down | the switch's `state` 20 is saved with the cell; the new simulator plays the run to its end by itself. As before |
| The line between simulator and server drops for a moment, and the simulator lives | it keeps its own number and finishes the run |
| More than one simulator (off everywhere today) | each runs the switches of the cells it holds and has its own number. Until now the others were told it ([616](616-script-variable-stays-on-one-peer.md)) and could keep the 10 of one that had died |
| Going back to a build from before this fix | what was saved before the fix is still there and counts again for that build. Nothing new has been added since |

- **To see it in the log:** `quest.world_run_global` with the name and the value, 10 at a press and 0 when the gate is at rest.
- **Until this is in:** with the server stopped, take the two names out of `quest.campaignGlobals` in the one row of `world_global` in `world.db`.
- **Proof:** `server/test/ghostgateseed2626.test.ts`: the rule, the retail count (skipped without the files), a press and a new simulator, a world and a
  character saved before the fix, two simulators. Not run, not played. Scenario: s2410.
- **Needs:** a server build. No new tables, no engine bake.
