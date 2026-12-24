# The fixes of 23 December and what proves each (written 2026-12-23, 08:50 UTC)

For each fault mended in the morning of 12-23 that a player can notice: the line of a running game that would show it if the mend did not work. It stands beside
[TICKETS-TO-RUNS.md](TICKETS-TO-RUNS.md), which does the same for the older tickets, by number and not by reading. The rules for a result are those of
[GATE-EVIDENCE-V2.md](GATE-EVIDENCE-V2.md): **no log line, no result.**

- **Part 1 and 2** were read one by one (commits up to 0d1346451). **Part 3** was made by a script and not read.
- `____` is a place for a result: build, file, line. What the nights of 12-23 and 12-24 played stands in the rows; nothing has been played on the release head yet.
- The runs of 12-23 play the noon build. They find faults; for the release head the PASS has to come from its own list.
- A line in a scenario is written as `VERDICT <finding>` in the log.

## 1. A line in a run watches it

| Finding | Severity | Line | When | Result |
|---|---|---|---|---|
| 1923 life and magicka at a login | high | s2085 VERDICT 1121, 1126 | night of 12-23 | PASS on 65b8c54f (12-24 04:57 UTC, WebGPU, classes on, message compression off, `rc-65b8c54f/n0bars-on.out` lines 157 and 162); fatigue at a login is in no verdict (34 points less there); the release head ____ |
| 1955 the place of Hroldar beside a friend | medium | s2123 VERDICT 1273 (failed on 60271e3a) | night | VERDICT 1273 PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 187); the release head ____ |
| 1970 the dancers of Suran | medium | s2571 VERDICT 7 and 2 | night | ____ |
| 1474 an order before the copy is there | high | s2065, the walk for A; s184; s2156 | night | **PASS on 65b8c54f, by the logs of three runs** (12-24 06:18 to 06:35 UTC, plus 2213 and 1062; WebGPU, classes on). The first order makes the copy, so it always comes first; each time he set out. Uryn for A: the copy at 06:20:09.5, the order carried out 0.6 s later, 35 s of walking (`rc-65b8c54f/n0uryn-on-server.log`). Fargoth in s2156: the copy at 06:34:53.0, the order 0.6 s later (`n0walk-on-s2156-server.log`). s184 PASS: tree, wall and shore after 7, 16 and 32 s (`n0walk-on.out` line 71). No verdict line of its own. The release head ____ |
| 1360, 1361 one Fargoth for everybody; he stopped halfway | high | s2156 VERDICT 1360 and 1361 | 12-24 14:32 | **red on 65b8c54f** (12-24 06:33 UTC, `rc-65b8c54f/n0walk-on.out` lines 134 and 135), **PASS on it with the second mend, 63f55d636, laid over it** (06:54 UTC, WebGPU, classes on, 246.6 s, `n0watch-on.out` lines 132 and 133, no order dropped in `n0watch-on-server.log`); the release head ____ |
| 1475 a walk over before it was walked | high | s2065 VERDICT 1475 (new; the scenario passed the fault on 60271e3a) | night | **PASS on 65b8c54f** (12-24 09:41 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n6uryn-on.out` line 103). Before that NOT JUDGED (65b8c54f, 12-24 06:18 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0uryn-on.out`). Uryn stood still for B because the leader, for whom he was gone since CO_6 70, was in the mine too; that is finding 2270. The leader now stays outside (16ea4d420). For 2270 itself: Uryn goes on ten minutes after his last order at the latest (`urynwalk2270.test.ts`, c46ae5a54), by server test, not seen in a game; the release head ____ |
| 1900, 1901, 1902 sounds and weapons at a loading screen | 1901 high | s2209 | night | ____ |
| 1904 a line lost beside a fight | high | s2209; the half where the simulator goes before the line does is not played | night | ____ |
| 1915 a held line is no teleport | medium | s2217 VERDICT 1915 | night | PASS on 65b8c54f (12-23, WebGPU, classes on, `rc-65b8c54f/n0line-on.out` line 68); the release head ____ |
| 1924 spent magicka came back | medium | s2217, its last part (7b696413f) | night | PASS on 65b8c54f (12-23, WebGPU, classes on, `rc-65b8c54f/n0line-on.out` line 69); the release head ____ |
| 1918 the word on your blow at the wrong body | high | s1313 VERDICT 1918, good line and bad line (ecd23b96a) | night | ____ |
| 1927 a full blow without strength | high | s1313, its last part (ecd23b96a) | night | ____ |
| 2001 what a script said died with the simulator | medium | s2218 VERDICT 2001 | night | **not judged:** the line says FAIL (65b8c54f, 12-24 06:40 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0again-on.out` line 66), but the scenario miscounted: he passed the wall while it was only looking on. Three of four parts were right (lines 60, 62, 65): sent on after the simulator's restart, from where he was, one order for one restart. By the server's log his script came to its end (the stump filled 06:43:04, the last order 06:43:55, `n0again-on-server.log`). At the restart he jumps back about 1,550 units. The count is mended (f1e2be9f8); the release head ____ |
| 1476 a restart of the server while somebody is on the way | high | s2220 VERDICT 1476 | 12-25, `rc-final-gap.txt` | **not judged:** the line says FAIL (65b8c54f, 12-24 06:47 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0again2-on.out`), by the same miscount as s2218. The other parts were right: the server knows of his walk, sends him on once, from where he was. By the server's log the stump was filled 06:50:04. The count is mended (f1e2be9f8); the release head ____ |
| 1560 the friend whose page reloads | high | s2123 VERDICT 1560 (new) | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 188); the release head ____ |
| 1561 the step the closed page had taken | medium | s2123 VERDICT 1561 (new) | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 189); the release head ____ |
| 1562 the first one back after a restart went on alone | high | s2123 VERDICT 1562 (new, last) | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 190), with B as the leader; the release head ____ |
| 1851 a friend's mistake was mine too | high | s2123 VERDICT 1851 (new), one of 13 stages | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 193); the release head ____ |
| 1853 either of two people dead | medium | s2123 VERDICT 1853 (new), one of 4 endings | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 194); the release head ____ |
| 1854 the other boss's guards | medium | s2123 VERDICT 1854 (new), one of 2 stages | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 195); the release head ____ |
| 1620 paid with the friend and again for one's own | low | s2123 VERDICT 1620 (new); the friend's own hand-in is not played | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 192); the release head ____ |
| 1890 told as gained before it was taken | high | s2022 VERDICT 1890 (new) | night | **red on 65b8c54f** (12-24 08:15 UTC, WebGPU, classes on, `rc-65b8c54f/n0basket-on.out` line 135): the first of eight things was told as gained before it was taken; January (OT3-2932) |
| 1773, 1775 a lost graphics card in Firefox | 1773 high | s2216, in Firefox | 12-23, about 15:10 | PASS on 65b8c54f (12-24 03:35 UTC, plus 2213 and 1062; Firefox, WebGPU, classes on, `rc-65b8c54f/firefox-lostcard.out` lines 70 and 71): two losses made by the scenario; the first came back on WebGPU, the second on WebGL2; the release head ____ |
| OT3-3074 the figure in the inventory window, WebGPU | not set | s1011 VERDICT 3074 (a SKIP the last time) | 12-23, about 13:30 | VERDICT 3074 PASS on 65b8c54f (12-23 16:07 UTC, `rc-65b8c54f/menus.out` line 128): the figure fills 21.8 % of its box on WebGL2, 21.7 % on WebGPU. The scenario as a whole was red there, for OT3-3276 only (mended on the tip, not in that build); the release head ____ |
| 1329 the page's notice while the game stands still | low | s866; shows only that the notice still comes | night, last | PASS on 65b8c54f (12-24 08:48 UTC, WebGPU, classes on, `rc-65b8c54f/n9rest.out` line 65): the notice comes. That the page costs less is not shown by it; the release head ____ |
| 1832 "Back to sign-in" did not sign out | high | s448 VERDICT 1832 (new) | night | VERDICT 1832 PASS on 65b8c54f in another scenario (s2147, 12-23, WebGPU, classes on, `rc-65b8c54f/n0film2-on.out` line 112); s448 played 12-24 08:35 and did not judge it: its own gateway had no owner, so /play led to the dashboard; scenario mended (6fe6dd8cf); played again 12-24 11:07 with the old file, so not judged; the release head ____ |
| 1837 the key outlived the sign-out | medium | s448 VERDICT 1837 (new) | night | PASS on 65b8c54f (12-24 08:35, WebGPU, classes on, `rc-65b8c54f/n0shared-on.out` line 73; the run is red as a whole for 1832's scenario fault); the release head ____ |
| 2070 a newcomer who came back was thrown into the game | high | s448 VERDICT 2070 (new); an account whose characters were deleted stands for the newcomer | night | PASS on 65b8c54f (12-24 08:35, WebGPU, classes on, `rc-65b8c54f/n0shared-on.out` line 74; the run is red as a whole for 1832's scenario fault); the release head ____ |
| 1472 an enemy drawn off by a stranger | high | s2177 VERDICT 1472 (new), a netch bull | night | ____ |
| 1856 moved onto the writer's other road | high | s2123 VERDICT 1856 (new), one of 40 quests | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 196); the release head ____ |
| 1857 the friend's lie about Ranis | medium | s2123 VERDICT 1857 (new) | night | PASS on 65b8c54f (12-24 05:50 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0beside-on.out` line 197); the release head ____ |
| 1786 an enemy's magic taken off twice | high | s2085 VERDICT 1786 (new): Absorb Magicka in a duel. The death on the page alone is not covered | night | PASS on 65b8c54f (12-24 04:57 UTC, WebGPU, classes on, `rc-65b8c54f/n0bars-on.out` line 166); the release head ____ |
| 1990 a moved NPC would not talk for a moment | high | s1102 VERDICT 1990 (new). The old fault lasted about a second, so a PASS is weaker than a FAIL | night, first to go | PASS on 65b8c54f (12-24 08:27, WebGPU, classes on, `rc-65b8c54f/n0mehra-on.out` line 75); the release head ____ |
| 2213 the simulator stood still for up to 67 s | high | no scenario; the server's log of every run on the final lists, the gates and the matrix is searched: "sim stood still in one frame", and the longest `[mp] sim frame` (the first report after a start counts from 10 s only). A moment in which the server stood still too was the whole machine, and is listed apart | every run | with the mend 0.32 to 0.55 s in six runs on 65b8c54f, 2 of them with 100 bots; two other runs of that night show 3.2 and 4.4 s in which the whole machine paused, cause unknown (`n0copy2-on`, `n0rows-on`) (the table is on [its page](sp-with-friends/2213-the-simulator-stood-still-for-a-minute.md)); the release head ____ |
| 1062 the companion stood still behind the door | high | s2232 VERDICT 1062; bm_smugglers in the class matrix | 12-25 | red without the mend on 65b8c54f (`rc-65b8c54f/n0copy3-on.out` line 213). PASS on 65b8c54f (12-24 03:22 UTC, with the mend, WebGPU, classes on, `rc-65b8c54f/n0copym1-on.out` line 124): six of six doors of the bad kind right. bm_smugglers alone with it: through three times of three (`n0smug4-on.out` to `n0smug6-on.out`). One player, one companion; the character's health was raised; the release head ____ |
| 2461 Rolf's second walk went over the edge | high | s2066, whole | 12-24, before the gate | PASS on 65b8c54f (12-24 05:33 UTC, with the mend laid over it, first try, 284.4 s, WebGPU, classes on, `rc-65b8c54f/n4walks6-on.out` line 190). The run before it was red by faults of the scenario. On the release head 36aaf16f6 (12-24 16:01 UTC) s2066 was red by the scenario, but the second walk was taken over the edge (`z0ristaag-on-server.log` 898); the whole scenario ____ |
| 2380 the house was gone when the owner had gone in | high | s2233 VERDICT 2380: the leader is indoors, and for 15 s the wall and the street door stand for the friend in the yard | 12-25 about 11:40, `rc-final-named.txt` | red on 65b8c54f, which has no mend (the control, `rc-65b8c54f/n0roof-on.out` line 129); the release head ____ |
| 2381 the tower went from under the friend | high | s2233 VERDICT 2381: the owner signs out, the fall from the vanished roof costs nothing, a later fall costs what the measured one did | the same run | red on 65b8c54f (the control, line 130: 36 health, the measured fall 28); the release head ____ |
| 2382 the hireling paid for the roof | medium | s2233 VERDICT 2382: the companion on that roof keeps the health he had; NOT JUDGED when he was not up there | the same run | red on 65b8c54f (the control, line 131: 19 of 185); the release head ____ |
| 1061 the guards had killed some of the machines already | high | tr_mhattack in the class matrix **and** a fabricant killed by a guard before stage 30 in the server's log. Without that line: "played, the case itself did not come up", and the server test (`plazafight1061.test.ts`, OT3-3437) stays the proof | 12-24 about 20:00, solo matrix | **played, the case itself did not come up** (12-24 04:52 UTC, 65b8c54f with the new tables, WebGPU, classes on, `rc-65b8c54f/n0rows-on.out` line 138: tr_mhattack went through to 110); the release head ____ |

## 2. No run would notice

| Finding | Severity | What there is instead | The cheapest line |
|---|---|---|---|
| 1875, 1877 (1876 medium) a crowd's packs, the simulator behind | high from 100 players | server tests; the server logs of the three crowd runs on 65b8c54f (night of 12-23, real simulator: `soak-peerperf/B-new/01_spread30`, `soak-xmas/s200-on/01_s200`, `soak-xmas/s200-off/01_s200`) hold no sign of them: no close code 1009, no warning of a pack near the limit or of a simulator behind. That shows that it did not happen with up to 200 bots, not that the limit was reached and held | none in a browser |
| 1471 a body over the border | medium | server test | s2177, 30 s |
| 1785 a blow told at a handover | medium | Lua runner; s1885 judges the double blow only (1784: PASS on 65b8c54f, 12-24 07:10 UTC, `rc-65b8c54f/n0twice-on.out` line 72) | s2032, a few seconds |
| 1903, 1916 sounds and arms at a restart of the simulator | low, medium | Lua runner | s2209, 2 min |
| 1884, 1885, 2000 a trip with a friend whose line drops | medium | server tests | s1565, 2 min; on no list |
| 1758, 1759 marks against honest players | medium | server tests; the server logs of the class matrix on 65b8c54f (12-23, 48 quests alone, classes on) are searched. 1758: no mark. **1759: two marks in one quest**, `follow_claim` for the white guar of MS_WhiteGuar (`rc-65b8c54f/matrix-on-rest-server.log`, 22:50:39 and 22:50:51 UTC). The step was written all the same, and nobody was quarantined; the horker's quest was played without a mark. **Again two** for the same guar with finding 2213 mended (`rc-65b8c54f/p2213matrix-on-server.log`, 12-24, 01:00:17 and 01:00:29 UTC, 65b8c54f plus 2213, longest simulator frame 0.41 s), so a slow simulator is not the cause; no script order for the guar is in either log, and whether it leads the way was not seen (the runner is placed at each spot and set 60 itself); the quest can be finished without it; 1758: no mark again. **A third time, and with a consequence** (`rc-65b8c54f/n6people-on-server.log`, 12-24, 06:05:31 UTC, s2035): the slave of finding 709, bought by the runner in a real conversation; the order was refused and he stayed behind | none needed |
| 1852 a duel's death seen by the friend | medium | table test | s475, 1 min; on no list |
| 1619 the netch of Sheogorath | medium | server test | s1264, 1 min; on no list |
| 1618 Malacath's word as the page closes | low to medium | server test | s1263, 1.5 min; on no list |
| 1860, 1861 invisibility at a door; a companion's shared pack | medium, low | Lua runner, server test | s2157, s1337 |
| 1898 a ring's creature after a login | medium | Lua runner | s1335, 2 min |
| 1798 two invitations that cross | low | server test | s437, no extra time |
| 1917 people who step back | medium | s2166 prints a number and judges nothing | the number of an older build first |
| 1947, 1948 layout of narrow pages | low | measured by hand in Chromium | s2208, 20 s |
| 1931 fetching ahead while the name is typed | medium | page test | none found |
| 1473, 1774, 1799, 1905, 1925 | medium or low | server or Lua tests | none found |

### Lines written on 12-23 after 09:00 for four that had none (not played)

| Finding | Severity | Line | What it does not show |
|---|---|---|---|
| 1563 the lead after a restart | low to medium | s2123 VERDICT 1563, in the part of 1562: B leads, the server restarts, B stays away for 128 s after A's return. About 100 s longer | a crash (1564), more than two friends |
| 1972 who swims after you | medium | s2210 VERDICT 1972: Flaenia in the river, how long ago she was where the page draws her. **Not judged** on 65b8c54f (12-24 08:24, `rc-65b8c54f/n0hatch-on.out` line 66): nor at 10:27 (`rc-65b8c54f/n6hatch-on.out` line 116): the scenario's question to the page was a syntax error, so it waited in vain while she swam beside A; mended in a1105c69b. At 10:39 (`rc-65b8c54f/n6swim-on.out` line 68) not judged again: 7 usable looks of 10, so it stays with its tests. In all three runs 1880 PASS and 1881 not judged: first the locked hatch, then a wrong limit; the simulator's log of the second shows her carried down with A | the change of stroke (Athletics below 25 only; it is logged). The line between good and bad is from the model of slowview.lua |
| 1929 a party back in the middle of a walk | medium | s1630 VERDICT 1929: both leave, the leader is back first, then the friend; about 4 min | the friend back first: that order passes without the fix where they set out |
| 2060 crouched on a line that stands still | high | s2132 VERDICT 2060: 3.5 s of silence in front of a hostile, who must come only when B stands up; about 90 s. **PASS on 65b8c54f** (12-24 06:14 UTC, plus 2213 and 1062; WebGPU, classes on, `rc-65b8c54f/n0crouch-on.out` lines 73 and 76): 90 messages held for 3,500 ms, she noticed nothing and came as soon as B stood up. The run as a whole was red, for the extra health the scenario gives A. Still to come on the release head | a guard, a page that stands still by itself |
| 2104, 2105 a companion at the first door, and in a private fight | high | s1983 for the hired sword alone; s2222 (for the final build, 17 min) for a quest's escort and the hired sword, alone and in a party, 22 points: door, guild guide, Recall, Almsivi Intervention, told to wait, relog, fight | strider and boat (the guide is the same window), more than two players |
| 2109 the game's clock during a movie | low | s2134 VERDICT 2109: the clock of the game before and after a movie of 12 s or more. No time added. Needs an engine with OT3-3210. **PASS on 65b8c54f** (12-23 20:26 UTC, first try, WebGPU, classes on, `rc-65b8c54f/n0movie-on.out` lines 66 to 72): 2.9 s of the game in 15.0 s, 12.9 s of them a movie. Still to come on the release head | the magicka and the flames, which follow the clock |
| 2107 the rest of the frame over a movie | medium | none for the fault itself. That the new way of starting a movie broke nothing: s2134 (a movie of a script plays and Escape ends it: **PASS on 65b8c54f**, `rc-65b8c54f/n0movie-on.out`) and s2147 VERDICT 582 (the opening movie of a new player plays and Escape ends it: **PASS on 65b8c54f**, `rc-65b8c54f/n0film-on.out` line 101) and s2221 (the opening movie plays to its end and the world comes: **seen on 65b8c54f** plus 2213 and 1062, with the page of 5d8cb57f2, `rc-65b8c54f/n00packon.out` line 58: the film from 48.9 to 107 s, joined at 107.8 s), all on an engine with OT3-3208 | the loading screen before `bm_wereend`, the sounds held back: the files are not there |
| 2108 Options, Lights, Reset | low | none; two clicks by hand | |
| 2111 the answer to a question given elsewhere | medium | s2225 VERDICT 2111 (final build, 5 min by estimate). Needs an engine with OT3-3235. **PASS on 65b8c54f** (12-23, first try, 65.1 s, WebGPU, classes on, `rc-65b8c54f/n0answer-on.out` line 61). Still to come on the release head | the wolf door, the cave-ins and the others: the same rule, not played |
| 2142 somebody else speaks up over a talk or a trade | medium | none. By hand: trade with somebody while a person you lead arrives | that the talk's results hold on the server |
| 2143 taken away in the middle of a speech | medium | none. By hand: type `/stuck` during Almalexia's speech | |

**1928 (an escort begun on the live build): only with a real character after the release.** No run can play it: a character of a run is new, and the fault is in a record
that the live build wrote. What there is: `escortold1928.test.ts`. After the opening, look for `phase.escort_unkept` in the server's log and for
`phase.escort_resumed` of the same NPC after it: somebody like that has their companion back.

A player sees nothing of 2021, 1328, 1330, 1540, 1815, 1816, 1817, 1921 and the guard on the timers of 1557 and 1634: their tests are the evidence.

## 3. Mended after that (0d1346451 to c2b9b9696), by number only

A search found these scenarios for them; nobody has read whether they judge the very fault.

| Finding | Scenario |
|---|---|
| 1844 a body full again after two weeks | s1989 VERDICT 1844, on a list for the night |
| 1930 the first visit waited for what it did not need | s2221 VERDICT 1930. **FAIL on 65b8c54f5** (WebGPU, 25 Mbit/s, 12-23 16:19 UTC, `rc-65b8c54f/startbytes.log`). New character: the world after 79.4 s, 120.3 with whole pieces. Returning: 97.3 against 102.3, a fault of 2074, mended since (48 MB). The limits changed after that run: time to the world, and stops after it. **PASS with the asset pack, as the release ships it** (engine of 65b8c54f, simulator with 2213 and 1062, the page of 5d8cb57f2 laid over it: its `streamfs.js` is the one on the release branch now; WebGPU, classes on, 25 Mbit/s, 12-24 04:05 UTC, `rc-65b8c54f/n00packon.out` line 86). New character: first picture 48.9 s against 109 with whole pieces, world 69 against 129.2, no waiting. Returning: 47.4 against 81.6 and 79.3 against 107.4; 4 s of waiting behind the loading screen (longest 0.8), none in the world. From joining to the world the returning character still needs longer than with whole pieces (31 s against 25), but joins 34 s sooner. One run each. **FAIL without the pack** (same build, 03:54 UTC, `n00packoff.out` line 139): the opening film of a new character stops twice for 0.8 s, nobody is in the world yet; world after 71.3 and 83.6 s. Known, after Christmas (OT3-3036) |

Placed by the coordinator (12-23), not read by me against the finding:

| Finding | What is to show it |
|---|---|
| 2057 a creature through a door, unseen by the friend | s1982, which says in its log when 2057 was not tested. **PASS on 65b8c54f** (12-24 05:53 UTC, plus 2213 and 1062; WebGPU, classes on, message compression off, 169.3 s, `rc-65b8c54f/n0door-on.out` line 112), and no such word in the log. The same line for 749: the rat came with its caster. One placed rat under a spell; an enemy in pursuit and a companion were not played. The release head ____ |
| 1932 the fetching ahead stopped for good | s2221; the old fault came in about every other run, so one good run is weak |
| 1648 the liches and other groups given to the leader alone | the rats (EB_Pest) in the matrix run for two friends |
| 1879 (with many players) | the crowd run of 12-23 |
| 1818, 1819, 2035, 2036 the deploy | the dry run of the deploy on 12-24 |

The search found **no** line for these:

- **high:** none any more; 1928 has no run by its nature (section 2)
- **medium or low:** 1787, 1788, 1846, 1847, 1855, 1895, 1949, 1971, 1980, 2022 to 2025, 2037, 2045 to 2049, 2058, 2059, 2061, 2470 (then filed as 1926)
