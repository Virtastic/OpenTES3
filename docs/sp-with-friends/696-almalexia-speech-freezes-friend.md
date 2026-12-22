# 696: at Almalexia, one of two friends was left frozen when the fight began

**Where:** Tribunal's script `Sotha_Alma`; fix in `openmw/files/data/scripts/mp/controlhold.lua` (new), asked from
`player.lua` `onQuestUpdate`. Plane OT3-2031.

**What a player sees.** Two friends walk up to Almalexia in the Dome of Sotha Sil. She talks for about a minute and a
half and nobody can move, as in the original. Then she attacks. One friend can fight. The other still cannot move, and
dying does not help (finding 695): only a page reload does.

**Who is affected:** every party that reaches her together. High.

**Cause.** The script takes the controls when a player comes within 240 units and gives them back after the speech,
where it also writes TR_SothaSil 70. Near its top it says `if ( GetJournalIndex TR_SothaSil >= 70 ) return`. Alone, only
the script itself passes 70. With two players each engine runs its own copy, a few seconds apart. The first to finish
writes 70, party credit hands 70 to the friend, and the friend's copy returns before it gives the controls back. The
same if she falls during a late arrival's speech (her death writes 100).

**Fix.** When a player's journal passes that stage, by their own script or a friend's, their controls come back. The
friend's copy of the speech ends there, and both fight.

**Other scripts.** All scripts in the three masters that take the controls were read by
`server/test/controlhold696.test.ts`. This is the only one a friend's stage can cut short.

**Proof.** The "finding 696" checks in `wasm-build/lua-tests/run.lua` failed before and pass after (whole run: 4752
passed); the retail test passes 2 of 2. That the friend freezes was read from the script and the credit rule, not seen
in a game. Scenario s1941 plays it, not run yet. Needs an engine rebake.

**Still open.** A friend who comes back into the room after the others have started the fight, still at stage 50, gets
the whole speech with their controls off while she fights beside them.
