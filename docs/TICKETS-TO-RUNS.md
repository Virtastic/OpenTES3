# The waiting tickets and the runs that could close them (2026-12-23)

Point A of the goal wants no urgent or high defect open under OT3-1063. On 2026-12-23 at 06:36 UTC 358 of them (18 urgent) stood in
"Awaiting Bake/Sweep": written, committed, not proven. This page says which run could close which. The form for the results is the first section of
[GATE-EVIDENCE-V2.md](GATE-EVIDENCE-V2.md).

**The rule (the coordinator, 12-23).** A unit test alone does not close what a player can see: that stays "unproven" until a run on the release head shows it.
One class is different, **"proven on the server"**: a fault that only a forged or an untimely message can cause. A test that sends that very message to the real
server, run on the release commit, proves it. Section 7 names those tickets; nobody adds one there without asking.

**How the list was made, and how far to trust it.** By a script, nobody read the 358 tickets one by one. A ticket belongs to a scenario when the scenario
names the ticket or its finding, or when the ticket's own commit brought or changed that scenario. **A PASS closes a ticket only if the scenario judges that very
fault: look before closing.** The lists of runs are those of 12-23 about 07:00; they still change. Corrected at 07:20: the first version did not see the findings a
scenario names only in its verdict lines (s2033 to s2037, s2146, s2147 and others), so it counted 139 tickets without a scenario, 19 too many.

| Group | Tickets | Urgent | What closes them |
|---|---|---|---|
| 1. A scenario on a list for the release head | 28 | 1 | its PASS there |
| 2. A scenario on the night list of 12-23 only (noon build) | 96 | 9 | a PASS shows the fix works on that build; for the release head the sweep from 12-26 |
| 3. A scenario is written, on neither list | 70 | 1 | the sweep from 12-26 |
| 4. No scenario; a quest of the matrix is named | 35 | 2 | the row of that quest, if the fault would stop it there |
| 5. No scenario of its own; one is mentioned in passing | 10 | 0 | somebody has to say whether that one judges it |
| 6. No scenario at all | 113 | 0 | nothing yet: a line in an existing scenario, the first twenty are asked for |
| 7. Proven on the server | 6 | 5 | the named test, green in the suite on the release commit |

OT3-2756 has no commit on the branch at all.

Tickets that came after 06:36 are not here. For the faults mended on 12-23 that a player can notice see [FIXES-TO-RUNS.md](FIXES-TO-RUNS.md).

## The urgent ones without a run on the release head

| Ticket | The run asked for |
|---|---|
| OT3-1842, the first visit froze | s1719, 1.5 min; on the release list |
| OT3-1908, a second computer | s2033 judges finding 550: PASS on 65b8c54f, 12-24 11:42 UTC (`n0pet-on.out` 86); again on the final build, 12-25: `____` |
| OT3-2776, quest actors nobody hides with classes on | s723, tonight and in the class proof of 12-25 |
| OT3-2872, kills counted for two friends | party rows eb_pest, co_10, tr_shrinedead of the matrix; today such a row can pass with the fault in it; a line `KILLS <plan> <record> A <a> B <b> of <n>` is being written (`_qmcrew.mjs`), and without it a green row proves nothing here |
| OT3-2244, journals read at every NPC frame | `server/bots/swarm.ts` with 100 bots on the release commit, about 5 min; the crowd steps begin with new characters and hardly show it. Red: main thread above 110 % of a core with the fixed probe at most 2,000 us, or `onRivalBusiness` at 5 % or more. With the fix 64 to 80 %, with the fault 178 to 194 % |

## The first twenty, by what a player would lose

Tickets of groups 4 to 6 that cost a player progress, goods, a quest or their privacy. Each needs one beat in an existing scenario. The place is a proposal; the
one who writes it may choose a closer one.

| Ticket | Proposed place | Asked |
|---|---|---|
| OT3-2816 1720: four minutes after the kill a quest's enemy stood up for the others and what was left on his body was lost ... | s1934: written, 653de440a, unrun | ab68586fe524b168b |
| OT3-2482 735: a quest item from a killed NPC's body (and a helper's gold, a plugin's reward, a staff gift) was lost for ... | s2022: written, unrun (a staff gift; the quest item off a body goes through the same function) | ad0558f420e3eebcf |
| OT3-2111 900: goods stored on a bought pack animal are thrown away after two in-game days, and what was taken out of its ... | none, stays unproven: it takes two days of the world clock, 96 min of play, and no hook moves that clock | ad0558f420e3eebcf |
| OT3-2864 1534: a fine paid after more than two minutes in the arrest window was refused: gold and stolen goods gone, still ... | s1811: written, 67bffb791, unrun | a1d0646c2371c4d4e |
| OT3-2649 1440: a fine paid on a line that died: gold and stolen goods gone, and still wanted | s1811: written, 67bffb791, unrun | a1d0646c2371c4d4e |
| OT3-2882 1536: a thief arrested with more than 64 different stolen things found 64 of them in the evidence chest, the ... | s654: written, b9ad44e96, unrun | a1d0646c2371c4d4e |
| OT3-2825 1505: a quest stage written after the line had dropped was forgotten while the page redialled, and the engine ... | s2175: 1505 passed on 65b8c54f, 12-24 10:44 UTC (`gap2175-on.out` 108) | a547c3fed60da5031 |
| OT3-2818 1691: the second player to make the same spell under the same name lost it at the next login | s1335: written, 3b93f4ea5, unrun; needs a test engine with that commit | ae660afb79c994de7 |
| OT3-2817 1690: a made Light or Night Eye spell with a range was refused and lost, its gold paid | s1335: written, 3b93f4ea5, unrun; needs a test engine with that commit | ae660afb79c994de7 |
| OT3-2158 1120: a strong brewed potion (Night Eye, Light or Fortify Fatigue from Alchemy 21 up, any potion of an alchemy ... | s2022: written, unrun | ad0558f420e3eebcf |
| OT3-2533 771: whoever you had killed stood there again when you left, or the server restarted, before the other opponent of ... | s1604: written, af097ff0f, unrun (look for VERDICT 771: the scenario can pass without it) | a547c3fed60da5031 |
| OT3-2720 1453: after one player's failed fight, Almalexia of the Clockwork City struck the next one during her speech; the ... | none, unproven: s718 and s1941 play the fight, not the next player after one who gave up; asked of the walk to the end of Tribunal, else the sweep | ad0558f420e3eebcf |
| OT3-2771 1468: a quest target killed away from its home cell stands at home again for its killer | s2177: written, 966f40e05, unrun | adf0a3cd3eb5412a3 |
| OT3-2541 1187: the leader logs out and their world stays on the friend's screen (people missing, doors locked) | s437: written, unrun | ad0558f420e3eebcf |
| OT3-2540 1186: who leaves the party in the middle of an escort loses the quest NPC to the others | s1630: written, unrun | ad0558f420e3eebcf |
| OT3-2962 1832: "Back to sign-in" did not sign out: the next person got the last one's characters, and after their own ... | s448 VERDICT 1832, night of 12-23 | written |
| OT3-2950 1831: after Exit the next character, or the next account in the same tab, found the last one's chat, whispers included | s448 | a3ea0b511ba90ca35 |
| OT3-2901 1717: a server that did not answer in time sent an invited player to the ownership check, and a new one past the ... | s2147: VERDICT 1717 PASS on 65b8c54f (`rc-65b8c54f/n0film-on.out` line 107), against a stand-in server | a3ea0b511ba90ca35 |
| OT3-2550 1393: a start that stands still at "100%" for ever because one engine worker never started | s2147: VERDICT 1393 PASS on 65b8c54f (`rc-65b8c54f/n0film-on.out` line 106), in after 30.2 s with one worker dead | a547c3fed60da5031 |
| OT3-1772 361: a level-up after a refused quick one (level_rate) read as level_jump and quarantined an honest player | none needed: proven on the server, section 7 | ad0558f420e3eebcf |

## 1. On a list for the release head

The goal list is cut from its end, and `b3quests` (s1708 s1748 s1761 s1762 s1764 s1942 s1989) comes last of all on 12-25, so these seven may stay unrun.

| Scenario | Seen before | Runs | Tickets |
|---|---|---|---|
| s131 s2188 | PASS `1152f3dc`; PASS on 65b8c54f, 12-24 11:27 UTC (`n0nan.out` 75) | gate; final build: ____ | OT3-2601 SP-with-friends 1398: a view that is not a number freezes the page for good (the whole island is built in one ... |
| none (s207 and s208 accept "dead or gone", so their PASS says nothing about it) | `grouploot1140.test.ts` and the Lua runner only | none | OT3-2276 1140: the body of a private fight, with its loot, was gone as soon as you left the room or reloaded |
| s723 | FAIL `1152f3dc`, PASS `1152f3dc` | on a list for the release head | **OT3-2776** (urgent) 1570: with script classes on nobody hides the quest actors a fresh journal hides (Skaal werewolves, assassins, ... |
| s1461 s1465 s1481 | never run; never run; PASS `1152f3dc` | on a list for the release head | OT3-1667 184: with [sharing] scriptClasses off (live), client-script orders to peer NPCs are dropped (212 retail scripts, ... |
| s1465 | never run | on a list for the release head | OT3-1964 630: an actor its own script resurrects never rises again (Raven Rock's and the seed grove's spriggans, the Rite's ... |
| s1708 | never run | on a list for the release head | OT3-1816 414: an escort left behind (long Recall trip, logout, restart) never followed again; quests that order the follow ... |
| s1708 s1713 | never run; PASS `2e333f58` | on a list for the release head, goal list | OT3-1791 400: a burst of combat noise (yelling, hits) behind the loading screen on every join |
| s1713 | PASS `2e333f58` | goal list | OT3-2220 924: a returning player's first start on a device loads 98 MB round a place nobody sees, and their own place after ...<br>OT3-1797 SP-with-friends 402: a returning character announced the default start (cell 0,0) to the server before the restore ... |
| s1748 | never run | on a list for the release head | OT3-1879 469: a relog restarts a quest's global script without the NPC it was started on (Karrod's duel never starts, ... |
| s1761 | never run | on a list for the release head | OT3-2074 505: a party friend was credited the writer's failure (an escort or patient who died in the writer's world only): ...<br>OT3-2015 504: party credit moved a friend past a line whose reward differs by answer or by character (IC29_Crusher 50, ... |
| s1761 s1762 s1764 | never run; never run; never run | on a list for the release head | OT3-1905 Quest audit as data: every plan checked for what a stranger, a friend or the sim peer can take from it (Legion, ... |
| s1762 | never run | on a list for the release head | OT3-1852 480: Cure Blight / Cure Common Disease cast at an NPC or creature cures only the peer's copy, so the kwama queen ... |
| s1831 | PASS `0bc4bf81` | goal list | OT3-1917 580: game sounds are heard behind the loading screen (join, reconnect, a single-player start past the menu) |
| s1942 | never run | on a list for the release head | OT3-2050 697: a lost Arena duel cannot be fought again (Bolvyn Venim, Varus Vatinius, Trebonius, Garding stand in the pit ... |
| s1989 | never run | on a list for the release head | OT3-2085 780: the body of a quest-enabled actor cannot be looted by its killers (Almalexia's Mazed Band, the way out of ... |
| s2060 | FAIL on 65b8c54f, 12-24 11:54 UTC: 2119 and 1001 pass, two beats red: step 15 by 2464 and by the scenario, step 2 by the scenario (`n0rest-on.out` 68, 124) | final build: ____ | OT3-2294 1001: Almalexia stays hidden for good from the friend credited with the Mazed Band: no Show of Power, Blade or ...<br>OT3-2178 Scenario s2060: Tribunal by two friends (first assassin to Almalexia) |
| s2062 s2063 | s2062 FAIL on e3469d9bd, 12-24 14:22 UTC: 28 of 40 beats, eleven red by the scenario, one not named (`z0bm1-on.out` 134 to 252); s2063 FAIL on e3469d9bd, 14:41 UTC: 18 of 19 beats, one red by the game (2468) | s2062 again on 36aaf16f6, 12-24 22:20 UTC: FAIL, 41 of 43 steps, the two by the scenario as far as can be read (`rc-36aaf16f/z0bm1b-on.out` 130, 193); mended in 71d176673, once more: ____; **s2063 PASS on cafd3f71b**, 12-24 15:33 UTC, 19 of 19 (`rc-cafd3f71/z0bm2b-on.out` 144) | OT3-2179 Scenario s2061: Bloodmoon by two friends (Fort Frostmoth to Hircine) |
| s2097 | never run | on a list for the release head | OT3-2458 1321: one mesh or texture streamed in or out has WebGPU build the whole frame from nothing<br>OT3-2413 1320: the state above the whole scene is another object every other frame, so the cull rebuilds and frees its ... |
| s2115 | never run | on a list for the release head | OT3-2386 528: a player who walked at an NPC on a bridge, pier or ledge walked them over the edge |
| s2118 | never run | on a list for the release head | OT3-2497 1232: one player standing in a doorway keeps every NPC in or out |
| s2120 | never run | on a list for the release head | OT3-2407 1258: a full world throws the waiting player out after 45 seconds, gives the next place to whoever dials next, and ...<br>OT3-2406 1257: in a full world a player whose connection dropped stands behind every newcomer, and their own dead ... |
| s2135 | never run | on a list for the release head | OT3-2439 WebGPU: the tab's WebGL2 mark lived as long as the tab, days with a restored session, so the next visit had no ...<br>OT3-2438 WebGPU: one pipeline that could not be built, or one burst of refused frames, was WebGL2 at once, the first for 14 ... |

## 2. Night list of 12-23 only

| Scenario | Seen before | Runs | Tickets |
|---|---|---|---|
| s184 s2156 | s184 PASS, s2156 FAIL and, with the second mend of 1361 laid over the build, PASS on `65b8c54f`, and s2156 PASS on the release head 36aaf16f6 (12-24, classes on; the table in [GATE-EVIDENCE-V2.md](GATE-EVIDENCE-V2.md), point A) | night of 12-23 | OT3-2597 1400: the ninth watcher and everybody after pulled the one shared Fargoth about again (finding 1360 keeps eight ... |
| s630 | PASS `bada13b8` | night of 12-23 | OT3-2759 1585: when many leave the census office in one minute, some are put inside the office or over the courtyard wall |
| s875 | PASS `bada13b8` | night of 12-23 | OT3-2971 1783: a Cure Common Disease did not end a vampire's or a werewolf's blood disease in its first three days |
| s1420 | never run | night of 12-23 | OT3-2335 886: the Puzzle Canal closed again at the next login with script classes on (force field back, finished script ... |
| s1886 | PASS on `65b8c54f` (12-24, classes on; the table in [GATE-EVIDENCE-V2.md](GATE-EVIDENCE-V2.md), point A) | night of 12-23 | OT3-2447 1184: a friend whose quest had not come to the walk yet lost the NPC the leader led away<br>OT3-2240 1180: a friend who only stood by lost the quest giver my quest had me kill (Fighters Guild against Thieves Guild, ... |
| s1933 | never run | night of 12-23 | OT3-2426 1144: in a corridor an enemy kept after the most hated player it could not get at, and never struck the friend in ... |
| s1934 s2031 | never run; 693 PASS in s2031 on 65b8c54f (12-24) | night of 12-23 | OT3-2005 693: a friend who fell in a private boss fight and respawned elsewhere lost the boss for good when the others ... |
| s1941 | PASS `e737b718`; PASS on 65b8c54f (12-23 20:56 UTC, 278.2 s, WebGPU, classes on, `rc-65b8c54f/n0trib-on.out` line 69) | night of 12-23 | OT3-2322 885: a friend loses the credit of Sotha Sil's body when the finder reads its message box for more than 5 seconds ...<br>OT3-2031 696: at Almalexia, the friend whose copy of her speech ends second is left without controls in the fight (stage ... |
| s1941 s2061 | PASS `e737b718`; s2061 on e3469d9bd, 12-24 14:05 UTC: FAIL, but Almalexia comes and dies for both (no finding in those beats) | s2061 PASS on 36aaf16f6, 12-24 22:12 UTC, 30 of 30 steps, first try (`rc-36aaf16f/z0trib2b-on.out` 217, 221) | OT3-2307 1002: the friend never gets Almalexia at the end of Tribunal: a credited script local names its object by the ... |
| s2022 | never run | night of 12-23 | OT3-2449 915: an item picked up just before a reload or a dropped connection was gone for good: not in the world, not in ...<br>OT3-2415 913: a reload just after brewing or enchanting lost the product and kept its cost, or gave back the cost and kept ... |
| s2031 s2032 s2033 s2036 s2037 s2146 s2147 s2148 s2149 s2150 | s2031 on 65b8c54f: 692 693 694 PASS, 690 red as expected, 887 not judged (12-24); **on e3469d9bd: 690 692 693 694 PASS**, 887 right after a relog and red on the visit itself, January (12-24 15:18, `rc-e3469d9b/z0ends-on.out` 134 to 138); s2032 FAIL 65b8c54f (7 of 8); s2033 PASS 65b8c54f (12-24 11:42, 6 of 6); s2036 FAIL 65b8c54f (12-24 11:11: 5 of 6, 1159 red); s2037 never run; s2146 never run; s2147 PASS 65b8c54f (10 of 10); s2148 never run; s2149 never run; s2150 never run | night of 12-23 | OT3-2375 Six two-player journeys (s2031 to s2036) through the high findings that only host tests cover, one verdict line ... |
| s2031 | FAIL 65b8c54f (12-24 09:36, `rc-65b8c54f/n6maze-on.out` lines 109 to 113): 692 693 694 PASS, 690 red, its mend that takes effect (9767b429d) is newer | the release head ____ | **OT3-1972** (urgent) 690: after a relog the doors Dagoth Ur's first form opens are shut again, with him dead: no way on to Akulakhan's ...<br>**OT3-1961** (urgent) 692: dying in Sotha Sil's Clockwork City or in Hircine's maze put the character outside with no way back: the main ...<br>OT3-2017 694: a stranger's kill of the Imperfect left the next player at a door that "does not budge while the Imperfect ... |
| s2032 | FAIL on 65b8c54f, 7 of 8 (12-23 21:21 UTC, WebGPU, classes on, `rc-65b8c54f/n2journey-on.out` lines 109 to 117). PASS: 631, 632, 636, 637, 704, 705, 890. **889 FAIL:** after the crash four hunters stood there and the count said 3. With classes off 2 of 8 (`n2journey-classoff.out`) | night of 12-23 | OT3-2418 890: a hunter a friend killed while its owner was logged out or out of the party stays on the owner's huntercount, ...<br>OT3-2391 889: an actor a quest script places while the sim peer is down is never placed (BM_Ceremony2, BM_BearHunt2 cannot ...<br>OT3-2154 705: a crash of the sim peer, or any restart of the server, takes the living hunters a quest counts and bought ...<br>OT3-2007 632: a stranger's kill of a creature a quest counts by a global (Aesliip's frost atronachs, Karstaag's ice trolls) ...<br>OT3-1965 631: a party friend gets no death and no OnDeath for a quest-enabled actor killed together when the leader joined ... |
| s2033 | FAIL `60271e3a` (5 of 6); PASS on 65b8c54f, 12-24 11:42 UTC, 6 of 6 (`n0pet-on.out` 95) | final build, 12-25: `____` | **OT3-1908** (urgent) 550: a character opened on a second computer while the first was still open came in with an empty journal, no ...<br>OT3-2951 A bought pack rat stops following its buyer 1.2 s after the purchase (finding 271, second half)<br>OT3-2280 746: a pack rat told "Stay", or killed, is deleted with everything stored on it<br>OT3-2165 903: every sim peer restart and every deploy deleted a bought pack animal with everything stored on it (and the ...<br>OT3-2125 743: the body of a companion or an escorted NPC who dies refuses everybody: what it was given is lost, and so is ...<br>OT3-1953 552: a page reloaded in character creation could leave the character stuck for good: the courtyard barrel was ... |
| s2036 | FAIL on `65b8c54f` (12-24, classes on; the table in [GATE-EVIDENCE-V2.md](GATE-EVIDENCE-V2.md), point A): 695 801 808 986 passed, and 767 in the second run (11:11 UTC); 1159 red twice, January | night of 12-23 | OT3-2328 767: after a quick reconnect a character stood in everybody's world: "nothing of their own" was remembered while ...<br>OT3-2292 1159: a page closed or reloaded on a dead connection kept the quest stage and lost the reward the line had just given<br>OT3-2265 986: a connection lost on the night of a werewolf's dream ended Bloodmoon's werewolf quests (a running script's ...<br>OT3-2173 808: Recall and the Interventions worked in Hircine's maze, and nothing leads back in: one Recall ended ...<br>OT3-2072 801: the town a dead player comes back to can be recorded at a place far from that town (Recall, an invite or a ...<br>OT3-2030 695: a player who dies while a quest script holds their controls (Ring of Hircine, a werewolf's change, ... |
| s2037 | never run | night of 12-23 | OT3-2392 1261: a page, server or sim peer that stops in the middle of becoming a vampire, a cure or Corprus left the record ...<br>OT3-2355 1260: characters the live build left half a vampire, or with Corprus after the cure, are repaired at login |
| s2045 s2046 | never run; never run | night of 12-23 | OT3-2164 963: a stranger could kill your hireling or commanded creature, and a friend's stray swing hurt it<br>OT3-2156 962: the blast of a friend's enchanted weapon or of a summon's spell burns friends and strangers, and kills their ...<br>OT3-2144 961: a friend or a stranger standing by the enemy takes your swing or arrow, and the enemy is not hit<br>OT3-2131 960: a friend's heal or buff lasts one frame (the peer takes it off as if it were an enemy's) |
| s2061 | FAIL on e3469d9bd, 12-24 14:05 UTC: 24 of 29 beats, five red by the new world's calendar (`z0trib2-on.out` 94 to 133); the credit across stages (471) has no finding | PASS on 36aaf16f6, 12-24 22:12 UTC, 30 of 30 steps, first try (`rc-36aaf16f/z0trib2b-on.out` 217, 221) | OT3-1960 Party credit refuses a friend who stood at the writer's own stage when the quest lists an optional, other-branch ... |
| s2064 | never run | night of 12-23 | OT3-2180 Scenario or server tests for findings 471, 472, 473 (credit across a passed-by stage, Ignatius's robots, the ... |
| s2065 s2066 s2067 | s2065 PASS 65b8c54f with 1475 (12-24 09:41, `rc-65b8c54f/n6uryn-on.out` line 103), not judged before; s2066 PASS on it with the mend of 2461 laid over it (12-24 05:33 UTC, `n4walks6-on.out` line 190), FAIL before; on 36aaf16f6 FAIL by the scenario (12-24 16:01, `z0ristaag-on.out`): stages 15 to 60, 75 and 100 by play, 70 and 80 not shown; PASS on 36aaf16f6 (12-24 22:01 UTC, first try, 329.6 s, WebGPU, classes on, `rc-36aaf16f/z0rist2-on.out` 138, 142), all stages from 15 to 100; FAIL on 58edf8bd4 by the game (12-25 03:13 UTC, `rc-58edf8bd/k2066-on.out` 139 to 143): the second walk was called over at once, the quest reached 100; PASS on c67dfdd5e, six of six rounds, two whole (12-25 04:03 to 04:29 UTC); s2067 never run | night of 12-23 | OT3-2531 PLAYTEST-OPS: which quests cannot be finished with [sharing] scriptClasses off |
| s2082 | PASS on 65b8c54f, 12-24 10:51 UTC (`gap2082-on.out` 63) | final build: ____ | OT3-2543 393: never took effect in the engine: a trade can still take the worn copy instead of the spare (MP_TradeApply ...<br>OT3-2202 1106: what you are typing in the trade window is wiped when the other side sets their offer or a friend walks into ...<br>OT3-2201 1102: with two stacks of one item, Lock offers the sum of both rows; trade and letter lists stop at the 60th stack |
| s2085 | never run | night of 12-23 | OT3-2394 Scenario s2085: Berserk and Adrenaline Rush side by side, one verdict line for each of findings 1121 to 1129<br>OT3-2285 1126: a login under a Fortify or Drain of Health, Magicka or Fatigue counts its points a second time: a free heal ...<br>OT3-2252 1125: a Fortify or Drain of Health, Magicka or Fatigue was counted twice while it ran: the code asks the bar's ...<br>OT3-2200 1122: magicka refilled itself whenever a ring, a potion or a drain changed Intelligence, and at a login: the sim ... |
| s2106 s2107 | never run; never run | night of 12-23 | OT3-2468 817: with script classes on, the slab over Shishi's trapdoor is shut again for the next party, and the skull that ... |
| s2127 | never run | night of 12-23 | OT3-2262 812: beside a leader whose story is elsewhere, a friend's own scripts and the server switch the same objects on ... |
| s2134 | PASS on 65b8c54f (12-23 20:26 UTC, 129.5 s, WebGPU, classes on, `rc-65b8c54f/n0movie-on.out` line 84; VERDICT 1306 line 71): during the movie B went from 152 to 143, A stayed at 155. The movie was the game's intro in place of the story's | night of 12-23 | OT3-2560 1306: an NPC could beat a player's character to death while the story movie they were watching played |
| s2137 | never run | night of 12-23 | OT3-2557 1319: a graphics card that hangs without reporting a loss leaves a frozen picture for ever |
| s2146 | never run | night of 12-23 | OT3-2330 A save written over an older one is cut short when the browser refuses memory half way: the good save is gone too ...<br>OT3-2316 Nothing says whether a tab was killed or closed: the page reports at its next start how its last run ended ...<br>OT3-2310 The game files kept for the next visit filled the browser's storage to the last byte, and no save or setting could ...<br>OT3-2309 Single player with the browser's storage full: deleting old saves in the game made no room, and every save of the ...<br>OT3-2160 A save store the browser could not open at the start lost every single-player save, and one save it could not read ... |
| s2147 | 65b8c54f, 12-23, WebGPU, classes on: **PASS, 10 of 10**, the second time (22:19 UTC, `rc-65b8c54f/n0film2-on.out` lines 103 to 113): 407, 582, 584, 883, 1084, 1210, 1393, 1717, 1831, 1832. The first time (20:31 UTC, `rc-65b8c54f/n0film-on.out`) 8 of 10: the scenario clicked below Exit, so 1210 and 1831 were not tested; Exit itself works. The same build, other clicks in the scenario | night of 12-23 | OT3-2304 Exit keeps the whole left game in the browser's memory beside the next one (finding 1210)<br>OT3-2233 The front page left a visitor without a word: "Morrowind Online" during a server restart led to a bare 502 page, ...<br>OT3-1962 584: after an update, everyone who was playing gets an error box about their "game build" instead of coming back in<br>OT3-1919 582: a new player who skips the opening movie gets a loading screen over the first words of the game<br>OT3-1805 407: a tab superseded on a dead link redialled, fetched a fresh ticket and kicked the newer tab (two tabs kicking ... |
| s2148 | never run | night of 12-23 | OT3-2258 Single player with your own Data Files: a folder one step off was "not found there", and nothing said that Windows ... |
| s2149 | never run | night of 12-23 | OT3-2134 881: one player's Command Creature or Frenzy Creature takes Creeper, the mudcrab merchant, Yagrum Bagarn or Vivec ...<br>OT3-2115 686: an NPC a quest gave an item to can never be fought by that character: the fight is refused and every blow ...<br>OT3-1832 427: every blow taken stopped the player's feet (hit recovery reported as a knockdown); with 382 it would also lay ... |
| s2150 | never run | night of 12-23 | OT3-2342 910: Fargoth's 300 gold in the stump cost a player who had looked into it before 300 of their own<br>OT3-2009 589: a party invite or friend request sent to a friend who is still creating their character is lost without a word<br>OT3-1863 457: a friend past the near tier who stands still is drawn 550-1372 u from where they are, and hops 1024 u at a ...<br>OT3-1839 SP-with-friends finding 445: a cell the sim peer lets go loses its creatures' names: unseen hostile creatures on ... |
| s2158 | FAIL on 65b8c54f, 12-24 11:34 UTC: reload passes; Recall, death and won not judged (`n0k.out` 72 to 76) | on no list for the final build; death: January, OT3-3454 | OT3-2588 1378: a quest's fight was over for good once its player was gone (Recall, death, reload): the opponent stood calm, ... |
| s2167 s2168 | s2167: 14302 and 14303 PASS on 65b8c54f plus findings 2213 and 1062 (12-24 04:40 UTC, classes on, `rc-65b8c54f/n0kill2-on.out`), 14301 FAIL by the scenario only (the stage was there before the server's turn; mended in 20a5032e0, not played again), so no whole PASS on any build; 12-25, end of the reserve list: ____; s2168 never run | night of 12-23 | OT3-2647 1430: leave the cell (or lose the page) within seconds of a quest kill and its journal stage is lost for good |
| s2168 | never run | night of 12-23 | **OT3-2648** (urgent) 1431: somebody given to you by another speaker never follows (Rabinna, Corky the guar, Sosia Caristiana, Baladas' ... |
| s2169 | PASS `60271e3a` | night of 12-23 | **OT3-2661** (urgent) 1460: a quest companion vanishes when his player comes back to where he was hired before he does |
| s2171 s2176 | never run; never run | night of 12-23 | OT3-2676 1433: somebody who stands calm answers "in combat" for good: the page's copy holds a fight nobody ends |
| s2175 | FAIL on 65b8c54f, 12-24 10:44 UTC: 1441 1443 1505 pass, 1442 red (`gap2175-on.out` 105 to 108) | final build: ____ | OT3-2671 1443: what was done behind a door on a dead line was judged by the old cell: a thing put into a chest was in no ...<br>OT3-2662 1442: an NPC who agreed to come along as the connection stalled stood there for good, while the journal said they ... |
| s2177 | never run | night of 12-23 | OT3-2693 1482: alone, an actor your quest had brought in (Feruren Oran, Almalexia) was told to stand up again on your ... |
| s2178 | never run | night of 12-23 | OT3-2703 1450: after a new login the oil bridge of the Dome of Udok and the cave-ins of Bamz-Amschend block the way again, ... |
| s2185 | never run | night of 12-23 | OT3-2707 1465: one death counted twice for a moment: the Skaal village was saved after one of its two werewolves |
| s2186 | never run | night of 12-23 | OT3-2682 1470: a stranger killed the target your quest sent you to, and you found a corpse for four minutes (a respawning ... |
| s2191 | PASS on 65b8c54f, 12-24 10:52 UTC (`gap2191-on.out` 75) | final build: ____ | **OT3-2724** (urgent) 1502: a thing put into a chest, dropped or sold on a dead line was in the pack again when the line came back, and ...<br>**OT3-2723** (urgent) 1501: looted while the connection was down, then out of the door: the loot was in the pack and still in the chest; ... |
| s2192 | never run | night of 12-23 | OT3-2738 1485: a friend who had already killed a quest's boss (Almalexia) saw a corpse when the party leader's quest ... |
| s2196 | never run | night of 12-23 | **OT3-2789** (urgent) 1587: with script classes on, every server start takes the invisible walls round the prison ship away from every ... |
| s2200 | FAIL `60271e3a` (1615; the part of 1616 passed), never passed; the second mend 461193e2a is in 36aaf16f6 and not played | night of 12-24: ____ | OT3-2811 1616: a player's summon or hireling killed a guild guide, trainer or merchant for everybody<br>OT3-2810 1615: striking back at a peaceful person who had attacked you counted as your assault (bounty, guild expulsion) |
| s2203 | never run | night of 12-23 | OT3-2814 1750: with players in several places, enemies in the wilds cry out and run (navmesh tiles cut into equal parts ... |
| none (s2204 names it, but does not judge it) | `werewolfwitness.test.ts` and the Lua runner only | none | OT3-2947 1781: a werewolf who logged in beside people became a known werewolf with a bounty of 1,000 |
| s2205 | FAIL `60271e3a` (the fault itself); on `65b8c54f` 0 draws refused in every look judged, 12-23 18:22 and 12-24 08:47, but both runs red as a whole (an old brightness measure, mended in 30f693524; one camera off its mark) | the release head ____ | **OT3-2909** (urgent) 1678: on WebGL2 the world was not drawn at all outdoors in rain, thunder, overcast, ash, blight, snow or on a ...<br>OT3-2910 s2205: the world is drawn in every weather on WebGL2 (picture check, tier low and high) |
| s2206 | never run | night of 12-23 | OT3-2870 1700: a paid repair or a recharge was undone when the simulator reported before the page declared it<br>OT3-2846 1697: Azura's Star filled itself again after every use: one great soul was enough for ever |
| s2207 | never run | night of 12-23 | OT3-2821 1693: a trade that sells and buys at once lost the player's loot when one item was refused |

## 3. Written, on neither list

| Scenario | Seen before | Runs | Tickets |
|---|---|---|---|
| s710 s1725 s1726 | SKIP `bada13b8`, PASS `f8a771dc`; PASS `0bc4bf81`; PASS `2e333f58` | sweep | OT3-2599 Quest matrix runner: a speaker who walks is lost after the warp, and a menu left open (finding 436) stops the next ... |
| s1334 s1717 | PASS `0bc4bf81`; FAIL `0bc4bf81`, never passed | sweep | OT3-1894 525: a player's summons attack a friend in the same party, minutes after one stray blow |
| s1577 | FAIL `16cdd7c5`, never passed | sweep | OT3-1660 SP-with-friends 178: Sotha Sil lever-doors (SothaLever1-11) animate only on the sim peer; every door stays shut on ... |
| s1604 s1931 | PASS `2e333f58`; never run | sweep | OT3-1968 682: a private fight vanished when the leader walked in on it, left it, or the party synced to another member |
| s1605 | never run | sweep | OT3-1691 SP-with-friends 197: a writ holder who parties up mid-fight and helps kill the fork copy is refused its OnDeath, ... |
| s1700 s1701 | never run; never run | third batch, may stay unrun, sweep | OT3-1778 297: Dagoth Ur kept his Fire Shield after the Heart fell: the peer's DagothUrCreature2 read the shared Heart's ... |
| s1707 | never run | sweep | OT3-1803 405: a closed/crashed tab lost the outbox's un-acknowledged one-shots (journal stages, globals, item gains) |
| s1709 s1921 | PASS `0bc4bf81`; never run | sweep | OT3-1861 417: a plant or supply chest rolled with a mixed-case item id refills itself every frame and its takes are never ... |
| s1719 | PASS `2e333f58` | sweep | **OT3-1842** (urgent) First visit freezes for good: the 5 s memory sampler calls _malloc before the runtime is up (live since hotfix 12) |
| s1720 | never run | sweep | OT3-1745 SP-with-friends 310: session resume spent the per-IP password budget; the 6th friend resuming from one household ... |
| s1721 s2053 | FAIL `2e333f58`, never passed; never run | sweep | OT3-2226 627: a spell made at a spellmaker is missing from the spellbook after a login when the pack holds no made item |
| s1725 s1726 | PASS `0bc4bf81`; PASS `2e333f58` | sweep | OT3-1849 436: a choice menu that was never answered is lost for good: party credit puts a friend on the menu's stage ... |
| s1747 | never run | third batch, may stay unrun | OT3-1870 465: a friend credited a Skaal stone never counted it (stones + 1): BM_Stones 80 out of reach, the Bloodmoon main ... |
| s1749 | PASS `2e333f58` | sweep | OT3-1911 Party credit gives the stage but not the topics its line's text links: the friend cannot ask the next question ... |
| s1752 | never run | third batch, may stay unrun | OT3-1867 481: a kill target a script places once (Ranes Ienith: MT_WritNavil, TG_KillIenith) is a private spawn that goes ... |
| s1770 | never run | third batch, may stay unrun | OT3-1856 Crowd: strangers' kills fill every phase slot, so a quest fight or escort is refused in a busy town (finding 510) |
| s1781 | PASS `2e333f58` | sweep | OT3-1936 533: a friend's Wraithguard turned mine off, so Sunder and Keening hurt a player who wears it (the Heart of ... |
| s1782 | PASS `2e333f58` | sweep | OT3-2024 SP-with-friends 537: an enemy's arrows, bolts, darts and spell bolts are invisible: they hit you out of nowhere |
| s1801 (s2018 judges 598 only) | PASS `2e333f58`; PASS on 65b8c54f, 12-24 11:04 UTC (`gap1801-on.out` 62) | final build: ____ | OT3-2023 556: a dropped connection took back a trained skill, a level-up, a bought spell or a cure from the last seconds, ...<br>OT3-1994 554: after a dropped connection the player's own enchanted gear came off and self-made potions and spells lost ... |
| s1811 | PASS `2e333f58` | sweep | OT3-1907 560: a fine paid for a theft, trespass or pickpocket did not clear the bounty (paid twice, or still wanted after ... |
| s1844 | never run | sweep | OT3-1982 594: a relog while the Ring of Hircine is working leaves the character a werewolf for good: the locals of a ... |
| s1845 | never run | third batch, may stay unrun | OT3-2040 596: Hircine's gift of stronger claws went to every werewolf in the world instead of the dreamer's, and when the ... |
| s1851 | PASS `2e333f58` | sweep | OT3-1909 600: a key or attack button let go while a page overlay has the focus (or in another window) stays held in the ... |
| s1872 | never run | third batch, may stay unrun | OT3-1956 620: the player's own side at Shishi and Odirniran attacks on sight: a calm a conversation gives NPCs of another ... |
| s1882 s1884 | never run; never run | third batch, may stay unrun | OT3-2025 633: BM_Ingmar cannot be won: the draugr's script never learns that Ingmar's own sword struck it, so his first hit ... |
| s1891 | never run | third batch, may stay unrun | OT3-2197 941: a slave somebody freed before finding 641 stays hidden for every player in the saved world; the row is ...<br>OT3-1959 A slave one player freed was gone for everybody, for good: 146 of the 153 slaves were in no phase table (finding 641) |
| s1892 | never run | third batch, may stay unrun | OT3-1986 Helping a party friend kill a quest target I had already killed counted twice for me, and my own quest could no ... |
| s1921 | never run | sweep | OT3-1980 s1921: the 60-minute low-tier session (memory and frame time, early against late)<br>OT3-1978 671: a container rewrite that cannot settle runs every frame for the rest of the session and slows the game down |
| s1931 | never run | sweep | OT3-1923 680: a friend following the leader could not fight a townsperson when the leader has a story of their own there, ... |
| s1932 | never run | sweep | OT3-2231 688: a party friend who stands in a doorway or corridor blocks you on your own screen (a stranger does not, and on ... |
| s1951 | PASS `2e333f58` | sweep | OT3-1942 701: the Clockwork City's crushers killed by the sim peer's own swing, out of step with the player's screen; a ... |
| s1952 | PASS `2e333f58` | sweep | OT3-1943 700: the Forgotten Sewer's trap doors never open: the sim peer reads its own water, which no crank moves; crates ... |
| s1981 | never run | third batch, may stay unrun | OT3-2103 742: a companion's own script state (hired, contract, profit) stays filed in the cell it left: after a relog ...<br>OT3-2102 740: what a hired companion carries is filed per cell and shared by every player's copy of it: the share is ... |
| s1990 s2019 | never run; never run | sweep | OT3-2181 1156: a page closed or reloaded within 5 s of a quest line kept the stage and lost the script the line started ... |
| s1993 | PASS `2e333f58` | sweep | OT3-2071 800: a respawn, a Follow or a staff move ordered in the first 8 seconds after a login is undone: the player is put ... |
| s2013 | PASS `2e333f58` | sweep | OT3-2118 862: after a restart of the simulator (a crash or any deploy) wounded, moved or angered NPCs were whole again on ... |
| s2017 | FAIL `2e333f58`, never passed | third batch, may stay unrun | OT3-2166 SP-with-friends 882: an enemy the world brought back is invisible to a player who rested three days after killing it |
| s2020 | never run | sweep | OT3-1944 571: a friend's copy in heavy armour, or after a change of armour, could not move (the copy's Strength 30 carries 150)<br>OT3-1862 456: a friend faster than 1.25x their copy (Athletics, a Speed potion, Boots of Blinding Speed) runs away from it ... |
| s2021 | never run | third batch, may stay unrun | OT3-2296 906: armour and clothes a player enchanted are worn but not seen (bare body) on every other screen, and on their ... |
| s2034 | 65b8c54f (12-24 09:24, `rc-65b8c54f/n6bars-on.out` lines 90 to 97): 765 434 1125 PASS, the rest by the scenario not; mended, and again 10:35 (`n6fight-on.out` lines 95 to 102): 429 434 530 765 1122 1125 1126 PASS, 431 not judged | the release head ____ | OT3-2286 765: an NPC a quest had moved (Venim in the Arena Pit) was dead for everybody at that stage after a stranger's ...<br>OT3-1897 530: the first harmful spell on a townsperson or story NPC does nothing (withheld for the private fight, then lost)<br>OT3-1868 434: a player with a disease (Corprus too) infected the NPCs, creatures and friends they hit<br>OT3-1851 431: a weapon drawn within two seconds of casting a spell swung by itself, once at the friend beside the caster<br>OT3-1843 429: every melee blow was a random chop, slash or thrust, whatever the player swung (a spear did about half its ... |
| s2035 | FAIL on `65b8c54f` (12-24, classes on; the table in [GATE-EVIDENCE-V2.md](GATE-EVIDENCE-V2.md), point A): 466 467 468 704 760 762 812 passed, 683 708 red, 709 not proven | sweep | OT3-2275 709: an NPC a quest sets down in its own cell and then tells to follow did not follow: every slave Savile Imayn ...<br>OT3-2255 708: what a quest gave an NPC and the walk of that NPC with a player undo each other (Calvus Horatius: paid, then ...<br>OT3-2253 762: an NPC a quest had already brought in, given something or set down could not walk with its player as their ...<br>OT3-2129 760: a second quest effect on an NPC undid the first (gift, move, enable, hide, lock)<br>OT3-2016 683: a quest NPC walked by a party member vanished when the leader was near, could not be started beside a leader ...<br>OT3-1873 468: a friend's day timer moved your colony's day too (Colony_update credit carried ColonyState past the state ...<br>OT3-1872 467: a credited friend was moved past the only line that starts Karrod's duel (TR_Champion 20), their estate's ...<br>OT3-1871 466: party credit left behind the quest scripts that also move an NPC (ColonyTimer: a friend's Raven Rock never ... |
| s2041 (518 only) | PASS on 65b8c54f, 12-24 (`gap2041-on.out` 63); 519 not judged, nobody fell | final build: ____ | OT3-2167 519: an NPC or creature that fell out of the world never comes back: nothing on the sim peer looks for one, and ...<br>OT3-2130 518: an assassin, a rest ambush or any actor a script places beside a player is put behind the wall and falls out ... |
| s2053 | never run | sweep | OT3-2225 609: a potion, enchanted item or spell made by another player (or the same as one another player made first) is ... |
| s1650 | never run | plays on the final build, before or behind the 14:32 row of 12-24: ____ | OT3-438 the main quest by two players: Huleeya, `A1_7HuleeyaInformant` 2 to 20 |
| s2057 | FAIL on 65b8c54f, 12-24 12:32 UTC: 41 of 45 beats, four red (`n9st2057-on.out` 76, 131, 200, 226). FAIL on 109ab2100, 12:54 UTC: 41 of 45, one beat by 2465, three by the scenario (`z0act12-on.out` 123, 133, 156, 228) | **PASS on e3469d9bd**, 12-24 13:40 UTC, 46 of 46 (`rc-e3469d9b/z0act12-on.out` 273). **PASS on 36aaf16f6**, the release head, 15:44 UTC, 46 of 46 (`rc-36aaf16f/z0act12b-on.out` 272) | OT3-2175 Scenario s2057: acts 1 and 2 of the main quest played by two friends in a party (package to Moon-and-Star), with ... |
| s2058 | FAIL on 109ab2100, 12-24 13:00 UTC: 39 of 40 beats, one red by 2466 (`z0act3-on.out` 236); 2466 passed since on e3469d9bd (s2239) | the 39 beats count, on 109ab2100; the whole story once more: PASS on 98b03052f, 12-25 11:50, 40 of 40 (`rc-98b03052/z3act3-on.out` 279) | OT3-2176 Scenario s2058: act 3 of the main quest by two friends (Ashlander and House nominations, Archcanon, Vivec, ... |
| s2059 | FAIL on 109ab2100, 12-24 13:08 UTC: 7 of 8 beats, one red by the scenario, the doors to the Heart not judged (`z0red-on.out` 93) | **PASS on e3469d9bd**, 12-24 13:48 UTC, 8 of 8 (`rc-e3469d9b/z0red-on.out` 154); **PASS on 98b03052f**, 12-25 12:06, 8 of 8 (`rc-98b03052/z3red-on.out` 151) | OT3-2177 Scenario s2059: Red Mountain by two friends (Sunder, Keening, Dagoth Ur, the Heart, Azura and the epilogue) |
| s2073 | never run | sweep | OT3-2809 Quest matrix, two players: the runner's own faults (waiting place, 4-minute waits, false leaks, script classes, ... |
| s2081 | PASS on 65b8c54f, 12-24 (`gap2081-on.out` 36) | final build: ____ | OT3-2227 1108: an invite that arrives in a dialogue, a shop, the inventory or behind the loading screen is gone before ...<br>OT3-2147 1100: a party invite the friend missed is dead but its card stays, and the next invite is not told |
| s2101 s2104 | never run; FAIL `fa9f1157`, never passed | sweep | OT3-2284 987: a page closed in the second after a cure or a transformation kept the stage and lost the spells: cured by the ... |
| s2104 | FAIL `fa9f1157`, never passed | sweep | OT3-2312 989: a new vampire who leaves in the first 70 seconds loses up to 35 points of each raised skill for good |
| s2110 | never run | sweep | OT3-2365 A page reloaded in character creation forgot every answer: name, race, face, class and birthsign had to be chosen ... |
| s2166 | PASS `1152f3dc` | sweep | OT3-2618 1406: on a slow computer a copy hears a frame late that its NPC stopped or turned: poses wait one more frame ... |

## 4. A quest of the matrix is named

| Ticket | Quests named | Changed | Its tests |
|---|---|---|---|
| **OT3-2872** (urgent) 1645: two friends kill several of one kind and only one of them is counted beyond the first ("kill four of each", ... | bm_frostgiant1 co_10 eb_pest fg_rathunt and 3 more | server | phasefork.test.ts |
| **OT3-2244** (urgent) 1020: every NPC movement frame read the whole journal of every receiver (the rivals check of finding 624), 60 % of ... | hh_destroyindarysmanor hh_destroyteluvirith hr_attackrethan hr_attackuvirith and 3 more | server | strongholds.test.ts |
| OT3-2924 1790: a stranger could make a merchant or a quest person invisible or float for everybody, and heal or shield the ... | mv_strayedpilgrim | client Lua | Lua runner |
| OT3-2912 Isolation soak: red since finding 1490, and half blind to a kill that crosses to another player | ms_thief ms_warlords_a | other | isolationsoak.test.ts, soak-profiles.test.ts |
| OT3-2902 1602: a friend nobody has sent talks to Dagoth Gares beside the leader and loses Caius's first five orders | a2_2_6thhouse bm_smugglers | server | unsent1602.test.ts |
| OT3-2834 1600: a friend on the quest who fell behind lost the NPC when the leader arrived with it | mv_traderabandoned | server | escortleftbehind1600.test.ts |
| OT3-2777 1494: the login repair could send a werewolf to the Wild Hunt a second time, and it missed Gaenor's quest at 15 and 20 | bm_frostgiant2 bm_wildhunt ms_natural | server | lostscript1550.test.ts |
| OT3-2741 Somebody a script had just brought in could be killed on your screen alone: dead for you, counted nowhere, the ... | co_12 co_12a va_vamphunter | engine | Lua runner, broughtdeath1466.test.ts and 1 more |
| OT3-2728 1455: in Godsreach, the Great Bazaar and before the Temple in Mournhold a script's memory was never filed (32 ... | ms_adulterer | client Lua | Lua runner |
| OT3-2713 1009: a friend's other quest killed the person you were escorting, and your quest could never end (Vedelea Othril, ... | hh_odirniran ht_odirniran il_rescuehermit | other | questaudit-sides.test.ts, questscan.test.ts |
| OT3-2712 1008: somebody killed Venim, Trebonius or Vatinius outside the arena beside you, and your own duel with them could ... | b5_venimhort hh_berosupport hr_archmaster hr_cowarddisgrace and 3 more | server | questaudit-sides.test.ts, questscan.test.ts and 1 more |
| OT3-2692 1007: a friend working for Carnius killed Aenar and Hidar beside you, and Falco's quest stopped at CO_8 40 (a ... | co_8 co_8a mg_spycatch | other | questaudit-sides.test.ts |
| OT3-2687 1490: somebody a quest's script killed while the player was away left no body (MS_Warlords_a, MS_Thief) | ms_thief ms_warlords_a | server | phasecapture.test.ts, scriptkilledbody1490.test.ts |
| OT3-2685 1464: after switching script classes on, CO_10 (20) and BM_WolfGiver (110) stay stuck for characters who played ... | bm_wolfgiver co_10 | server | leftdead1464.test.ts, upgraderehearsal.test.ts |
| OT3-2673 1463: Hroldar the Strange never went on from his first halt (CO_9a, Carnius's side): a second destination under ... | co_9a | client Lua | Lua runner, secondescort1463.test.ts |
| OT3-2667 1462: a companion whose leader left a cell can stay switched off on the sim peer: he stands still and no blow ... | co_9a | client Lua | Lua runner |
| OT3-2666 1444: Gualtierus Spurius, his smugglers and Krish attacked the player whose story had calmed them, or were calm ... | bm_trees hr_madmilk | engine | farcalm.test.ts, hostilecalm1444.test.ts; **Spurius and his four smugglers:** s1743 PASS on 65b8c54f plus finding 2213 and the mended scenario (12-24 02:43 UTC, 283.7 s, WebGPU, classes on, `rc-65b8c54f/n0calm2-on.out` line 113; the five calms in `n0calm2-on-server.log`, 02:41:19 and 02:41:33; the companion was placed beside Spurius, he did not walk there). **Krish:** s1885 on 65b8c54f plus the server's files up to ad73e9a03 (12-24 09:42 UTC, `n6peace-on.out` line 165): peace on record and no blow at the second visit, before and after a relog; six blows at the first visit, for which the engine's mend (finding 2463) is needed. **Both visits: s1885 PASS on e3469d9bd** (12-24 15:06 UTC, `rc-e3469d9b/z0peace-on.out` 116) |
| OT3-2664 1432: kill Ranes Ienith and leave within seconds, and MT_WritNavil stays at 75 or 85 for good | mt_writnavil tg_killienith tr_dbattack | server | deathscene1430.test.ts, owedspawn.test.ts and 1 more |
| OT3-2563 567: a friend one step behind (B5_VenimHort 20, HR_Archmaster 10, MG_Guildmaster 10/20) still had the leader's ... | b5_venimhort hh_berosupport hr_archmaster il_grandmaster and 1 more | server | questscan.test.ts, watchedduel.test.ts |
| OT3-2553 Scenarios s2065 to s2067: the walks nobody plays with script classes on (Uryn Maren, the Ristaag, Taren Andoren), ... | bm_bearhunt1 co_6 co_6a ms_adulterer and 1 more | other | storyplan.test.ts |
| OT3-2552 1391: with script classes off, findings 131, 787, 1270 and 887 were not cured: the page files only the scripts the ... | bm_beasts | server | Lua runner, fromzero1390.test.ts |
| OT3-2551 1390: at every login 186 scripts start with an empty memory and do lasting things again: Maryn's chest gets five ... | co_6a | client Lua | Lua runner, fromzero1390.test.ts |
| OT3-2463 567: , last part: a friend who watched the leader's duel in Vivec's arena had the kill counted and never got their ... | b5_venimhort hh_berosupport hr_archmaster il_grandmaster and 1 more | server | questmpcopy765.test.ts, watchedduel.test.ts |
| OT3-2446 1182: , 1183: one friend's quest hid or moved somebody in the world of a friend who was further on, or not there yet | bm_wolfgiver tg_lootaldruhnmg | server | effectcheck.test.ts, farlamps.test.ts and 2 more |
| OT3-2334 1181: a friend a step behind lost the quarry their quest cannot count yet, or somebody they had still to meet | il_knightshield mv_runawayslave mv_slavemule | server | questaudit-sides.test.ts, questscan.test.ts and 1 more |
| OT3-2198 942: characters stuck by defects fixed since the live build stay stuck: repair at login where the stored record ... | bm_bearhunt2 bm_stones bm_wildhunt co_1 and 4 more | server | questscan.test.ts, stuckrepair942.test.ts |
| OT3-2091 A friend who helps with Bloodmoon's werewolf hunts gets the hunters' deaths in their own counts: their own hunt ... | bm_bearhunt2 bm_ceremony2 | server | bloodmoon-hunttogether.test.ts |
| OT3-2090 Bloodmoon's werewolf hunts cannot be finished after a relog: the hunters the quest's script placed are swept at ... | bm_bearhunt1 bm_bearhunt2 bm_ceremony2 | server | bloodmoon-huntsurvives.test.ts, privatepet.test.ts |
| OT3-1988 503: party credit refused the next stage of about 100 quests because the journal lists a stage nothing in the game ... | a2_3_corpruskiller c3_destroydagoth eb_invisible il_rescuepilgrim and 4 more | server | questcredit.test.ts, questscan.test.ts |
| OT3-1938 691: one player's kill of Lord Dregas Volar (Magas Volar), Karstaag's Grahl or Aesliip's frost atronachs empties ... | bm_draugr bm_frostgiant1 | server | deathstory691.test.ts |
| OT3-1883 130: /131 never ran in the game: the far-ref resolver was handed to actors.lua, not quests.lua, so no cross-cell ... | hh_replacedocs mg_returnbook | client Lua | Lua runner |
| OT3-1878 One player's kill took a respawning quest actor from everybody for 12 to 72 game hours (the Maar Gan dremora every ... | il_widowland mv_monsterdisease tt_maargan tt_mountkand and 1 more | server | Lua runner, phasefork.test.ts and 1 more |
| OT3-1866 A friend who only walked along with a party member's escort lost the quest giver for good (moved or dead in their ... | mv_poorpilgrim mv_slavemule | server | escort.test.ts, phasefork.test.ts |
| OT3-1853 EB_Unrequited cannot finish with script classes on: gadaynScript runs on the peer and measures to the untouched ... | eb_unrequited | other | questscan.test.ts |
| OT3-1661 OT3-1063 finding 179: world-class scripts write locals that only client-class scripts read (Frelene's cell door, ... | bm_wildhunt hr_stronghold tr_assassins | other | peermemberwrites.test.ts |

## 5. A scenario is only mentioned

| Ticket | Mentioned | Changed | Its tests |
|---|---|---|---|
| OT3-2913 1771: a draw that WebGL2 refuses was heard by nobody: not the page, not the live log, not the harness's verdict | s1481 s1711 s1997 s2077 s2135 | page | glrefused1771.test.ts, mphealth.test.ts |
| OT3-2869 1663: with little memory a cell border read up to 28 pieces of 2 MB back from the player's own disk with the game ... | s2070 | page | storeparts1663.test.ts |
| OT3-2854 1662: on foot, distant houses, rocks and trees that come into reach between two borders are read with the game ... | s2069 s2070 | engine | tourjudge.test.ts, walkahead1662.test.ts |
| OT3-2771 1468: a quest target killed away from its home cell stands at home again for its killer | s1108 | server | diedaway1468.test.ts |
| OT3-2720 1453: after one player's failed fight, Almalexia of the Clockwork City struck the next one during her speech; the ... | s718 s1941 | server | questraise1453.test.ts |
| OT3-2638 1413: a player who was already inside a room counts as entering it (CellChanged) when the sim peer starts, when ... | s1787 | engine | Lua runner, roomentry729.test.ts |
| OT3-2405 The first step off the prison ship: the game stands still for 5 to 13 s, and where the seconds go (finding 1214) | s590 s905 s1290 s1719 | engine | crosstelemetry.test.ts, glperf.test.ts |
| OT3-2305 523: an NPC that walked into a crate or a person could press against it for good (one way to step aside, none near ... | s1570 s1680 | engine | blockedwalk.test.ts |
| OT3-1973 A leader who relogs during an escort while a friend stands beside the NPC is out of the escort: at the next cell ... | s1630 | server | escortrelog741.test.ts |
| OT3-1934 Harness: scenarios that never ran or never passed are reviewed before the next GPU run, and their recurring ... | s1452 s1608 s1609 s1630 s1682 and 8 more | other | dialoguefilternot.test.ts, s1741plan.test.ts and 1 more |

## 6. No scenario at all

Sorted by what a player would lose; within a group the newest first. The first twenty stand above.

### Progress, goods or money lost, or a player shut out

| Ticket | Changed | Its tests |
|---|---|---|
| OT3-2388 1093: one unreadable line in the stored settings and the game never starts again, without a word | page | spbrokensettings.test.ts |
| OT3-2849 1535: on a slow line the login forgot what the running quest scripts remembered, when the place took longer than ... | client Lua | Lua runner |
| OT3-2785 1496: money laid on the ground on a dead line was in the purse again when the line came back | client Lua | Lua runner |
| OT3-2767 1495: after a reconnect, what lay in the next room you entered counted as dropped by you and went into the pack | client Lua | Lua runner |
| OT3-2732 1456: after quest changes in 512 cells a character's world stopped changing: later quest steps in a new cell were ... | server | factadmin.test.ts, phasefacts.test.ts |
| OT3-2887 1676: behind a panel that waits for the player (card lost again, engine crashed, out of memory) the character ... | page | hangup1676.test.ts |
| OT3-2922 1719: a laptop opened again after more than five minutes threw its player out of the world on the other computer | server | supersededresume.test.ts |
| OT3-2859 1711: a sign-in that ran out answered Play, Delete and the username with "sign_in_first"; reloading the username ... | server | wayin1711.test.ts |
| OT3-2356 1116: a trade that fell through gives back the receiver's own copy instead of the one it handed over (wear, charge ... | client Lua | Lua runner, trade-integrity.test.ts and 1 more |
| OT3-2401 792: something just received in a trade could not be offered to the next person ("You do not have that many"), and ... | server | trade-integrity.test.ts, trade.test.ts and 1 more |
| OT3-1826 435: a script (or AI) that reports the same thing every frame fills the client's note queue, and one-shot story ... | client Lua | Lua runner |
| OT3-2022 658: a player waiting in the queue of a busy world was cut off for "too many auth attempts" | client Lua | Lua runner, queuebudget.test.ts |
| OT3-2026 659: the only player of an empty world was told it was at capacity | server | simadmit.test.ts |
| OT3-2325 1250: , 1251: the right invite code refused when pasted with Discord's signs, a label or as the link; a locked ... | server | invite.test.ts, play-front-door.test.ts and 1 more |
| OT3-2572 917: against the rollback: the live build throws at every trader whose sold goods the new build counted (soldSeen ... | server | buyback917.test.ts, cellresetkeeps.test.ts and 1 more |
| OT3-2505 818: after the release a new sim peer is handed the saved world's old "already moved" memories: a dead skull under ... | server | oldlocals818.test.ts, stalesharedlocal.test.ts |
| OT3-1718 255: the hourly backup copied each database at a different moment, so a restore could lose or duplicate an item ... | other | backup-consistent.test.ts |
| OT3-2390 568: one throw in any of 81 timers of the server (movement, cures, economy, saves, sim health), in a leave, or in ... | server | beatguard.test.ts, ownwater.test.ts and 4 more |
| OT3-2169 706: one throw in any pass of the server's two-second beat ends the world process for everyone, and again after ... | server | beatguard.test.ts, partyframe.test.ts |
| OT3-2062 617: one sim peer that cannot start stopped every healthy one, so the whole world stood still | server | simpeer.test.ts |
| OT3-2223 Boot waits three minutes when the browser never answers the opening of one stored file | page | streamfs-store-silent.test.ts |
| OT3-2159 Single player opened in a second tab waited for ever on "Downloading the game engine" with no word why (finding 1080) | page | spsecondtab.test.ts |
| OT3-2358 Single player went on in a hidden tab: enemies fought a player who was reading something else, and the music ... | page | sphiddentab.test.ts |
| OT3-1767 Trade duplicates a stack consumed at accept (drink one of N offered potions: receiver gets N) — finding 392 | server | tradeconsumed.test.ts |
| OT3-2034 656: right after a login a player's move of a world object was accepted | server | earlymove.test.ts |
| OT3-2798 1709: the Players tab stopped at the first 100 who had joined; nobody else could be traded with, challenged, ... | page | playerrows1709.test.ts |
| OT3-2842 1710: the Players list moves under the pointer when somebody comes or goes, and Block, Duel or Trade hits the next ... | page | playerrows1709.test.ts, playersrelation.test.ts |

### A quest or a fight goes wrong with friends or strangers

| Ticket | Changed | Its tests |
|---|---|---|
| OT3-2674 1480: a friend who joins with a fight in which one lies dead already took the leader's own NPC off the simulator; ... | server | questmpfell1480.test.ts |
| OT3-2610 778: a friend who joins in the middle of a fight brings along an opponent whom the leader's quest had set down ... | server | questmpfight778.test.ts |
| OT3-2548 774: who joined a friend's party while an assassin stood before them was left with one that could not be fought, ... | server | questmpspawn774.test.ts, questmpsummon777.test.ts |
| OT3-2567 777: the creature an opponent had summoned could not be fought any more once a quest effect happened in the same ... | server | questmpspawn774.test.ts, questmpsummon777.test.ts |
| OT3-1924 681: a friend who came after a private fight's first blow dropped the fight by striking a second opponent, and ... | server | groupfork680.test.ts |
| OT3-2691 1006: a friend beside the leader got no death, count, OnDeath or quest item of an NPC the leader's quest had ... | server | friendcopykill.test.ts |
| OT3-2833 1498: with the fix of 1570, four people a quest moves to another cell were hidden there for the player whose quest ... | server | selfhidden1570.test.ts |
| OT3-2784 1469: with script classes on, a partner in a private fight holds the death for good but never reads its OnDeath ... | server | partnerdeath1469.test.ts |
| OT3-2137 An NPC a quest set down elsewhere in its own cell moved for everybody, was back at the old spot later, and could ... | server | pvp-consent.test.ts, questeffectsfight.test.ts and 3 more |
| OT3-2049 A quest NPC told to walk, wait and walk the same leg again within 10 s stands for good (BM_BearHunt's hunters, ... | client Lua | Lua runner, scriptorders.test.ts |
| OT3-1902 515: with no phase slot left an escort took the shared quest NPC away from everyone, or was refused for good (the ... | server | crowdquests.test.ts, escortwait.test.ts and 1 more |
| OT3-1891 514: two characters at the same quest step order their own copies of an NPC within 10 s; the second copy was never ... | server | scriptorders.test.ts |
| OT3-1890 513: in a crowd the 33rd fighter got no kill, the 33rd chest opener no answer, and the first fighter lost their ... | server | crowdquests.test.ts |
| OT3-1904 532: an enchanted weapon's first strike on a townsperson hits the shared NPC everyone sees, not the private copy | engine | Lua runner, strikehold.test.ts |
| OT3-2770 1467: a fast first blow or spell from the door hurts, or kills, on one screen alone | engine | Lua runner, broughtdeath1466.test.ts and 1 more |
| OT3-2637 1412: after a restart of the sim peer the scripts of a room run from zero before the peer has the room's record; a ... | engine | Lua runner, roomentry729.test.ts |
| OT3-2343 972: the area spell of a summon or companion hurt the peaceful townsman everybody shares, with a bounty for its owner | engine | friendlymatrix.test.ts |
| OT3-2261 968: your own companion turned on you after four stray blows in a whole session, also in the middle of a fight, ... | client Lua | Lua runner |
| OT3-2112 880: a busy place dies out: the server-paced re-roll of a killed levelled creature can roll "nothing", and the ... | engine | levelledreroll880.test.ts, levelledspawnscope.test.ts |
| OT3-2757 A friend who joins half-way through a quest line: what can they never finish afterwards | other | latejoin2757.test.ts |
| OT3-2756 Quest stages that hang on GetDistance or a finished walk (GetAIPackageDone): whose distance counts when friends ... | other | **none, no commit** |
| OT3-2150 675: on a slow connection a running friend's jump would have thrown their copy into the air: the server carried ... | client Lua | Lua runner, latestwins.test.ts |
| OT3-2619 1407: after a frame longer than 0.2 s every moving copy sprints after its NPC or jumps to it | client Lua | Lua runner |

### Freezes, loading, memory, graphics card

| Ticket | Changed | Its tests |
|---|---|---|
| OT3-2935 1668: a small sound took the place of a 2 MB piece of the world in memory, so with little memory each new sound ... | page | streamfs-retry.test.mjs, streamfs-startkeep.test.ts and 1 more |
| OT3-2929 1666: a machine that hides its GPU's name and has no WebGPU, and Snapdragon laptops, would get all the new looks ... | page | gpu-class.test.ts |
| OT3-2925 1665: some AMD integrated chips are taken for a graphics card and would get the full high tier at Christmas | page | gpu-class.test.ts |
| OT3-2896 1664: the game's file reads waited while the disk confirmed each piece that was being stored: near a border, just ... | page | storeflush1664.test.ts, storeparts1663.test.ts |
| OT3-2890 1348: "New Game" from the title menu reads the prison ship one piece at a time with the page frozen | page | bootsetstale.test.ts, chargenfiles.test.ts and 2 more |
| OT3-2886 1675: after a second lost graphics card within two minutes the page said "WebGL 2 is not available here" and ... | page | gpulostwalk1675.test.ts, webgpu-nogl.test.ts |
| OT3-2876 1635: a missing engine file answered 404 with "keep for a year": after a rollback or a second release the CDN and ... | other | caddycache1635.test.ts |
| OT3-2857 1347: a single-player start to the title menu reads the archives one piece at a time with the page frozen | page | titlemenustart.test.ts |
| OT3-2806 1631: from about the third newcomer at the same moment, people got the three big game files uncompressed (94 MB ... | server | mwdatarush1630.test.ts |
| OT3-2805 1630: every page closed during a game file download left a file open on the server for good; a file that cannot be ... | server | mwdatarush1630.test.ts |
| OT3-2794 1661: the page holds the engine's whole file package (84 to 89 MB) for the whole session: locale data already ... | page | packtrim1661.test.ts |
| OT3-2628 1420: draws kept from frame to frame could not be turned off for everybody without a new engine; review of what ... | server | fx-killlist.test.ts, scenekeep.test.ts |
| OT3-2443 WebGPU: a loss the browser reports as 'destroyed' was ignored by the engine: the picture stands still for ever ... | other | webgpu-start.test.ts |
| OT3-2437 WebGPU: a loss while the computer slept or the tab was hidden, or the fourth loss of a tab open for days, sent the ... | page | gpuladder.test.ts, gpuloss.test.ts and 1 more |
| OT3-2192 1040: an online browser builds the navigation mesh of everywhere it goes though it walks nobody: heap that is ... | engine | clientnavmesh.test.ts, webgfxsettings.test.ts |
| OT3-2063 712: the client's once-a-second checks all fell on the same frame, and one of them read every object of the cell: ... | engine | Lua runner, streamstamp.test.ts |
| OT3-2061 711: twice a second a player's client rebuilt the mirrors only the harness reads (every door of nine cells, all ... | client Lua | Lua runner |
| OT3-2038 710: every NPC's copy crossed from Lua into the engine 18 times a frame standing and 34 walking: the largest ... | engine | Lua runner, puppetgait.test.ts |
| OT3-2021 668: on a slow line (about 2 Mbit/s and less) the cell prefetch starves the game's own read until it fails ... | page | streamfs-area-prefetch.test.ts, streamfs-retry.test.mjs and 1 more |
| OT3-1922 The cell prefetch names fewer cells than the distant terrain reads (view distance without the field-of-view ... | engine | gridloadcells.test.ts |
| OT3-1921 Prefetch skips the textures of every model whose archive piece is already in memory or was named before: each ... | page | streamfs-texture-scan.test.ts |
| OT3-1089 Arrival stalls: 2-5 s frame freezes on reaching Seyda Neen (sfsStallMs 2032, worstFrameMs 2110; up to 4.9 s) | engine | levelledprefetch.test.ts |
| OT3-2907 1638: after a restart each visitor started their own count of all 7000 game files; the question "may I use the ... | server | manifestonce1638.test.ts |

### The cost of a crowd (the sum shows in the crowd steps and in swarm.ts, one fault alone may not)

| Ticket | Changed | Its tests |
|---|---|---|
| OT3-2939 1039: the admission valve stops seeing a slow world when it is slowest (under about 0.17 of real time) | server | simadmit.test.ts |
| OT3-2938 1038: on a night when nearly everybody is new, nothing keeps the world at real speed: newcomers wait at the login ... | server | simhold1038.test.ts |
| OT3-2858 1634: when everybody signs in again at once, the logins ran in one piece and the world stood still for whoever was ... | server | loginturns1634.test.ts |
| OT3-2856 200: players questing: each talk asked everybody near every conversation whether they can see an NPC no quest has ... | server | questcrowd1035.test.ts |
| OT3-2769 Every two seconds the server looked through every quest fact of everybody online, twice (finding 1030) | server | namedfacts1030.test.ts |
| OT3-2564 1027: the sim peer packs who-may-hurt-whom once per player for every player; at 200 players half a frame at each ... | client Lua | Lua runner |
| OT3-2525 1026: when the server's own loop falls behind, newcomers keep coming in (a rule for it, off by default) | server | loophold.test.ts |
| OT3-2492 1025: players waiting because the simulation is busy filled the world: "The world is full" with places free | server | simadmit.test.ts |
| OT3-2481 1024: at 200 players the server made a buffer per byte of every message and read every view 15 times a second to ... | server | lserwriter.test.ts, sweepskip.test.ts |
| OT3-2361 1023: the fatigue of everybody who runs went to everybody around four times a second (half of all messages at 200 ... | server | farbars.test.ts |
| OT3-2267 1022: whose world a player sees was found out again for every receiver of every message, also where the answer is ... | server | viewkeycost.test.ts |
| OT3-2256 1021: every message of every player was its own chunk for the socket: a third of the Node server at 100 players | server | turnwriter.test.ts |
| OT3-2094 618: every NPC of every held cell costs the sim peer about 26 calls into the engine each frame, also when it ... | engine | Lua runner, streamstamp.test.ts |
| OT3-2054 Capacity: no soak spreads 200 players over the map; add the scale200 profile, the measurement plan (30 spread, ... | other | peercluster.test.ts, soak-profiles.test.ts |
| OT3-1949 Capacity: the sim peer re-reads every NPC's equipment and mood on every frame instead of twice a second (finding 516) | client Lua | Lua runner |
| OT3-1946 612: every 5 seconds the sim peer rescans every actor once per held cell for the snapshot, so the whole world ... | client Lua | Lua runner |
| OT3-1933 610: the sim peer reads every actor's bars, gear, AI settings and combat memory into Lua every frame, though ... | engine | Lua runner, streamstamp.test.ts |
| OT3-1926 Capacity: no soak runs quests inside a crowd of 100 or 200; add the questcrowd profile and write the path to 100 ... | other | isolationsoak.test.ts, soak-plan.test.ts and 1 more |
| OT3-1858 Crowd: one sim peer can hold only 64 different character worlds (64-bit phase mask); 200 players ask for about 95 ... | engine | Lua runner, crowdquests.test.ts and 2 more |

### Tests and tools: their own run is the proof

| Ticket | Changed | Its tests |
|---|---|---|
| OT3-2532 Quest audit: the rows nobody has run replayed without a browser, alone, in turns, and with a friend a stage behind | other | questrows.test.ts |
| OT3-2485 Randomized server test: two friends at different points of their stories and a stranger (partymix.test.ts) | other | partymix.test.ts |
| OT3-2336 identity.tick used 59 of the 60 upvalues Lua allows: one more local from any branch and identity.lua does not ... | client Lua | Lua runner |
| OT3-2120 Upgrade rehearsal from the live build 8093645c: every character, cell, party, letter and parked session opens on ... | other | upgraderehearsal.test.ts |

## 7. Proven on the server

The result is the test's line in the suite of the release commit.

| Ticket | The test that sends the message to the real server | Result |
|---|---|---|
| OT3-1772 361: a level-up after a refused quick one (level_rate) read as level_jump and quarantined an honest player | levelrefusedjump.test.ts, "finding 361: a level-up after a refused quick one ...". Here because only an old page or a broken message brings it about; the test sends that to the real server (allowed by the coordinator, 12-23) | `____` |
| **OT3-1913** (urgent) 650: a player's object message could act on somebody else's dropped item or a spawned object | wrongcellref.test.ts, "finding 650: naming a neighbouring cell ..." | `____` |
| **OT3-1914** (urgent) 651: one player's show/hide of a world object no quest touches could apply to everyone | fartoggleown.test.ts, "finding 651: a far disable ..." | `____` |
| **OT3-1915** (urgent) 652: a trade's shortfall report could cost the honest side its goods | handinedges.test.ts, "the trade goes through in the moment of the hand-in" (a "short" report over the wire); s2033 judges it in the game too: PASS on 65b8c54f, 12-24 (`n0pet-on.out` 88) | `____` |
| **OT3-2001** (urgent) 655: a container's first contents were accepted for objects that are not containers | seednotcontainer.test.ts, "finding 655: a door ..." | `____` |
| **OT3-2002** (urgent) 656: right after a login a container's first contents were taken from the client | seednotcontainer.test.ts, "finding 656: a first open right after a login ..." | `____` |
