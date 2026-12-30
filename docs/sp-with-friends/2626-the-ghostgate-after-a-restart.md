# 2626: the switches of a gate of the Ghostgate stop working, for everybody

- **Where:** `server/src/core/quests.ts` (what is saved of a script's values and told to the simulator), `server/src/core/content-table.ts`.
- **Seen:** not in a run; found by reading (OT3-3555).
- **What a player sees:** the switch of a gate does nothing. No sound, no gate, for nobody, and a restart does not help. The other gate may
  work. This is the road to Red Mountain by foot.
- **Who:** everybody, with the script classes on. **Severity:** high when it happens, and it happens seldom.
- **Root cause:** since [526](526-ghostgate-stays-down-for-friends-and-companions.md) the simulator runs these scripts, and the values of a running switch could be saved as if they
  were at rest. The details, and what can be done before the fix is in, stand on the ticket OT3-3555.
- **Fix (server):** what only the simulator's own scripts use is their running memory: a global that only world-class scripts use, and the own locals
  of a script that writes one. Neither is saved, told to a page or to another simulator, or taken from a page. The rule reads the table of script classes and has no
  names in it. In the three retail files it finds the two gates of the Ghostgate and nothing else. A count of deaths is left out of the rule, because a count is to last.
- **With the script classes off** nothing changes. There a page runs the switch.
- **A world or a character saved before the fix** heals by itself. Nobody has to edit the database.
- **To see it in the log:** `quest.world_run_global` with the name and the value.
- **Proof:** `server/test/ghostgateseed2626.test.ts`. Not run, not played. Scenario: s2410.
- **Needs:** a server build. No new tables, no engine bake.
