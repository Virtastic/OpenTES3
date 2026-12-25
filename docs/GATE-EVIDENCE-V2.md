# OpenTES3 (v2): module gate evidence

## The goal A to F on the Christmas release head (page prepared 2026-12-23, results since 12-24, 12:36 UTC)

`docs/GOAL-V2.md` is done when A to F all hold on **one** release head. This section is the form for that. Written on
2026-12-23 before the head existed, from the plan, the scripts and every verdict line in `~/opentes3-work/logs`.
`____` is a place for a result: **where it stands, the line is unproven.**

**Rules for filling it in**

- A result counts only from images baked from the release commit. The night of 12-23 plays the noon build: it finds faults,
  it proves nothing here. The column "seen before" is history, never a result.
- No log line, no result: write "unproven". A FLAKY pass, a SKIP and a run on a loaded machine are not a pass.
- Give file and line number, as in the older sections. A fix after a run empties the slots of every run it can touch.
- The release ships WebGPU and script classes ON. Each run must say so in its own log: `==> renderer: WebGPU ...` and
  `scriptClasses = true` (harness), `script classes: ON` (crowd).
- **A unit test alone does not close what a player can see:** that stays "unproven" until a run on this head shows it (the coordinator, 12-23).
- One class is different, **"proven on the server"**: a fault that only a forged or an untimely message can cause. A test that sends that very message to the
  real server, green on the release commit, proves it. In it: findings 650, 651, 652, 655, 656 (OT3-1913, 1914, 1915, 2001, 2002) and 361 (OT3-1772: only an
  old page or a broken message brings it about); the tests are named in [TICKETS-TO-RUNS.md](TICKETS-TO-RUNS.md), section 7.
- The goal is not shortened: a point that is not met by the 25th stays open here, and the maintainer is told so.
- The numbers in C and E were proposed by the coordinating agent; the maintainer has not confirmed them.

- **The asset pack** (`openmw-web-assets.bsa`, 3,314 files, 3,199 of them models; the live site serves it, [2134](sp-with-friends/2134-a-start-without-the-asset-pack.md)).
  **Every harness run from a pinned worktree between 2026-11-16 and 2026-12-23, about 16:25 UTC, played without it**, so with other models than the players see: all gate runs, sweeps
  and measurements below, among them those on `8093645c` (hotfix 13), `fa9f1157`, `60271e3a` and `65b8c54f`. Until then the recipe linked only `play/mwdata`
  (`58ca8bfcb`). Seen directly: `rc-next` (the last three heads) got the pack only then and `hf13b` (`8093645c`) has none; the server logs of `88b3e8a1` and of `fa9f1157`
  say `[assets] pack unavailable`. For the older heads, whose worktrees are gone, it follows from the recipe. What these runs prove about quests and the server is not touched; what
  they measured of frame time, draws, memory, loading and pictures holds for a client without the pack. From now on the log says `==> asset pack: ON` or `OFF`, and a run
  without the pack does not start unless `HARNESS_PACK=off` says so.

| The head | |
|---|---|
| **Release commit since 12-25 05:10 UTC** | **`98b03052f`** (candidate until its suite is through). Against `583dfd775` and `6fdbbb6f9` only the scenario s2242, tests and docs differ: not one line of server or engine, so what is green on `6fdbbb6f9` stands. `6fdbbb6f9` is `c67dfdd5e` and one server mend more, OT3-3528, a talk over the edge of a cell. Same engine image and hash |
| Release commit 04:01 to 04:42 UTC | **`c67dfdd5e`**, with the same engine image and hash, `morrowind:h58edf8bd`, **`be12f705c669`**: nothing of the engine or of the pages' Lua changed (read in the diff). The server differs from `58edf8bd4` by three commits: log lines for "an NPC has arrived" (`67c507092`), the login rule for the Ristaag (`8f1327b13`, OT3-3506), and a page that is not told its own script numbers again (`c67dfdd5e`, OT3-3047). The harness builds the server from the checked-out folder, so the simulator image stays; the production image has to be built from this head. The maintainer's decision, "Yes fix it", passed on by the coordinator about 03:44 UTC: both faults of the Ristaag are mended before the release |
| Release commit 12-25 01:36 to 04:01 UTC | **`58edf8bd4`**, engine image `morrowind:h58edf8bd`, engine hash **`be12f705c669`** (baked 01:36:06 to 01:44:48, `bake-engine-h58edf8bd.log`). In the game it differs from `819c85c6c` by one call in `wasm-build/webgpu/wg_gllink.hpp` and its include (OT3-3505, the crash below); the rest is s1010, tests and docs (read in the diff). Read by the second reader: no harm found; the host test passes with it (106 checks, address checker on) and fails without it (3 of 105). Build tree before the bake, 01:36:06: 9943 files, 0 not right (`bake2.out`). Server and simulator are still those of `2a19fb31d` |
| Release commit from 00:36 to 01:36 UTC | `819c85c6c`. In the game it differs from `2a19fb31d` by one place, five lines in `openmw/components/fx/types.hpp` (`cbd7cd998`, OT3-3503): a brightness value that is already set is not stored again. Before, the page set these values every frame and each time a small piece of memory stayed for good (6 to 13 MB a minute by the commit; live has it too). Read by the second reader: no harm found. The rest is tests, s2069's scenario and docs (read in the diff). Engine image `morrowind:hcbd7cd99`, engine hash `22f0b0387992` (`bake-engine-hcbd7cd99.log` 5129), baked from `cbd7cd998`; between it and the head only s2069's scenario and its test differ. Server and simulator image `openmw-mp:h819c85c6` is that of `2a19fb31d` under a new name (same image id), so its simulator lacks the five lines; the production one will have them. The code that sets the values every frame is compiled for the browser only (`postprocessor.cpp` 555), so nothing changes for the simulator, by reading. The build tree was not checked before this bake but one minute after it, 00:37: 9943 files, 0 not right against `819c85c6c`; against `cbd7cd998` only s2069's scenario and its test differ, which came later (`treecheck-rc-final3-819c85c6.txt`, `treecheck-rc-final3-cbd7cd99.txt`). That speaks for the files as they lay there then, not for what the compiler read at 00:26. The inputs git does not hold, 00:38: `fsroot`, `server/node_modules` and `play/mwdata`, 8191 files read through the cache and past it, 0 not right, none new or gone against the sums of 12-24 12:06 (`inputcheck-rc-final3-0038.txt`). Not in that run: the libraries (`deps/wasm64`), which the engine takes from the image `openmw-builder64:1`, unchanged since 4 December; and the 3309 translated WebGPU shaders (`wasm-build/webgpu/wgsl/out`), which neither check covers by itself. The second reader read those, 00:38: both ways the same, 0 not right, and against a separate translation of `65b8c54f` 3301 of 3309 files are byte for byte the same; the rest are three shaders that were changed since (`cbf15647a`), under new names, and the two lists of contents. Both checks, with the shader folder named, belong before the production build |
| Release commit from 12-24 23:44 to 12-25 00:36 UTC | `2a19fb31d`: `4dbd5fc74` with the third mend of 2211 (`4460f381d`, 5 lines in `server/src/phase/escort.ts`, the same lines as `6377b732e`, which the second reader read), scenario and test files and docs; nothing else in the game differs (read in the diff). The maintainer's yes of 22:24 was to the mend of 2211, before this third part was written; to take it in was the coordinator's decision. Server image `openmw-mp:h2a19fb31`, engine image unchanged (`final-night4-2a19fb31.out` 3) |
| Release commit from 22:24 to 23:44 UTC | `4dbd5fc74`, with the maintainer's yes to the mend of 2211 (passed on by the coordinator). In the game it differs from `36aaf16f6` by one file, `server/src/core/worldstate.ts` (`83a5c0e84`, `cffa04587`; read in the diff); the engine image is the same, the server image `openmw-mp:h4dbd5fc7` is a new one: `____` |
| Release commit until then | `36aaf16f6` (12-24 15:28 UTC). It is `cafd3f71b` (15:12 UTC) with three more names in one list of the server (2467), that is `e3469d9bd` (13:14 UTC) with the server mends of 2467 and 2468, and that is `109ab2100` (12:29 UTC) with those of 2465 and 2466; the rest is scenarios, tests and docs |
| Test images, engine hash (`TEST_HOOKS=1`; A to E run on these) | engine `25e4da2b500a` (`morrowind:h109ab210`, not built again), server and simulator `openmw-mp:h36aaf16f` (15:28 UTC, `bake-peer-h36aaf16f-triage.log`); before that `openmw-mp:hcafd3f71` (15:12 UTC), `openmw-mp:he3469d9b` (13:14 UTC, `build2-e3469d9b.out`) and `openmw-mp:h109ab210` (12:29 UTC, `final-build-109ab210.out`) |
| Settings in force in every run that counts (read them in its log) | WebGPU, script classes ON, asset pack ON; message compression off (`[limits] compressMessages = false`), 30 people shown (`maxVisiblePlayers = 30`), contact shadows and ambient occlusion off (`[fx] off = ["contact", "ssao"]`). A run without them is "not as shipped" and says so. Until 12-24 13:31 UTC: in every run |
| Build tree and inputs read before the bake (the laptop has bad memory): every tracked file against git (`treecheck.sh`), the inputs git does not hold (`inputcheck.sh`) | tree, 12-24 12:16 UTC, right before the bake: 9916 files read against `109ab2100`, 0 not right. Inputs, 12:06 UTC, same folder, untouched since: 25030 files read through the cache and past it, no difference; 4 differ from the morning's list, all four changed by commits (`cbf15647a`: three shaders, `d41c7b6e5`: `local.lua`). Memory scan 11:54 to 12:05 UTC: 40 GB, 100 passes, 0 wrong words. For the second build: 9922 files, 0 not right. **For the head, 12-24 15:28 UTC: 9931 files read against `36aaf16f6`, 0 not right**; the image check passed, and against `cafd3f71b` 2 of 539 server files differ (`server.mjs`, `testhost.mjs`). Figures as the coordinator reported them |
| Production images, engine hash (`TEST_HOOKS=0`; F, and what goes live) | `____`: another build of the same commit, so another hash |
| Server suite and Lua runner on the commit | **on the production commit, 12-25; this one counts for the go/no-go: `40fbfa0f6`, 10,743 pass, 0 fail, 248 skipped, 1 marked `todo` (2168), `tsc` 0, Lua 7,175 and 0, the rehearsal by itself 23 of 23, ended 09:12:52 UTC (line 7 above).** On `cafd3f71b`, 12-24 15:12 to 16:19 UTC: 10,936 tests, 10,685 pass, **1 fail**, 248 skipped (205 of them printouts on request), 2 marked `todo` (`suite-cafd3f71b.run`). The one is `questevening1849.test.ts`, twenty strangers one after another: the sixteenth reached for the body of Brerama Selas just as he was put back on his feet for that player's quest, and the take was refused (`suite-cafd3f71b-1849.out` 23888; he rises at 15:36:01.245 and stands at 15:36:06.304). By the log a matter of the moment: he stands there alive instead. Alone on `36aaf16f6` the same test passed (15:47 UTC, `again-questevening1849.out`). The head differs from it by the three names of 2467, and for those a second reader's run on f27b6cef2 gave 41 passed, 0 failed, `movedpeople2467.test.ts` 6 of 6 with the retail tables, `tsc` clean (as the coordinator reported it). On `36aaf16f6` itself, 16:07 to 16:11 UTC: upgrade rehearsal, old tabs and the tests of the mends, 88 pass, 0 fail, 0 skipped (`rehearsal-36aaf16f6.out`). On `e3469d9bd`, 12-24 13:14 to 14:23 UTC: 10,914 tests, 10,664 pass, 0 fail, 248 skipped (205 of them printouts on request), 2 marked `todo`. One of the two is red and stays red: `refuseddrop2168.test.ts`, the known fault 2168, which waits for January (OT3-3293). Upgrade rehearsal and old tabs 23 pass, 0 fail. Lua runner 7,171 passed, 0 failed; `tsc` clean. All in `suite-e3469d9bd.run` |

**The nine lines for the deploy.** The coordinator deploys only if every line is green; the conditions are the coordinator's, 12-24, 18:42 UTC. A line is filled only from a log that the writer of this page has opened, never
from a message. **Not judged, skipped, dropped from the list and passed on the retry are not green. A line that is unclear is not green.** One line not green: no deploy.
**New head `819c85c6c`, engine `22f0b0387992`, 12-25 00:36 UTC: lines 1, 2, 3 and 5 begin again.** By reading, these runs with the older engine still speak for it, because they judge quests, the server or the pipelines and not brightness or memory: s2167, s2234, s2156, s2239, s2172, s432, s2240, s1102, s1885, s2059, s2031, all of s2235 (2205, 2211, 2320) and the pipelines in four settings.
To be played on the new engine: ten minutes of the tour, s1010, s2061, s2062, s2063, s2057, s2066, s2233, s2237, s2238, the gate twice with s170 and s241 (once, since 04:05 UTC: line 1), s128 and o128, line 5's four, the rest of the list, Firefox, WebGL2, the matrix, and s2069's whole hour, which must be green before the deploy.
**s2069 measures one thing differently since `4a0312ee9`, written before the run:** at every time home, first and last alike, the browser collects its garbage after the usual readings, and the JS heap read behind that is the one judged; the reading without it is printed beside it. Why: it swung between 157 and 339 MB with the browser's own collections. The limits are the same. The peak may come out lower than in a player's tab, because an hour's garbage no longer piles up.
**s1010 (post-processing, WebGL2 beside WebGPU) has no PASS in any log so far.** Its last two real runs (3 December, `sweep-bada13b8-webgpu-lane1.log`) had 11 of 12 pairs right; red both times was `msaa-msaa-bloom-inland` (ssim 0.7734 and 0.7795, limit 0.80). The mend of that (`c15bc2b0f`, OT3-1601) came after them and is in the head. Fixed before tonight's run: red in that pair alone is a FAIL that puts OT3-1601's mend in question, not the memory mend, and does not hold the night; any other red holds it.
**Ten minutes of the tour on `22f0b0387992`, 12-25 00:56 to 01:09: the leak is gone.** The pieces of memory that rose by 13,543 a minute on live and by 20,584 on the engine before stood at 24, 24, 24, 24 at the four times home, the engine's memory at 653 MB from first to last (`final-night4-819c85c6.out` 6 to 8). This is not the hour of s2069.
**s1010 on the same engine, 01:09 to 01:23: FAIL, and the night holds** (`rc-819c85c6/k1010-on.out` 146 to 157).
(a) **The WebGPU game crashed** when `adjustments` was switched on again (01:15:16, "memory access out of bounds"; the picture is the page "The game engine crashed"). By reading, the game's fault, since `7682a73c1` (OT3-2219, 22 December; not on live, by the coordinator): a program that is no longer linked in the hidden WebGL context (`wg_gllink.hpp`) does not reach the counter that tells the bridge its remembered places are old, because that counter was put in before (`night/s1010-crash-client.log` 179 and 243); the bridge then writes into memory already given back (`wg_leaf.hpp`, `applyThrough`). A player can reach it wherever effects are switched while playing. The mend is being written. **The crash came again on the same engine** in the short form of 40 switches, at the 11th (`rc-819c85c6/k1010before-on.log` 47), after a memory scan the coordinator reports as clean; so it is not the laptop. Mended in `58edf8bd4`; **On the mended engine `be12f705c669`, 01:45 to 01:51: PASS, 40 of 40 switches**, with bloom in between 10 times and the window resized 8 times, no trap, 0 WebGPU errors (`rc-58edf8bd/k1010t-on.out` 64 to 67). Before the mend the game fell at the first switch once and at the 11th once.
(b) Bloom "NOT LIT", -0.86 on both renderers, limit +1.5: the scenario's. Since `6e1aae74f` (OT3-2522) the whole sky does not glow any more, on purpose, and s1010 still asked for it.
(c) The pair of OT3-1601 is right for the first time: ssim 0.9419 and 0.965.
s1010 asks for the new bloom since `403413750`, written before its next run: a plain noon sky moves by 3 at most, and strong bloom must light the ground by 4 or more, on each renderer.
**New head `58edf8bd4`, engine `be12f705c669`, 01:36 UTC: lines 1, 2, 3 and 5 begin again.** The runs named above still speak for it, for the same reason; the ten-minute tour speaks for the leak's mend, which is unchanged. **The next whole s1010, 01:51 to 02:03: PASS, first try, 735.0 s, its first PASS in any log here:** 12 of 12 pairs right (lowest ssim 0.9429), every switch drew and every way back gave the first picture, bloom moved the sky by 0.14 (WebGL2) and 0.86 (WebGPU) and lit the ground by 10.92 and 11.14, 0 WebGPU errors (`rc-58edf8bd/k1010-on.out` 116 to 148; two of the pairs looked at). With it the mends of OT3-1601 (msaa pairs 0.9652 and 0.97) and OT3-3505 have played.
**New head `c67dfdd5e`, 04:01 UTC: lines 1, 2, 3, 5, 6 and 7 begin again.** The first gate round on `58edf8bd4` was stopped at about 03:48 and does not count.

- **s2066's red, the cause (read; shown by a test, not yet by a whole run):** the page files a script's numbers only from the cell of its object. In the next cell the script goes on unheard. Back in the first cell, the server sent the page the old numbers, "has arrived" among them, and the page takes the first such replay in a login. It came red again on `67c507092`, without the mend: stage 50 came 0.10 s after 45 (`rc-67c50709/night/z3r0351-1-on-s2066-server.log` 910 to 918).
- **The mend, read for harm: none found.** Only the first replay of a number that this very login filed last is left out. A value from anybody else goes out, a new login gets everything, nothing stored changes. Not mended, as before: a connection that drops and comes back in the same page, and a page closed in the neighbour cell.
- **OT3-3506, read for harm: none found.** At the login only, with `BM_BearHunt1` from 30 to 79.
- **The four short rounds of s2066 on `c67dfdd5e`, 04:03 to 04:17 UTC: all PASS**, each on its first try, 199.2, 199.2, 199.8 and 211.1 s, classes and pack on, 0 WebGPU errors, no `loop_stalled` (`rc-c67dfdd5/z3r0403-1-on.out` 147, `-2-`, `-3-` and `-4-on.out` 97). Stage 50 came 17.3, 18.9, 19.4 and 16.3 s after 45, each time after the simulator had reported both arrivals; Rolf spoke 23 to 26 units from his second stop. They end at stage 50, so Grerid's place and the rest of the hunt are for the whole rounds. The fault comes and goes, so four greens speak for the mend and do not prove it alone.
- **The two whole rounds, 04:17 to 04:29 UTC: both PASS**, first try, 348.5 and 329.3 s, all 15 steps to stage 100, kept after a new login, 0 WebGPU errors, no `loop_stalled` (`rc-c67dfdd5/z2rist1-on.out` 77 to 149, `z2rist2-on.out`). Rolf spoke 55 and 26 units from his second stop (red run: 1582); Grerid lies 57 and 22 units from hers (red run: 1676).
- **All that had to play before the gate is green (05:48 UTC).** **Behind the matrix:** s2235 (**PASS** at 10:24), s2237 (**PASS** at 10:28), s2233 (**PASS** at 10:32). And s2242, the friends who part: **red without the mend, as it had to be**, on `67c507092`, 03:54 to 04:03 UTC, 485.9 s: B stood at journal 60 with the script at scene 20 and could not finish the hunt (`rc-67c50709/z3part0-on.out` 95, 107). **With the mend, on `c67dfdd5e`: RED, 04:29 to 04:33 UTC, 222.4 s, by the game and before the mend was reached** (`rc-c67dfdd5/z2part-on.out` 83, 88): at stage 60 A's talk with Rolf was refused (`absent_in_phase`, server log 1121). A stood in -21,23, Rolf 58 units over the edge in -22,23. Played: in the same run A was granted the talk six seconds earlier, standing in -22,23. All seven runs on `c67dfdd5e` have this refusal once, and s2066 on `36aaf16f` too (21:59:08), so it is older than the mends of this night; the six rounds of s2066 stay PASS, because the friend's talk was granted in the same moment. Read: the page names the player's cell (quests.lua 1335). Likely, not tested: the server then does not look for the copy next door. The mend of OT3-3506 is not proven in play. **With the talk mended, on `6fdbbb6f9`: RED, 04:48 to 04:53 UTC, 296.4 s, by the scenario; both mends are seen at work, but it is no PASS** (`rc-6fdbbb6f/z2part-on.out` 133 to 163, with its server log). The talk: at stage 60 `quests.talk_next_door`, asked -21,23, held in -22,23 with the name of their copy, and let go 0.9 s later. OT3-3506: B stood at 60 with the script at scene 20; at the login "the ristaag goes on at 60, was at 20"; alone, B then came to 70 with their own third walk and werewolves, to 75, 80 and 100. Red for two deaths of B: at the logout the server put B's life back from 515 to 30, and the scenario did not raise it again, because it still had the old number. **After the scenario's mend, on `583dfd775`: NOT JUDGED, 04:59 to 05:05 UTC, 340.7 s, and a fault of the game underneath** (`rc-583dfd77/z2part-on.out` 86 to 100): after B's login Rolf stood 3104 units from the second stop, which is exactly his first place. B had hunted in A's world; B's page did send its own order for Rolf's first walk, 88 ms after A's, but the server took it for A's said again (`repeat_waits`, server log 742), so B's record holds no move for him: at the crossing the new place was filed for one character, not two (05:02:59). It comes and goes: two of the 14 Ristaag runs that log this crossing, the other is k2066 on `58edf8bd4`, so it is older than this night's mends. The repair 2126 did its work. **That B can go on from his first place is shown by a server test, not played:** `friendswalk3506.test.ts` (the last walk is taken, a copy of B's own goes, its arrival is told, he comes along), and the game's own script from 60 to 80 in `oldhunts2125.test.ts`; I ran both with the retail files at 05:18 UTC, green, none skipped. The walk from there is 5,465 units instead of 2,430; that the engine walks it is not shown. **The same rule meets two strangers** who send the same person out of the outdoor cell within ten seconds: the second one's does not go. Read over every AiTravel in the retail scripts and dialogue results: three send somebody over an outdoor cell line this way, and none stops a quest for good. trackerScript: Rolf stands still for as long as the second hunter stays within 500 units of him, a new login does not help; walking more than 500 units off and coming back does (server test of my own, thrown away after, green right after and 11 s later). HentusTravel: he stops on his way home, after his quest's talk; looks only. weretrackerStatScript: one of the first three trackers stays 2,307 units from where he was sent and has to be found there. For January, OT3-3506.
- **The single runs on `98b03052f`, 12-25 from 07:16 UTC**, classes and pack on, 0 WebGPU errors, `rc-98b03052/`. **s2200 PASS**, first try, 134.5 s: 1615 and 1616 (`z0back2-on.out` 75). **s2201 PASS**, first try, 305.8 s: 15541 and 15542 (`z0troll2-on.out` 73 to 82).
- **More single runs on `98b03052f`, 12-25 07:29 to 08:18 UTC**, one lane, each on its first try, classes on, 0 WebGPU errors; each log read behind its PASS:
  **s2221** 666.0 s: 1930, a first visit is in the world after 69.3 s against 139.4 when it fetches everything first, a returning one after 78.6 against 102.7 (`z1start.out` 59 to 98).
  **s2033** 369.8 s, 6 of 6: 550, 552, 652, 743, 746, 903; the stop of the simulator in it is the scenario's own (`z1pet-on.out` 87 to 93). **s2224** 230.0 s, 3 of 3: 664, 1680, 1681 (`z0losses-on.out` 84 to 89).
  **s1713** 97.8 s: nobody stood at the default start, so it shows a quiet join, not that somebody was held (`z1quiet-on.out`). **s1831** 79.1 s: silent under the loading screen on both joins (`z1silent-on.out`).
  **s2186** 170.2 s, 4 of 4: 1470; one stall of 1.63 s in it at 07:57:07, measured by another agent as the disk (`gap2186-on.out` 82 to 91). **s1801** 117.4 s: a dropped connection took nothing (`gap1801-on.out`).
  **s1749** 106.6 s: the credited friend asks both topics and keeps them over a relog; both players had to be taught the topic "new recruits" by the test hook first (`z9ask-on.out`). **s1726** 78.6 s: Caius asks again after the page was closed (`z9caius-on.out`).
  **s2196** 291.8 s, 5 of 5: 15871 to 15875; the same four walks end in the water once the walls are switched off, so it is the walls that hold (`z1ship-on.out` 55 to 95).
  **s723** 340.2 s: the siege of the Skaal village, each defender's own; the draugr before it are set by the test hook and both players have 515 health (`z1siege-on.out` 58 to 71). No `loop_stalled` in the server logs of these two.
- **Two reds of that morning, both played green since:**
  **s2191, 08:01, FAIL:** 1501 passes; 1502 is not judged, the change of `FreedSlavesCounter` never reached the server's record (`gap2191-on.out` 54 to 75). By reading: after a login or a reconnect the page has about a second in which a change
  of a script's global is taken as already known and is never sent (`quests.lua`, `globalsSeeded`). Old code, so live should have it too; a gap of the game, not mended, and no run has shown the cause yet. It passed on 65b8c54f. The scenario now waits until the page has looked (`bef4de91b`). **Once more, ended 10:07:34, PASS, 98.0 s** (`z2loot-on.out` 57 to 81): 1501 and 1502 both judged and passed, WebGPU, classes on, 0 WebGPU errors. That speaks for 1502, not for the gap (OT3-3547, for the first update after the release).
  **s2280, 08:04, FAIL, its first play:** the door to the High Chapel answers after a relog; the yearbook in the Hlaalu manor does not (`z0door-on.out` 53 to 72). By reading, the scenario's own start: its page starts in the room of the book,
  where the script takes the click before the login is there; a player's page waits in another room. Not a pass: it had to play again with the start a player has (`0f0a95f96`). **Once more, ended 10:05:48, PASS, 116.4 s** (`z2door-on.out` 53 to 80): after a relog the door and the book both answer, WebGPU, classes on, 0 WebGPU errors. The page reload in the very room is not in it (OT3-3549, below).
- **Firefox, shipped list, high setting without HDR, on `98b03052f`: met**, 12-25 08:20 to 08:24, 172.2 s (`p5ff.out`): 231 of 231 accepted, 0 failed, 0 WebGPU errors, and the engine ran on WebGPU, no fallback (line 54; Firefox does not name the card).
  **s2093 itself FAILED:** list accepted; the scenario's own smoothness limit missed, 13 frames over 100 ms in Balmora, limit 10, longest 454 ms; Chrome earlier 2 to 5. 13 of 1,903 frames that waited for no file, 15 with those that did; Chrome's four runs were on `36aaf16f6`, three of them
  with the machine at load 19 to 22, against 4.9 here, so the load does not explain it. One measurement, cause unknown, the first time s2093 plays in Firefox. **Why the row counts all the same:** the coordinator's decision, by a rule that is older than the run:
  "READ ONLY the line THE LIST ACCEPTED", the frames over 100 ms "count as z1load-on on 12-25 only" (`rc-final-pipelines.txt`, last changed 12-24 12:40; the Firefox list points to it). The coordinator says the maintainer has been told. No second try in the night: it would not outvote the first.
  **So smoothness is not shown for the release head in any browser before the deploy:** `z1load-on` (Chrome, s2093 and s2094) has stood behind the production build since 12-24 18:35 and has not played: `____`. Behind the release: three runs each of Firefox and Chrome on a quiet machine. No text may promise that Firefox runs as smoothly as Chrome.
- **Firefox, shipped list, low setting, on `98b03052f`: met, and s2093 itself PASS**, first try, 08:24 to 08:27, 171.2 s (`p6fflow.out`): 134 of 134 accepted, 0 failed, 0 WebGPU errors; in Balmora 4 frames over 100 ms that waited for no file, the longest 227 ms (8 with those that did, the longest 303 ms).
- **s241 in Firefox on `98b03052f`: FAIL by the harness**, 08:27 to 08:29, 114.1 s (`gate-98b03052-ff-s241/s241.out`). Every step passed: sign-in, handle, the three files, a character made for real, a friend found and joined, 0 WebGPU errors. The run stops its own server at 08:28:58.5; both pages dial again from 08:28:58.7,
  and Firefox's "can't establish a connection" for that was counted as an uncaught exception, the only one there is. Chrome says the same as a log line. Mended in the harness, `0f5c556c8` (OT3-2566): only this message and only for the game's own address. Its replay with that one harness file laid over: **PASS**, 08:46 to 08:48, 107.4 s, every step, 0 WebGPU errors (`gate-98b03052-ff2-s241/s241.out` 49 to 85).
- **On WebGL2, on `98b03052f`: five of five PASS**, first try, 08:29 to 08:38, classes on, no `loop_stalled` (`y0fallback-on.out` 56 to 166, `y1first.out` 51 to 65): **s118** both players' own blows kill the man in the tradehouse, each on their own screen; **s206** a man taken away by A's quest is gone for A, also after a relog, and talks to B;
  **s207** a private fight and death stay private; **s425** a tab closed in the middle of a dungeon fight comes back in place, in the party, to the same wounded man; **s1719** a first visit at 100 Mbit/s is in the world after 62.8 s and draws.
- **s1011, the windows on both renderers, on `98b03052f`: PASS**, first try, 08:38 to 08:43, 293.8 s, 0 WebGPU errors (`y2menus.out` 49 to 144): 10 of 10 windows look the same on WebGL2 and WebGPU (ssim 0.967 or more, at most 1.2% of the picture differs), and 3074 passes, the figure in the inventory has the same size on both.
- **The quest matrix on `98b03052f`: stopped by hand at 08:54:01 UTC, after five and a half minutes, because the disk had less than 8 GB free.** Of the first six party plans one has played and passed (`a2_2_6thhouse`, B credited alone in six places), five have not played, and the rows `party` and `front` never began
  (`final-front-party-250848.out`). No fault was found and nothing is shown: one plan of 772. What earlier heads showed is no evidence for this one. It is interrupted, not taken out: it goes on behind s2241 (a992a486599a3b880, 08:5x), the finished plan stays, the others of that slice begin again: `____`.
- **s2243, a page loaded anew beside the book of 2280, on `98b03052f`: a measurement**, 08:44 to 08:46, 135.0 s (`y9reload-on.out` 53 to 65): five reloads, the room's state was there 377 to 406 ms before the scripts ran each time, the book opened five times. On a local line only; a slow one is not measured.
- **s2241 once more on `98b03052f`, mended: FAIL**, 08:54 to 08:59, 341.7 s, 2 of 3 (`z2steps-on.out` 47 to 140). 2067 and 1602 pass. **2412 is red by the scenario:** its three parts share one server, and the players of each part carry the same marker, by which it finds a stored character; with two such characters it finds none and says "-1 boxes".
  (The proof page's reader had read the mend before and missed this.) Before that line the game had done its part: the drop was refused, A had one box at once and 5 s later, none on the floor for either. Not shown: the server's record after the refusal, and all that follows: B leaves the party, loads the page anew, is sent for the box and finds one.
  By the same fault 1602 did not look into the server's record of B; it rests on the page's stage and on the server's own line that the 40 was put aside. Once more, all three: `____`.
- **The six party plans named first (`front-party`) on `98b03052f`: all played, ended 09:11:50 UTC: four through, one more through with a wrong note of the runner, one not judged. 0 leaks.** "Through" and not "passed", in every row of the matrix: at least one stage, topic or place came by a hook (`seams`). Which stages those were follows with the last table: `____`. WebGPU, classes on (`rc-98b03052/final-front-party-250900.out`, `quest-matrix/final/party/*.json`). The runner's own count says "4 pass, defect 2". The rest of the party plans has been playing since 09:11:50: `____`.
  - **Through:** `a2_2_6thhouse`, `tr_mhattack`, `co_10`, `bm_smugglers`.
  - **`bm_skaalattack`: through, the runner's note is wrong; not a clean pass.** The row says B counts one of two werewolves "that fell with both of them there". The server's log says otherwise. The first fell for both at 09:05:05. Then both died. A came back and killed the second at 09:06:17, alone; B came back into the hall at 09:06:31, and the runner had written itself that B did not come. B's own second one fell at 09:06:35.668, and 62 ms later B's page wrote stage 30, which the script writes only at a count of two or more. 40 and 50 came to B from A, and both reached 95. Read by agent a7fe290b9635e9133, the coordinator and the second reader. The runner is mended in January.
  - **`bm_bearhunt1`: NOT JUDGED, blocked at 45 for both friends.** The runner waited for Rolf Long-Tooth in a list that could not name him. It reads the page's `actorProbe`, and `actors.lua` fills that from the player's own cell only (`ownActors`). By the server's log both friends stood in -22,23 from 09:09:49 on, and Rolf had been filed in -21,23 at 09:09:47, his stop being 24 units over the edge. It is the trap s2062 had (fdc7d4cf4). **So the run says nothing about whether he was on their screens.** The runner had also brought about where he was: at 09:08:08 it put him back at his first place by hook, for A only, and set stage 40 by hook. No script and no line of the original ever puts Rolf anywhere; they only show him, hide him and send him walking. The runner's mend is for January (OT3-3552). (This row first said that neither page showed him and that the cause was not known. That was wrong; corrected after a word from the coordinator and agent a7fe290b9635e9133, and checked in the code.) The hunt itself is shown by play, without that hook: s2242 on this head, s2066 whole on `6fdbbb6f9`, the same server and engine.
- **`tr_sothasil`, party, on `98b03052f`: through for both on the third try, 09:36:44 UTC, stage 70 by hook.** The third try: 50 by activating Sotha Sil's body, 70 by hook, and at 100 the death of Almalexia wrote the stage; 50, 70 and 100 came to B from A. The two tries before were stopped by the runner (OT3-3552). 09:27:35, blocked at 100: it never pressed the "Ok" of a box, and her script does nothing while one is open. 09:34:51, B blocked at 20: it put B into the flooded halls before B had talked to Almalexia, and the server does not hand that stage to a friend, on purpose (finding 111). s2061 got 50, 70 and 100 from the game on this same head (`z2k2061-on.out` 169 to 177, 224). Read by agent a7fe290b9635e9133 and the second reader (`quest-matrix/final/party/tr_sothasil.json`, three attempts).
- **The party matrix on `98b03052f` so far, 12-25, 10:03 UTC: 134 of 772 plans played, 132 through for both friends, one more through with a wrong note of the runner (`bm_skaalattack`), one not judged (`bm_bearhunt1`). No stop by the game shown; `co_10` 30 was not reached by the game, below.** WebGPU and classes on in all 134; counted by the second reader from the result files, and the same as agent a7fe290b9635e9133 counts them.
  - The report's own totals say "131 pass, company 1, defect 2, leak 1". The company one is the first try of `tr_sothasil`, the two defects are the rows above. The leak is none: at `b1_urshilakukill` each friend killed Nibani Maesa themselves, and `B8_Failed_Nerevarine` 1 belongs to her death as well.
  - **Stages by hook:** 27 of the 134 rows have at least one stage that the runner wrote itself, because the script that should write it did not within the time; that counts as through and does not show that stage. **So of the 132 through, 106 have no stage by hook, and 26 have** (counted by the second reader from the result files; the 27th row is `bm_bearhunt1`). By that agent's list 21 of the 26 rest on a wait, a walk, a sleep, a dream, an object or a scene; five of these rows have a death behind the stage: `co_10`, `bm_bearhunt2`, `bm_ceremony2`, `tr_assassins`, `tr_dbattack`. The runner does not fight or sleep there; it waits about 23 s and writes the stage. Read by the second reader where it says so:
    - **`co_10` 30: not shown for a party. A fault of the game, finding 2627; page and mend are written (`8604a4368`, OT3-3562), not in the release and not played.** The four spriggans of Raven Rock have to fall three times each. The server counted all twelve deaths for both friends, 09:04:29 to 09:04:56, but the pages lost count: the scripts of the second and the fourth ordered a third rise, which they do only if they have counted fewer.
      The cause, read in the code by both: when word of a body's health comes more than 1.5 s after its death here, the page takes it for a rise it missed, stands the body up and sets its script's variables back to 0 (`actors.lua`, `MP_ActorStatsDynamic` and `reviveLocal`). For the second spriggan the log fits it: the scripts of the third and the fourth, which wait for her deaths, switched their own two off again on both pages at 09:04:41.47 to .53, right after her second rise. For the fourth it is likely, not shown.
      What counts is the time from death to rise, not the pace of the blows, and not that there are two of them; so a single player can meet it too (reading). One player alone got 30 from the script in s2172 on `36aaf16f6`. That the third stood up again when the friends came back is not explained.
      **Not a step back from live**, read by the second reader in `8093645c` and in the retail scripts, not played there. With script classes off nobody orders a rise: the page stands the body up by itself, on that screen only, and for the server it stays dead.
      Played that way on `65b8c54f` (s2172, classes off, `n0r2-classoff.out` 53 to 63): each of the four stood up once, no order went out, every further blow was refused (`absent_in_phase`), and the run ended at its time limit. So `CO_10` cannot reach 30 on live.
      The other scripts that order a rise, none of which live can finish and the release cannot: the Rite of the Wolf Giver stops at 110 on live in the same way; the seed grove's quest and the forest's spriggans need no death of theirs; the ring that raises the haunt of Sadrith Mora belongs to no stage;
      Karrod killed by one blow should get his last words on both (on live at once on the page, on the release after his rise and a click). **Dandras Vules killed by one blow: on live he should still speak and write `TR_DBHunt` 100; on the release he does not rise, and 100 is missed.** The quest goes on by his contract (110), which the server gives to who killed him, and every line that asks for the quest is content with 110. Both by reading, not played. **The coordinator has decided that it does not hold the release**; that is a decision, not a pass. A play with two friends and no hook: `____`. Log kept: `rc-98b03052/front-party-slice1-server.log`.
    - **`c3_destroydagoth`, the end of the main quest: its 20 and its 50 were both set by hook, so the matrix does not show the end.** s2059 played it with two friends on `e3469d9bd`, classes and WebGPU on, PASS: both struck the Heart and got 20 from the game, then met Azura (`rc-e3469d9b/z0red-on.out` 109, 124, 126, 154). That is an older server and engine; since played on this head as well, 12-25 12:06, PASS, below.
    - `tr_assassins` 90: the page did not read three dead after the last one, cause not known; s2061 on this head got 90 from the game.
    - `tr_shrinedead` 60: not a death; the script writes it when Dulni has walked to the shrine, and the runner did not wait for his walk. s2237 plays it for one player alone: PASS on this head at 10:28.
    - `bm_bearhunt2` 30, `bm_ceremony2` 50, `tr_dbattack` 10: **not shown on this head, by that agent's list.** s2204 and s2202, which would play the first two, have no verdict in these logs; s2032 (ceremony) and s2060 (`tr_dbattack`) were red on `65b8c54f`, and s2061 only sets that stage.
    - `a1_sleepersawake` 3: not a death but an attack in the sleep; not shown. s2057 plays stage 1.
  - Topics, people fetched and things given by hook are not in this count.
  - **Not played:** 15 that nothing in the game's data writes a journal for, and 623 for want of time; the solo row has not begun.
  - **10:35: the second round and s2058 were left out for want of time** (`final-night4-98b03052.out` 298, 299). So 134 of 772 is the last count before the build, no solo row is played on this head, and act 3 by two friends as a whole (s2058) had no PASS on any head then. It was played after all, at 11:44: PASS, below.
- **Open for the go/no-go: finding 2625 (OT3-3551), found by reading on 25 December, 09:16 UTC; not seen in a run.** With script classes on, whoever strikes the Imperfect in the 8 seconds before he is awake kills him in a private fight, and the door to Sotha Sil stays shut for them: Tribunal's main quest stops. `40fbfa0f6` has it; the live build, with the classes off, has not, so it would be new for players. By the finding's page one kill of him awake, by anybody, opens the door for all and lasts over restarts, and whoever is stuck gets through at the first login after the mend. Alone, with nobody else to kill him awake, there is no way on until the first update. **Tested on the server code of `40fbfa0f6` with the release's own tables, classes on; the page and the simulator were stand-ins, no game was played** (agent a2263bd6f59da5c9c; `door2625-revserver/gate.log`, read by the second reader; the tests assert nothing, so what counts is what they print): he dies in her private fight, her own count is 1, the world's 0; he stays gone after coming back in, after a new login, 100 game hours and a restart of the server. A friend for whom he still stands kills him awake: the world's count is 1, also after another restart. With the door made client class she gets through at the first login. **It reaches further than the first 8 seconds** (`gate2.log`): whoever strikes him early and then dies or leaves has used up his waking. Their page does not order it again, not after a new login either, and by reading the next fight is private too; so for them "wait until he roars" no longer helps. The simulator asks for the Fight the struck body has at that moment and makes the fight private below 80; his own is 0 until a script wakes him in everybody's world (confirmed in the code by agent a2263bd6f59da5c9c; not played). Before the update somebody else can help them, also by reading: whoever has not woken him yet comes near and waits the 8 seconds, and nobody strikes before. By the coordinator's word nobody on the live server is near that place yet. The mend (3ec0bd53f) is written, its own tests have not run, and it is not in the release. s2061 does not show the fault: its friends are put into the Dome of Sotha Sil. **Decision, by the coordinator, 09:34 UTC: the release goes without the mend, which is the first item of the first update.** The coordinator made it under the maintainer's standing order "always do what you recommend". By the coordinator's word the maintainer was told in the chat before the deploy, at 09:35 UTC (04:35 AM Eastern): that it is a step back from the live version, that whoever is alone is stuck until the update, and that the mend could be in the release at the price of 4 to 5 hours. **No answer yet, so this is not the maintainer's yes**, and it is no pass. It is said again right before the deploy; the answer: `____`. The decision turns if the same fault is found in an early quest; **agent a2263bd6f59da5c9c has searched and found none, 09:40 UTC, so the decision stands.** Of the scripts the simulator runs, 22 ask for a kill by `GetDeadCount`; this door is the only one with a quest behind it, 16 start a brawl between bystanders, and 5 belong to nothing (`dead.log`; for the five I looked in the retail files myself: no object, no line and no script uses them). The scripts that notice a death by `OnDeath` or `GetHealth` were read as well, by that agent alone: no hit.
- **The faults the January session has found, held against the live version (agent a2263bd6f59da5c9c, 09:40 UTC; reading only, nothing played):** besides 2625 **one more that is new with the release: 2587**, `CO_13a` at Raven Rock on Carnius's side, late in Bloodmoon and for friends only. A friend at stage 10 who joins after the six Nords have come, gets 20 by party credit and then leaves the party has no Nords in their own world, and 25, 30 and 40 need them. Live shows them at stage 10 at any hour; the release waits for the hour the script names (finding 764). The second reader has seen that condition in the code of `40fbfa0f6` and not in that of 8093645c, and the script, which lets them come between 20 and 22 o'clock and at stage 10 only. The way out is the party of somebody who still has them. Shown since on the release's server with made-up tables: the friend has none of them, and with the mend 8c49412e1 they are there (`nordsmet2587b.rel.out`, `.nord.out`); with the retail files the same test stopped in its own preparation on both, before the question, so it shows nothing there. Mended in the first update; by the coordinator, not the maintainer. The other findings are on live too, or live is no better, by that agent's reading, which I have not repeated. **1542, a gift and the same kind of thing out of a chest while the line is dying: in one narrow case worse than live, in another better.** It needs a gift from the server that the page never hears of, the same kind of thing taken out of a chest after it in those seconds, and then the end of the session. January's test of 30 stories was run on both versions, live with the classes off, the release with them on, the page a stand-in (`scratch-idle/revserver/cmp/giftunheard1542.live.out` and `.rel.out`, read by the second reader): live fails 16, the release 24.
  - The line lost, gold: live loses nothing, the release one coin of the gift of 5 or 10. A single ring: the release loses it each time, live only if the page has told its pack again in between.
  - The server killed, gold: live loses the whole gift, the release one coin. A single ring: lost on both, in the stories where it is taken after the gift.
  - The place is `owedArrived` in `owedgives.ts`, which live does not have. Mended in January. Not played.
  - **1500, things in hand as the line drops: better than live, with five stories worse.** The same tests on both servers, counted by the second reader (`live-against-release-revserver/`): of 247, live fails 155, the release 112. Five fail on the release only: two of them one story with two ways back in (one thing lost: a gift, a pickup and a second gift of the same thing on a line dead one way, then the end of the session), three with one thing or coin too many. No trade story is worse than on live. Of the eight purchases with `merchantGoldCheck = "enforce"`, which we ship, live fails all and the release none; but 17 other purchase stories fail on the release, 13 of them the goods a trader always has, and on live as well.
  - **2513, 2514 and 2589: the same as live** (11 of 18 stories, 7 of 11 tests, and the friend's letter never comes). Nothing of this was played.
- **s2235, all three parts in one run on `98b03052f`: PASS, first try**, 12-25, ended 10:24, 1007.7 s, WebGPU, classes on, 0 WebGPU errors (`z2three-on.out` 69 to 148): **2205**, the friend who stood further off gets Almalexia, her body and the band, and both leave the Clockwork City;
  **2211**, the castle door opens for the friend behind and again for whoever left by the scroll, Krish beside each; **2320**, the chosen aspect stands there after the line died and the page was loaded anew. 2211 had to play again because of the newer server; that is done.
  By hook: `tr_sothasil` 20, `bm_frostgiant1` 75, `bm_wildhunt` 82, and in 2211 the way: both were put into the caverns, moved up to the door in short jumps, and put outside the hall for the second question. The walk itself is not played; leaving by the scroll is (back at once, and at a player's pace: Krish stood there after 4 s and 3 s).
- **s2237 on `98b03052f`: PASS, first try**, 12-25, ended 10:28, 236.8 s, WebGPU, classes on, 0 WebGPU errors (`z2k2237-on.out` 48 to 81), for one player alone: Urvel Dulni walks up to the shrine and his own script writes `TR_ShrineDead` 60; Rigmor Halfhand walks to the pen at `BM_Trial` 105.
  By hook: the quest stages before each walk; the way through the sewers and the Great Hall are not played; the five Profane fell by the hook's blows. Two friends are not in it.
- **s2233 on `98b03052f`: PASS, first try**, 12-25, ended 10:32, 212.1 s, two friends, WebGPU, classes on, 0 WebGPU errors (`z2k2233-on.out` 47 to 93), 3 of 3: **2380**, the leader is indoors and the house and its door still stand for the friend in the yard; **2381**, the owner signs out, the roof goes from under the friend, and that fall of 1,040 units costs nothing
  (the measure before it cost 29 health, the next fall 28); **2382**, nor does the hired companion pay for it. By hook: the career, the building of the stronghold, and the steps through the doors and up to the roof. With this the three runs behind the matrix are green.
- **The production build of `40fbfa0f6`, line 6, finished 12:29, GREEN.** Engine `opentes3:prod`: built 10:48, engine hash `39084345aa81`, and its checks passed: no `omw_debug_*`, no test hooks in the baked Lua, the demo in its own package, 1,428 WebGPU shader files, 756 recorded pipelines (`build-prod-40fbfa0f6.out` 5083 to 5120).
  Simulator and server `opentes3-mp:prod`: the first build was stopped by hand at 11:11 in its own server suite, because that runs 2 test files at a time and would have taken about 130 minutes (the coordinator's estimate). It is built again from the same commit with the same arguments; its Dockerfile, compared by the second reader, differs in the test line only: tsc and the same test files, 12 at a time. What goes into the image is made by the command before it, which is unchanged.
  First try, 11:34: FAILED, no image. The suite inside had 6,364 passes, 4,536 skips and 1 failure (`build-prodpeer-40fbfa0f6.try1.out:162`): `startbytes1930.test.ts` reads `play/index.html` while the file loads, before its own skip, and the peer image has no `play/`. A fault of the test, not of the game: on the laptop, where `play/` is there, the tests of that file passed (`suite-40fbfa0f6.log:291274` and on). Mended in the test, `39d446695`.
  Second try, since 11:35: the same commit, and the same one-line mend is put into the test file after `npm run build` has made what ships; the last stage takes `dist`, not the tests (read in the Dockerfile). So the image is that of `40fbfa0f6`, and its suite is that of `40fbfa0f6` with one line of one test changed. **FAILED too, 11:58, no image:** 10,913 tests, 6,363 passes, 4,548 skips, 1 failure (`build-prodpeer-40fbfa0f6.out:119`): finding 2068, "the friend leaves the party and goes", `he follows the friend` not within 60 s. It passed in the first try and in the laptop suite (`suite-40fbfa0f6.log:212179`).
  A race in the test and not a fault of the game: the server looks at a walk every 2 s (`server.ts` 5260) and parts a friend who left the party when it has seen them away for 8 s (`escort.ts` 117, 887), so 8 to 12 s after they went. The test brings the friend back after 11 s. If a pass came a little late, the friend is back before the parting, is still in the walk, and the NPC goes on behind the first of the two, as the game means it to (finding 1186); the test then waits for something that cannot come. Read first, then shown by repeats the coordinator ran (`logs/guest2068`, opened by the second reader, 12:08): with the commit's 11 s 12 times green and 8 times red, and every red run lacks the server's `phase.escort_parted` line for that friend while every green one has it; with 9 s 8 of 8 red; with 15 s 8 of 8 green. s2241 was played beside the build.
  **So the image's own suite was red twice, each time by a fault of a test, and nothing of the game was changed for it.** Two test files are mended: `startbytes1930` (one line, `39d446695`) and `guestasked2068` (`d92acc470`: it waits until the server has parted the friend, at most 30 s, instead of 11 s; what it asks at the end is unchanged; 8 of 8 green).
  **Third try:** the same commit; after `npm run build` the two mended files are copied over the commit's own, in the stage that is thrown away. Compared by the second reader at 12:05: the two files are those of `d92acc470`, one line of the Dockerfile differs, `rc-final2` is clean at `40fbfa0f671a`. Its suite is therefore that of `40fbfa0f6` with two test files changed, not the commit's own.
  Until a build ends with `prodpeer: done`, the name `opentes3-mp:prod` still belongs to the image of 9 December. 
  **Third try, 12:06 to 12:29, alone on the machine: GREEN.** 10,913 tests, 6,364 passes, 0 failures, 4,548 skips, 1 marked as a known gap (2168) (`build-prodpeer-40fbfa0f6.out:136` to 139). Image id `c4d8fb39bdb6`, label `40fbfa0f671a` (`chain.out`, 12:29:47). The engine's image id, read out by the coordinator, is `6bac03555ae8`, with the same label.
  The build script then stopped at its own mistake, a helper named `run` it had not defined (line 236), after the image was made; the same two checks of `deploy/lib/verify-images.sh` were run by hand on both finished images (`prodpeer/verify.sh`) and passed: no debug exports, no test hooks, 1,428 shader files, 756 pipelines; all tables there and not empty, stamp `40fbfa0f671a`, not dirty.
  A check of its own before the crowds (`crowd-prod-dry.out`) read the image from inside: all 271 source files of its server and all 120 of its gateway are those of `40fbfa0f6`, the three mends of the night are in it, and its simulator scripts are the commit's.
- **s2069's whole hour on `98b03052f`, 12-25 10:35 to 11:37, 3750.7 s, engine `be12f705c669`, WebGPU: FAIL** (`rc-98b03052/z0tour-on.out` 293 to 296). It is red for one reason, and it is not the memory: `home: 15.4 -> 21.2 ms a frame`. The limit is a quarter more than the first time home, here 19.2 ms.
  **The memory held.** 112 places, 28 times home, 0 WebGPU errors, no stop. The wasm heap was 1536 MB from first to last and never had to grow. Engine memory in use at home: 589 MB at 2 min, 653 from 4.4, 717 from 13.2, then level for 48 minutes (128 more, the limit is 160; the run before rose to 1101). Page scripts behind collected garbage 148 to 170 MB (limit 60 more), a slow rise that has not stopped. Graphics memory 745 to 781 MB. Peak of the tab 1033 of 1100 MB, at 21 min.

  | minutes | in use, MB | page scripts as they were, MB | heap, MB | ms a frame at home |
  |---|---|---|---|---|
  | 0 to 5 | 589 to 653 | 144 to 200 | 1536 | 15.4, 15.8 |
  | 5 to 10 | 653 | 153 to 223 | 1536 | 16.8, 17.9 |
  | 10 to 15 | 653 to 717 | 153 to 239 | 1536 | 17.3, 19.2 |
  | 15 to 20 | 717 | 158 to 231 | 1536 | 17.8, 17.4, 18.5 |
  | 20 to 25 | 717 | 156 to 316 | 1536 | 19.6, 19.1 |
  | 25 to 30 | 717 | 157 to 228 | 1536 | 21.0, 19.6 |
  | 30 to 35 | 717 | 162 to 293 | 1536 | 20.2, 19.1 |
  | 35 to 40 | 717 | 164 to 282 | 1536 | 20.7, 20.6, 20.3 |
  | 40 to 45 | 717 | 163 to 245 | 1536 | 20.4, 21.3 |
  | 45 to 50 | 717 | 165 to 226 | 1536 | 20.7, 22.3 |
  | 50 to 55 | 717 | 169 to 251 | 1536 | 21.5, 22.1, 21.2 |
  | 55 to 60 | 717 | 171 to 254 | 1536 | 20.2, 19.6 |
  | 60 to 62 | 717 | 171 to 218 | 1536 | 21.2 |

  **The slower frame is no bad last reading.** From minute 22 on, 17 of 19 times home were over the limit. The means of seven times home each: 17.2, 19.3, 20.4, 21.1 ms, with 497, 557, 492 and 511 draws, so more to draw does not explain it. The other 21 places grew slower too, by 2 to 3 ms over the hour when draws are taken out (a fit of my own, rough). Most of it comes in the first 25 minutes; it is not shown to stop.
  **The production build beside it is not shown to be the cause.** The laptop was 82 to 91% idle in those minutes (`sar`), and the hour on `4dbd5fc74`, with no build of ours noted beside it, did the same: 16.1 ms first, then 19 to 22. That run was not red for its frame only because its last time home happened to be 19.5 ms, under its limit of 20.1; 13 of its 29 times home were over it. So a third run that ends on a lucky reading would prove nothing either.
  Not known: the cause; whether the live game does it too (the tour was never played on it); whether it goes away with a reload. It was measured on the scenario's `low` tier on one laptop, 65 to 47 pictures a second there. It is a red and stays one; if the release goes with it, that is the maintainer's decision, not a pass.
- **s2241 on `98b03052f`: PASS, 3 of 3**, 12-25, ended 11:43:55, 355.1 s, engine `be12f705c669`, WebGPU, classes on, 0 WebGPU errors in all seven pages, one try (`rc-98b03052/z3steps-on.out` 134 to 139). The scenario is the mended one of `c8f5a875c`, laid over the head; the game is the head's.
  2067: the package for Caius, laid down after asking the way, is back once at the next login and he takes it. 2412: the box clicked too early stood where it was for both; A, once sent, has one, at stage 7, and keeps it when the drop is refused, in the server's record too; then B gets one of their own at 7. 1602: Dagoth Gares spoke to the unsent friend, the server put his 40 aside, and Caius still gave the first orders.
  By hook or by hand, as the log's SEAM lines say: the stages before, the package, the walks to Caius' house, Gares switched on, Crito killed by blows of the harness.
  Its two reds before were the scenario's, not the game's. One run on one laptop.
- **s2058 on `98b03052f`: PASS**, its first ever, 40 of 40 beats, 12-25 11:44 to 11:51, 393.2 s, one try, WebGPU, classes on, 0 WebGPU errors in all five pages (`rc-98b03052/z3act3-on.out` 279 to 290). Act 3 of the main quest by two friends in one party. The simulator's second build was running beside it.
  Played: Sinnammu brought to the shrine and Falura to the Zainab, the four war lovers, Calvario, Orvas Dren and Gothren killed, the duel with Bolvyn Venim in the Arena, the last word of each of the three Houses, the ring's two scripts that count tribes and Houses, the High Fane, and Wraithguard from Vivec. One friend did each thing and it counted for both; it was kept after a new login; a stranger found the war lovers alive. Gothren's vote (2466), the one red beat of 24 December, came for both.
  By hook or by hand, by the log's SEAM lines: the Urshilaku's naming, all votes that are only talk (five Redoran, five Hlaalu to their last or next to last stage, four Telvanni), the first stages with Kaushad and Manirai, the heart and the axe, Falura's presents, every walk between places, one ModDisposition, and the start of the ring's scripts. So it is not the whole act by talk; the votes stand in s1403, s1405, s490 and the matrix.
- **s2059 on `98b03052f`: PASS**, 8 of 8 beats, 12-25 11:58 to 12:06, 476.7 s, one try, WebGPU, classes on, 0 WebGPU errors in all five pages (`rc-98b03052/z3red-on.out` 58 to 155). Red Mountain and the end of the main quest by two friends.
  Played: Dagoth Odros and Dagoth Vemyn killed, Keening and Sunder, each friend their own; one spoke to Dagoth Ur, the other felled him, and the doors opened for both; both struck the Heart with Sunder and Keening and got `c3_destroydagoth` 20 from the game; Azura gave 50 and her ring; clear sky, also after a new login; a stranger finds Dagoth Ur waiting. By hook or by hand: the stage with Vivec before it, a pair of Wraithguards, health and attributes raised, the walks between places.
- **The main quest by two friends, all three parts on this one head:** s2057 (acts 1 and 2, 05:48), s2058 (act 3, 11:50) and s2059 (12:06), each PASS on `98b03052f` with WebGPU and classes on. In three pieces with new characters each time, and with the hooks each entry names: not one walk from the ship to the end.
- **p7chrome, written down before it plays (12-25, 08:26 UTC):** s2093 in Chrome on `98b03052f` with the settings of the Firefox run (`S2093_LIST=1`, `tier=high`, `hdr=0`, WebGPU, classes on), behind the matrix. A measurement by the rule of the pipeline rows, not a new condition of line 3 (the coordinator):
  the accepted list counts, the long frames are named beside it. The question: are the 13 long frames Firefox's, or this build's? With these settings Chrome had 3 in Balmora on `36aaf16f6` (`p3high.out`), 2 to 5 over all four settings. More than 10 misses the scenario's own limit and goes to the coordinator at once;
  6 to 10 is worse than before and is said so. Counted are the renderer's own frames, those that waited for no file, because the limit asks for these (`_smooth.mjs` 49 to 52; the 13, the 3 and the 2 to 5 are such counts); the total stands beside them. One run only, so it can point to the build but cannot clear it. **Result, 10:32 to 10:35, PASS, first try, 150.5 s** (`p7chrome.out` 54 to 72): list accepted, 231 of 231, 0 failed, 0 WebGPU errors;
  **frames over 100 ms in Balmora: 3 of 2,261** (4 with the one that waited for a file), longest of the three 217 ms, longest of all 300 ms; half the frames took 16.7 ms or less, 95 of 100 at most 33.3 ms; load at the start 3.01. The same 3 as on `36aaf16f6` (longest there 150 ms), so nothing here points to this build; the 13 look like Firefox's. One run each, so not proven.
  Not judged by the scenario, and seen: one stop of 2.7 s on arriving in Balmora and one of 1.4 s at the border, both waiting for files, about as on `36aaf16f6` (2.6 s and 1.9 s); and in the first place 17 of 532 frames with something not yet drawn, for at most 2.7 s.
- **s2241 on `98b03052f`: FAIL**, its first play, 311.0 s, by the scenario as I read it (`z0steps-on.out` 134 to 137). 2067 passes. **2412 not judged:** the box was there after the early click and the reload, and A took one, with stage 7. Then A was to lay it down, and the server lets nobody lay down a quest item (OT3-410, `world.bound_drop_refused`, server log 611). That it goes back into the pack is read in the code, not shown. **1602 not judged:** Gares had begun to fight B before the scenario asked him (`busy_combat`, server log 704 to 718); he was not held, B's body was not there yet for the simulator.
- **Gares and a talk: known, decided, no loss.** An open window protects nobody from an NPC (DECISIONS-V2, OT3-535 decision 4). Counted over the retail files (Morrowind, Tribunal, Bloodmoon): 62 conditions of lines and 2 scripts ask for A2_2_6thHouse, all of them for 1, 5 or 50. His six lines write 40 to 49, and nothing asks for those. 50 is written by his death alone, and Caius's next orders ask for 50. Two friends on the quest: in s2057 the server let both pages run his death script (`quest.ondeath_grant`, both named, server log of `z2k2057-on`), and both had 50: the killer wrote it, the friend was credited with it 68 ms later (`quest.party_credit`). By the code a friend who missed his lines gets 50 the same way; that is not played. Corprus was looked for in the killer's record only; no line of the cure asks whether you carry it.
- **s2242 on `98b03052f`: PASS**, 05:13 to 05:19 UTC, 383.2 s, first try, classes and pack on, 0 WebGPU errors, no talk refused, no `loop_stalled` (`rc-98b03052/z2part-on.out` 82 to 110). A left at 60; at B's login "the ristaag goes on at 60, was at 20"; B alone reached 70, 75, 80 and 100 and did not fall. Rolf stood at the second stop this time, so his first place stays unplayed. Help of the test, as the log says: 510 health for B, and the ways to the wood and to Korst are not walked.
- **On `98b03052f`, each on its first try, classes and pack on, 0 WebGPU errors:** **s2061 PASS**, 05:19 to 05:31 UTC, 656.5 s (`rc-98b03052/z2k2061-on.out` 217, 221); **s2063 PASS**, 05:31 to 05:40, 533.7 s, one amulet and one key for both friends after the aspect's death (`z2k2063-on.out` 114, 140, 144); **s2057 PASS**, 05:40 to 05:48, 468.0 s (`z2k2057-on.out` 269, 273). In s2061 the server stood still twice, 2.0 s at 05:25:10 and 3.7 s at 05:26:04 (server log 1561, 1661); in the first the simulator lost 1.4 s too, in the second it ran on. **Cause not measured.** The suite and other tests ran beside it; the other two runs, and the two earlier rounds of s2061 in the night logs, have no such stop.
- **s2062 on `583dfd775`: PASS**, 05:05 to 05:13 UTC, 459.4 s, first try, 0 WebGPU errors, no talk refused, no `loop_stalled` (`rc-583dfd77/z2bm1-on.out` 238, 242). It stands on `98b03052f`.
- **s2066 whole on `6fdbbb6f9`: PASS**, 04:53 to 04:59 UTC, 332.4 s, first try, classes and pack on, 0 WebGPU errors, no death, no `loop_stalled`, **0 refused talks**, where every round on `c67dfdd5e` had one (`rc-6fdbbb6f/z2rist1-on.out` 74 to 142). `quests.talk_next_door` came at stage 30 and at stage 50, each held with the friends' own copy next door. The second way took 14 s. It stands on `98b03052f`.
- **s2062 on `c67dfdd5e`: PASS**, 04:33 to 04:40 UTC, 458.0 s, first try, classes and pack on, 0 WebGPU errors, 0 refused requests, no `loop_stalled` (`rc-c67dfdd5/z2bm1-on.out` 238, 242). One topic of `bm_smugglers` came back by the login repair 470, as on `58edf8bd4`.
- **s2238 on `c67dfdd5e`: PASS**, 04:40 to 04:48 UTC, 459.3 s, 3 of 3 verdicts, first try, classes and pack on, 0 WebGPU errors, 0 refused talks, no `loop_stalled` (`rc-c67dfdd5/z2k2238-on.out` 103 to 108). The row on this head ended there; what is left plays on the next one.
- **New head `6fdbbb6f9`, 04:42 UTC (OT3-3528, server only): read, no harm found, not played.** The start of a talk now looks in the outdoor cells next door for the player's own copy, or for where their quest moved the person, and holds the talk there. The copy is found by the player's own world for that cell; a party sees its leader's world in every cell in sight. Dead, removed or not moved: answered as before. Any change of cell, a closed page and a death end every talk (connection.ts 1151, 2624). Nothing but the start, the hold and the end of a talk changes. The logs show more than the red: all eleven Ristaag runs once held the Rolf at home (stage 30) while the friends' copy stood next door; that is mended with it. Left for January, by reading: if he is back in his home cell and the simulator has no room for the copy, the click from next door is still refused.
- **To play on `6fdbbb6f9` before the gate:** s2242, s2066 whole, s2062. For s2242 the log must show `quests.talk_next_door` at stage 60, or the talk mend is not judged, even on a PASS. **They stand from `c67dfdd5e` if green there:** s2238, s2061, s2063, s2057: in their server logs nobody talked to anyone outdoors with a copy next door.
- **Standing by reading, from older servers:** s2167, s2234, s2156, s2239, s2172, s2240, s1102, s1885, s2059, s2031. If a replay is red because of this mend, that falls for all of them. The engine's own runs (s1010, s1999, the switches, the tour, the pipelines) are not touched.

**The block of quest runs on `58edf8bd4`, engine `be12f705c669`, 25 December, 02:21 to 03:17 UTC** (WebGPU, script classes on, asset pack on, each on its first try, 0 WebGPU errors; `rc-58edf8bd/`):

| Run | Result | Log |
|---|---|---|
| s2237 | PASS, 248.2 s, 2 of 2 | `k2237-on.out` |
| s2238 | PASS, 450.8 s, 3 of 3 | `k2238-on.out` |
| s2062 | PASS, 440.8 s, 43 of 43 | `z0bm1c-on.out` 237 to 248 |
| s2061 | PASS, 641.6 s | `k2061-on.out` 217, 221 |
| s2063 | PASS, 523.8 s | `k2063-on.out` 112 to 144 |
| s2057 | PASS, 457.1 s | `k2057-on.out` 269, 273 |
| **s2066** | **FAIL, 322.0 s, 2 findings, by the game** | `k2066-on.out` 139 to 143 |
| s2233 | PASS, 213.5 s, 3 of 3 (2380, 2381, 2382) | `k2233-on.out` 80 to 93 |

**s2066, what happened.** Friend a got stage 45 at 03:11:19.250 and it was credited to b. The simulator had a's order for Rolf's second walk at 19.265. At 19.357 b's page wrote stage 50, and its trackerScript ended Grerid's life (`night/k2066-on-s2066-server.log` 896 to 903). The script does that only when both Rolf and Grerid are said to have arrived, so b's page was told so for both within a tenth of a second. Rolf spoke 1582 units before his stop and Grerid lies 1676 units from her goal. The quest went on to 100: a walk is skipped, nothing stops. It looks like finding 1475 (an old arrival meets the next order), **but which path told it is not proven**: the server log does not carry dropped repeats. The two files the engine mend touched have nothing to do with walks (read). The same scenario passed on 65b8c54f and on 36aaf16f6, so it comes and goes; how often is not known. A green replay alone would be a pass on the second try, and will be written as that. Note on OT3-3047.

**What the mend costs, by reading:** after each program linked late, every kept draw is drawn in full once, as on live. In the tour of 25 minutes on the engine before that was 6 programs in all (`livetour/out/rc-page.log` 8 to 273), so about 6 single frames; no frame-time claim here hangs on it. It is not measured.
**The same count says something about finding 826 (OT3-2219):** its mend was to spare the 25 or so programs of the first world frame, but the hidden context goes quiet only at frame 1, and the count of spared programs was still 0 at its first report (`s1010-crash-client.log` 240 and 453). So the freeze of the first world frame is probably not mended. Live has it too; no line hangs on it. s2093 has not judged it, and the release notes must not claim it.
**Before that: head `2a19fb31d`, 12-24 23:44 UTC (from 22:24 on `4dbd5fc74`).** The third mend acts on Krish alone, so what stands below stands for it too. Only s2069 and 2211 played on `4dbd5fc74`. What stands in them from `36aaf16f6` is kept as history and is not green for the new head.
**What of the runs on older heads still speaks for it** (the writer's rule, by the server logs): the changed code is reached only when an NPC's stay in another cell ends (`world.fact_delta_unrestorable`, `home`) or when a copy
walks into another cell (`phase.variant_rehome` with two different cells, `escort_crossed`, `rest_crossed`, `variant_left_cell`). A run with none of these lines stands. Of those looked at: s2167, s2234, s2240, s1102, s2156, s2239, s2172, s1885, s2059, s2031 and parts 2205 and 2320 of s2235 have none (in the four from s2172 on only the copy's world changes, not its cell), nor have the kept logs of the gate, s128 and o128.
**With such lines, so to be played again or marked "older server, touched":** 2211 in s2235, s2061, s2062, s2066, s2057, s2063, s2233, s2237, s2238; and s2058, which has never passed and plays behind the production build, as before. The pipelines and the memory hour measure the engine, which is the same.

| | Line | What must stand in the log | Log, line | Green? |
|---|---|---|---|---|
| 1 | Gate on the release head: **one round** | once `==> 40 passed, 0 failed over 1 lane(s)` and `journey=0 s170=0 s241=0`, every one on its first try, WebGPU, script classes 1, no retry. **It asked for two rounds in a row until 12-25, 04:05 UTC. The maintainer's decision, for this release only, passed on by the coordinator:** "we don't need double run, remove that" (typing errors mended), read by the coordinator as one round instead of two (`DEPLOY-YES.md` 28 to 30). It is a decision, not a pass: point A of the goal still asks for two in a row and stays open | **`98b03052f`: the one round: 40 of 40, s170 and s241 PASS**, 12-25 05:48:03 to 07:02:51, one lane, `HARNESS_RETRY=0`, no second attempt in it, classes 1, 86 game clients on WebGPU, 0 WebGPU errors, no `loop_stalled` in its server logs (`final-night4-98b03052.out`, `gate-98b03052-1/journey.out` 1145, 1189; `s170.out`, `s241.out`: there the harness prints no renderer for the clients, as in the rounds before). On `36aaf16f6`: round 1: **40 of 40**, s170 and s241 PASS, 12-24 18:24:55 to 19:40:08 (`final-again2-36aaf16f.out`; `gate-36aaf16f-1/journey.out` 1190); round 2: **40 of 40**, s170 and s241 PASS, 19:40:10 to 20:55:09 (`gate-36aaf16f-2/journey.out` 1190) | **GREEN** for one round, as decided; not a pass of two in a row (before: green for 36aaf16f6) |
| 2 | s128 and o128 | mean sim/real 0.95 or more, never under 0.8 for 30 s, loop p99 under 100 ms, no crash, 0 crossovers and nothing lost after the new login | **On the production image `c4d8fb39bdb6`, 12-25 12:30 to 12:43: s128 PASS**, sim/real mean 1.000, lowest 1.000, loop p99 32.4 ms, longest frame of the simulator 118 ms in the window and 0.53 s while everybody came in, 81 of 81 stages read back after the new login; **o128 PASS**, 1.000, lowest 1.000, 34.4 ms, 113 ms and 0.30 s, 73 of 73 read back. In both 128 of 128 bots there and moving at the end, no crash, 0 crossovers, no `loop_stalled`; 128 players, classes on, compressMessages off, 30 shown (`soak-xmas/prod-40fbfa0f/{s128,o128}/verdict.txt`, `01_*/soak.out`, `crowd-prod.out`). Bots on the laptop, not browsers; the bots' own program comes from another checkout, `a95dad1c1`. Before that, the runs named for `98b03052f`, on its engine and simulator but **with an older server**: s128 PASS: sim/real mean 1.000, lowest 1.000, loop p99 32.3 ms, no crash, 0 crossovers, 81 of 81 stages read back after the new login; o128 PASS: 1.000, lowest 1.000, 34.7 ms, no crash, 0 crossovers, 73 of 73 read back; no `loop_stalled`; 128 players, classes on, compressMessages off (12-25, 07:03 to 07:16; `soak-xmas/final-98b03052/{s128,o128}/verdict.txt`, `01_*/soak.out`). On `36aaf16f6`: s128 (Seyda Neen 70, Balmora 46, four quest cells 12) **PASS**: sim/real mean 1.000, lowest 1.000, loop p99 33.6 ms, no crash, 0 crossovers, 81 of 81 stages read back after the new login; o128 (all 128 in Seyda Neen) **PASS**: 1.000, lowest 1.000, 34.5 ms, no crash, 0 crossovers, 73 of 73 read back (12-24, 20:55 to 21:08; `soak-xmas/final-36aaf16f/{s128,o128}/verdict.txt`, `01_*/soak.out`) | **GREEN since 12-25 12:43, on the image that ships.** It was not green before: crowd-final.sh runs the server inside the image openmw-mp:h58edf8bd, and that has none of tonight's three mends (OT3-3047, OT3-3506, OT3-3528). (Seen by the coordinator; I had called it green without looking where the server came from. Every other run this table rests on starts the server from the checked-out folder, read in the harness, the gate script, s170 and the rehearsals: `testhost.mjs` or `server.mjs` of its own `dist/`; that of `98b03052f` has the three mends.) |
| 3 | Every run placed before the production build | a whole PASS for each run of "The order of the night" below, as it stood in 592f61a7e at 12-24 18:35, when the conditions were written; each red row of the quest matrix looked at. A red by the scenario counts only after its mend has played green. A run taken off the list is marked "taken out" with the reason, never green; line 3 is then green only if the maintainer has agreed to it | **taken out, with the maintainer's own yes (12-24, about 21:27 UTC, passed on by the coordinator, `DEPLOY-YES.md`):** s2205 in clear weather, s1714, s1871, s1751 and s2032. They play after the go-live, are not green, and the lines of the announcement that hang on them stay out until then. No other run is out; 2211 in s2235 stays by name. **Red and open: s2069, the memory hour, red on 4dbd5fc74 (23:43). A cause is found and mended in the head; NOT GREEN until its whole hour has passed on engine `be12f705c669`: **played there 12-25 10:35 to 11:37 and red again: every memory limit held, the frame at home did not (15.4 to 21.2 ms). Line 3 is NOT GREEN.** s1010 was red on `22f0b0387992` (a crash) and is a **PASS** on `be12f705c669`, 02:03. If it is red again, only the maintainer can answer, and an answer is written down as a decision, not as a pass.** **2211 of s2235: PASS on 2a19fb31d**, 23:53. Also open: s2062 (22:20, 41 of 43 steps, by reading both the scenario's; replay about 01:20); s2200; the table below. **s2062: PASS on 58edf8bd4. s2066: FAIL on 58edf8bd4, by the game. On `c67dfdd5e`: s2066, 4 short (to stage 50): **four of four PASS**, 04:03 to 04:17, 2 whole: **both PASS**, 04:17 to 04:29; s2062 **PASS**, 04:40; s2242 **FAIL by the game**, 04:33; s2061 **PASS** on `98b03052f`, 05:31; s2063 **PASS** on `98b03052f`, 05:40; s2057 **PASS** on `98b03052f`, 05:48; s2238 **PASS**, 04:48, stands on `6fdbbb6f9` by reading; s2235 `____`; s2237 `____`; s2233 `____`. The single runs on `98b03052f`: s2200 **PASS**, s2201 **PASS**, s2241 **FAIL by the scenario** (2067 passes, 2412 and 1602 not judged), mended twice, then **PASS**, 3 of 3, 12-25 11:43; the others `____`. On `6fdbbb6f9`: s2242 **FAIL by the scenario**, 04:53, on `583dfd775` **NOT JUDGED**, 05:05, on `98b03052f` **PASS**, 05:19; s2066 whole **PASS**, 04:59; s2062 **PASS** on `583dfd775`, 05:13** | **NOT GREEN** (s2069, red again at 11:37 for its frame time, the quest matrix, which was interrupted after one plan, and what has not played) |
| 4 | Rehearsal on a copy of the real data | the data opens in the release, nobody ends up worse off | **Opens: yes.** A read-only copy of the live players' and world databases, 12-24, 21:15: started by the server code of 36aaf16f6, before and after 54 characters, 1,223 facts, 416 cells, 0 unreadable; the start alone changed no character (`rehearsal-real-36aaf16f6.txt`). The healing of 2467 touches nobody (`korst-real.txt`). **Worse off at the login: nobody.** On a second read-only copy of 21:36:47 UTC, with the maintainer's yes, 55 of 55 characters signed in twice on the server of 36aaf16f6, login repairs on, script classes on (`login-rehearsal-real-36aaf16f6.txt`): 51 untouched, 0 repaired, 0 exceptions, 416 cells unchanged, the second login changed nothing. Four changed, and the tool itself says **NO** for three of them, because it calls every loss it cannot explain a problem. Read by hand: two had died long ago and never stood up, their wait of 60 s is ended and they stand up; one of level 1 had saved maxima that are too high for its attributes, magicka 280 to 240 and fatigue 160 to 150, which is what the original gives; one gets fatigue 120 to 160 by the same rule. The live build has the same wait and the same rule for the maxima (read in the code of both). Not shown by it: the simulator, a real page after the login, mail, friends and parties. **For `4dbd5fc74` by reading, not by a run; there is no third copy:** the two commits write no fact, no character and no cell. `sendHomeAgain` (`worldstate.ts` 2373 to 2383) reads the home cell through the same `cells.get` as everything else and sends one message; the other
change (3665 to 3670) only decides who hears of a crossing. The one new thing on the disk's side is that a home cell may be opened where it was not before, and opening tidies old rows as every opening does; all 416 real cells were opened by the same loader above, 0 unreadable. **And the third mend, `6377b732e` (5 lines in `escort.ts`, `partWays`), by reading as well:** it works only on a walk that is going on in the running server, and there is none right after a start; when Krish's walk ends for a player before the castle door, it writes the same record as before, after about 4 s instead of 120. No code that loads or repairs a character or a cell is touched. **For `c67dfdd5e` by reading; there is no third copy, by the maintainer's answer:** one login repair is wider (2126, OT3-3506). In the real rehearsal above the old rule touched nobody. Live does not file this script's state (page 2126), so whoever stood in that part of the hunt would have been touched: by reading nobody stood there at 21:36 UTC on 24 December. 32 made-up characters, on 36aaf16f6 and on `c67dfdd5e` (`login-rehearsal-tracker/c67dfdd5e/result.txt` 18 to 21, 52): 5 come out different, all by this rule and as wanted; the ten controls have no change in their records; the second login changes nothing; 0 repairs failed. Not shown: whoever has entered the hunt since, the simulator, a real page | **GREEN** for the server of 36aaf16f6, and it stands for `4dbd5fc74`, `2a19fb31d`, `819c85c6c`, `58edf8bd4`, `c67dfdd5e` and `6fdbbb6f9` **by reading** (the last mend writes nothing and is not asked at a login) |
| 5 | Script classes on | s1749, s1726, s723 and s2196 PASS, `scriptClasses = true` in each log | s1749 **PASS** on `98b03052f`, 08:04 to 08:06; s1726 **PASS** on `98b03052f`, 08:07 (`z9ask-on.out`, `z9caius-on.out`, `scriptClasses = true` in both); s723 **PASS** on `98b03052f`, 08:12 to 08:18; s2196 **PASS** on `98b03052f`, 08:07 to 08:12 (`z1siege-on.out` 47, `z1ship-on.out` 47) | **GREEN**: four of four, each on its first try |
| 6 | Production images | `build-prod: done`, no test hooks, phase tables with a stamp without `-dirty`; the server inside the image has the three mends of the night (`talk_next_door`, `filedByPage` and `walk_ordered` in its `dist/server.mjs`); engine hash `39084345aa81` known for the pin; **the game code of that commit is that of `98b03052f`**, or lines 1 to 5 do not speak for it | 12-25 12:29: engine `opentes3:prod` 10:48 and server with simulator `opentes3-mp:prod` 12:29, both labelled `40fbfa0f671a`, checks passed, the three mends in it; between `98b03052f` and `40fbfa0f6` only three docs and one test differ (`git diff --stat`). The image's own suite: red twice by faults of two tests, green on the third try with those two test files mended; nothing of the game changed | **GREEN** (the pin itself is set in the live config at the deploy: line 8) |
| 7 | Server suite on that commit | 0 failures in the first run, `tsc` 0, Lua runner 0 failures | **`40fbfa0f6`, 12-25, ended 09:12:52 UTC: 10,743 passed, 0 failed, 0 cancelled, 248 skipped; `tsc` 0; Lua runner 7,175 passed, 0 failed** (`suite-40fbfa0f6.out` 2, 9, 112, 129). The upgrade rehearsal is skipped inside the suite and was run by itself behind it: 23 passed, 0 failed, 0 skipped, with the first start on the live build's data, the rollback and the release again (`suite-40fbfa0f6.log`, near its end). The `.out` names `refuseddrop2168.test.ts` under "failed in the first run": that is one test marked as still to do, the known gap 2168 (OT3-3293, January), and it fails as marked, the second time too; it is not among the passes and not a new failure. Skipped, by reason: 205 long tables that run only when asked for; 20 the rehearsal, run by itself; 23 for a tool, a shader bake, root, the git history or a long run by hand, none of which this machine or the suite has | **GREEN** for `40fbfa0f6`; it holds for the images only if they are built from that commit (line 6) |
| 8 | Dry run | host pre-flight ok, 0 errors in the config check, the pin is the hash of line 6, disk and memory enough | 12-25 12:30, `deploy-dry-40fbfa0f6.out`: host pre-flight ok, both images are commit `40fbfa0f671a`, engine `39084345aa81`, about 87 GiB free and 1.1 GiB plus 5 needed, no end in an error. **Not in that log:** the config check (a dry run only prints its command, `deploy-compose.sh` 547), the check of the compose switches (printed as well) and the memory (looked at by the smoke test, which a dry run does not start). The coordinator reports 0 errors and 2 warnings; no log of it read yet: `____` | **open** |
| 9 | The live server | healthy, backup possible, nothing changed since the dry run; a log with its hour | 12-25 12:30 and 12:53 UTC: old version up, healthy, 0 players, 88 GB free; config check with the new pin and the six release values 0 errors, 2 warnings; `backup ok: 16 dbs` in the deploy (`deploy-40fbfa0f6.log`) | **GREEN** |

**Outcome, 12-25.** The nine lines were NOT all green: line 3 is red for s2069's frame time (15.4 to 21.2 ms at home after an hour of travel, memory level) and the quest matrix was played at 134 of 772 party plans. The second reader never gave a green verdict. The coordinator put both to the maintainer in plain words, with findings 2625 and 2587, and the maintainer decided to release ("Yes", then "release it now"). It is a decision, not a pass: s2069 stays red and its cause is open.
**Live since 12:56 UTC:** commit `40fbfa0f6`, engine `39084345aa81`, deploy exit 0, all host and single-player gates passed, simulator ready once, no error event in the first log, nobody in the game at the swap, 61 characters before and after (`deploy-40fbfa0f6.log`).

**Beside the nine lines, no line of its own:** six times the server's loop stood still for 2.0 to 3.8 s in the runs of 12-24 on this laptop (`server.loop_stalled`: s109 twice, s120, s405, s2069, and Bloodmoon's end, `z0last2`), three of the five runs from
gate round 2. Those runs passed or were red for something else, and s128 and o128 have none. Nobody can read or write while it lasts. **The cause, looked for on 12-24 (OT3-3495, January; `~/opentes3-work/logs/loop-stall-2026-12-24/`):**
a seventh, in s2062 at 22:15:30 (3357 ms), is **measured: this laptop's disk.** The server's main thread stood for 4.04 s with 0.03 s of CPU, in 98 of 99 looks waiting for the file system's journal (`watch.out` 7), and two test programs without any of
our code, writing to the same disk, stood until the same moment, 4.3 and 4.5 s (`probe-disk.out` 17, `probe3.out` 9). For the six it is a **conclusion, not measured.** The disk was slow that whole day (mean wait 14 to 44 ms in the ten minutes of each stop,
29 ms over the day, `sar`), so the mean alone proves nothing, and for s2069's, at 14 ms, it speaks for the disk least. The server writes on its main thread, on live as well; no such line in seven days of live logs and a much
faster disk there are the coordinator's reading, no file of it seen here. Not known: what held the simulator for 2.66 s in the same stop. After the deploy: look for `server.loop_stalled` in the live log.
(Lines of 13, 20 and 60 s in that folder's `stalls.txt` come from runs of the test suite, not from a game.)

**The go/no-go table.** New aim (the maintainer, passed on by the coordinator on 12-24, 18:31 UTC): ready for the deploy on Christmas morning, go/no-go about 08:00 UTC on 12-25, announced at night.
So this table and the last count are made at **07:00 UTC on 12-25**, from what has played on `36aaf16f6` by then.
**The last column is no evidence for the deploy.** What stands there is played only after it; a PASS that comes later is entered there with its hour and never moved to the left.

| Point | Played by 07:00 UTC on 12-25: result | Not shown by then | Verdict at 07:00 | Played only AFTER the deploy (no evidence for it) |
|---|---|---|---|---|
| A gameplay | gate: **one round only on this release, by the maintainer's decision (line 1): `____`; two in a row on the release head: not shown, open** (both rounds were 40 of 40 with s170 and s241 on `36aaf16f6`, an earlier head); s2057 (main quest, acts 1 and 2, two friends) PASS; quiet loading (s1713, s1831): `____`; suite on the production commit: `____` | `____` | `____`; the full sweep and the waiting tickets keep the point **open** in any case | class proof: `____`; gap list: `____`; full sweep, from 12-26: `____` |
| B every quest | party quests played and passed: `____`; s2061 PASS (22:12), s2062 red (22:20, 41 of 43); solo: `____`; two strangers: `____` | coverage: 30 of 81 rows had no run on 12-23: `____`; act 3 as a whole (s2058); the guilds' first contracts | `____` | s2058 s2060, the ends of the three stories, the main quest's twelve, the rest of the matrix: `____` |
| C crowds | s128 PASS, o128 PASS, isolation PASS in both (0 crossovers; journal, globals, disable, additem in both; enable, kill, lock in s128 only; unlock in neither) | 200 players, which the goal asks for; quests finished in a crowd; blockers, killers and thieves in a game | **open**, whatever the 128 runs say | 200 players: `____` |
| D browsers | Chrome: `____`; Firefox, joining only: `____` | Edge; the browser's own folder dialog (nobody but a person can click it) | `____` | Firefox with s98 and s80: `____` |
| E speed | processor's half and memory: `____` | integrated graphics: no machine | `____` | `____` |
| F release | production images checked: `____`; dry run: `____`; rehearsal on the real copy: the data opens and is whole, 55 of 55 characters sign in twice and nobody ends up worse off (line 4) | `____` | `____` | the live check after the deploy: `____` |

As planned on 12-23, for a release at 22:00 on 12-25: A gate and quiet loading yes, sweep and waiting tickets no; B solo and party if they fit their slots, two strangers 234 of 772 plans, coverage no;
C speed and isolation yes, the rest no; D Chrome mostly, Firefox joining only, Edge no run; E the processor's half and memory yes; F yes, with the maintainer. The slots named below for 12-25
are the old ones; this order replaces them.

**The order of the night** (a992a486599a3b880, 12-24, its second version; its estimates, they hang on the end of the crowds, about 21:13). All on 36aaf16f6, script classes on.

| About (UTC) | What plays before the deploy | Ended, result |
|---|---|---|
| 18:25 | gate, two rounds; then s128, o128 | both rounds green, 19:40 and 20:55; s128 PASS 21:02; o128 PASS 21:08 |
| 21:15 | pipelines in four settings, s2200, s2201, s2167, s2234, s2235 (2211 only), s2066 | pipelines: the shipped list accepted in all four, 0 failed: high with HDR 241 of 241, low 134 of 134, high 231 of 231, igpu 150 of 150, 21:08 to 21:20, WebGPU errors 0, in Chrome on the Arc (`rc-36aaf16f/p1hdr.out`, `p2low.out`, `p3high.out`, `p4igpu.out`, line 58 each); s2200 **red**, once more: `____`; s2201 **red**, 21:31, 564.0 s: 15541 passes, 15542 is not judged, the player had died of two blows in the caverns and was sent to Seyda Neen, because a login gives a level 1 character back its own 30 health, which the scenario had raised to 515 (`z0troll-on.out` 88, 101; `night/s2201-...-server.log` 609, 723 to 744). By the scenario, not the game; mended in 231615f8f and f0703d16e, once more: `____`; s2167 **PASS**, 21:34, 160.6 s, 3 of 3 verdicts (`z1kill-on.out` 73 to 76), its first whole pass; s2234 **PASS**, 21:39, 294.5 s, 3 of 3 (`z0way-on.out` 109 to 112); 2211 **red**, 21:55, 255.2 s, by the game (`z0krish-on.out` 106 to 111): the server gives Krish back, the page is not told; plays once more with three questions about the way round (48a24a3b0; a way round does not make it green): **red three times**, 22:30, 532.1 s (`z0krish2-on.out` 76, 88, 97, 130): the friend 20 s behind has no Krish and gets him by leaving the caverns for 15 s; who left the castle and came back, late or at once, has none and gets him only by a reload of the page. **With the first two mends, on `4dbd5fc74`, red again**, 22:32 to 22:41, 557.3 s (`rc-4dbd5fc7/k2211-on.out` 126, 151, 162, 195): the friend 20 s behind has Krish back after 4 s, but 1,490 units down the way, where he stays because the friend stands still at the door (he follows from about 570 units); when the friend came near him, he followed and the door opened. Who left the castle still has none until a reload: nobody was beside him, and the server kept that walk for 120 s. The third mend, `6377b732e`, is read by the second reader without a finding, not built. **How the replay is judged** (the coordinator, 12-24, 22:38 and 22:41 UTC; a427cc947): the friend who stood beside him at the door goes through at the first try after 20 s; .1, the friend who was further behind: he waits where he last saw you, you go back for him inside the caverns, and the door opens; .2 and .3: he is there within 30 s of the page being in the caverns. A way out of the caverns or a reload is a fail. **On `2a19fb31d`, with all three mends: PASS**, 23:44 to 23:54, 577.5 s, first try, no retry, WebGPU, classes on (`rc-2a19fb31/k2211b-on.out` 123, 132, 138, 145, 149): .4 at the first try, Krish 123 units away; .1 the door opened for the friend 20 s behind, and they did not have to go back for him this time; .3 back at once: there after 5 s, with nobody left beside him in the hall, which is the third mend; .2 back late: the server had him home after 124 s, the old rule, there after 3 s. In it by the scenario: stage 75, the eight trolls, the way up in short jumps; s2066 **PASS**, 22:01, 329.6 s, first try, 0 WebGPU errors, the loop never stood still: stages 15 to 100 by play, 70 and 80 with them; the ceremony before it by hook, some ways by a jump (`z0rist2-on.out` 59 to 116, 138, 142) |
| 22:00 | s2061 (Tribunal, second half) and s2062 (Bloodmoon, first half), two friends | s2061 **PASS**, 22:12, 30 of 30 steps, first try, 652.4 s, 0 WebGPU errors, the loop never stood still (`z0trib2b-on.out` 58 to 221): the champion's duel, the night's assassins, one ash storm for both, Sotha Sil, the end of Almalexia with her band for each, both pages started again, Azura. Not by play: the first half of Tribunal, `TR_Assassins` 80, `TR_ShowPower` 70 and `TR_Blade` 80 by hook, the blade given, Almalexia switched on once in the High Chapel, the walks, and four subjects the people did not offer and the scenario taught (lines 91, 92, 110, 128, 166, 167); s2062 **red**, 22:20, 504.7 s, 41 of 43 steps without a finding, no retry (`z0bm1b-on.out` 58 to 261). Two steps red: `BM_SkaalAttack` 10, the second friend was greeted by Tharsten with another line than the one before the siege (130); `BM_BearHunt1` 60, Rolf was not on the first friend's page for 60 s, after 55 had been set by hook (193). By reading, both are the scenario's, not shown until the mended file (71d176673) has played whole, about 01:20: `____`. Rolf: the scenario waited for him in a list that holds the friend's own cell only
(`actors.lua`, `ownActors`), and the server had him in the next cell, -21,23 (server log 3199); that the page drew him is the scenario's author's word. Tharsten: the scenario took the last thing heard after half a second, a voice line or nothing yet; what it heard was not printed. All of Korst's steps, red in the afternoon, pass |
| 22:35 | s2241 s2033 s2221 s2224 s1713 s1831 s2186 s1801 s2191 s2280 (s1751, s1871 and s1714 taken out, line 3) | 12-25, by 08:04: s2033 s2221 s2224 s1713 s1831 s2186 s1801 **PASS**; s2191 s2280 **red**, then **PASS** once more at 10:07 and 10:05; s2241 **red** twice, then **PASS** at 11:43 |
| 23:50 | s1749, s1726 | 12-25: s1749 **PASS**, 08:06; s1726 **PASS**, 08:07 |
| 12-25 00:00, asked for about 23:10 | s2069, the memory hour | the trial of ten minutes, 12-24 21:51, 699.7 s: **FAIL**, no reading of the graphics memory (the harness; mended in a18d29694, not seen working yet). The engine's memory at home rose 653, 653, 717, 717, 781 MB over 20 places, not level at the end; one more step of 64 MB is over the limit. Peak of the tab 1025 of 1100 MB, wasm heap 1536 MB throughout (`z0tour10-on.out` 61, 67, 74, 80, 87, 88, 91). **The hour, on 4dbd5fc74, 22:41 to 23:43, 3752.3 s: FAIL** (`rc-4dbd5fc7/z0tour-on.out` 309, 312; the server's third mend does not touch it): engine memory in use at home 653 to 1101 MB (limit +160), page scripts 157 to 278 MB (limit +60; it swings between 157 and 339 and falls again), peak of the tab 1440 of 1100 MB, at 55 min. In use every five minutes: 653, 653, 781, 781, 845, 845, 909, 909, 909, 1101, 1101, 1101, 1101. **Not shown to level off:** the last 16 minutes are flat, but the number moves in steps of 64 MB, never falls, and stood still for 13 minutes before as well; at the mean pace of the hour, 7 MB a minute, 16 minutes fit into the last step of 128. The heap of 1536 MB never had to grow. Graphics memory level (781, 781), read in every round; frame at home 16.1 ms first, 19.5 last, no WebGPU error. The cells known do not rise at all, the objects known hardly after minute 20: so it is not simply new places. Cause: open |
| 01:15 | the Firefox image, its two pipeline settings, s241 in Firefox | 12-25: high: list accepted, 231 of 231, 0 failed, 08:24 (**s2093 itself FAILED** by its smoothness limit, OT3-3548, see above); low: list accepted, 134 of 134, 0 failed, 08:27, s2093 PASS; s241 **red** by the harness, 08:29; its replay **PASS**, 08:48 |
| 01:35 | on WebGL2: s118 s206 s207 s425, s1719 (s2205 in clear weather taken out, line 3); on WebGPU: s1011 | 12-25: s118 s206 s207 s425 s1719 **PASS** on WebGL2, 08:38; s1011 **PASS**, 08:43 |
| 01:55 | s2196 s723 (s2032 taken out, line 3) | 12-25: s2196 **PASS**, 08:12; s723 **PASS**, 08:18 |
| 02:20 to 03:55 | quest matrix: front-party, front, party, some 95 minutes, 10 fewer than first planned; the last party count before the build about 03:55 | 12-25, 08:48: **interrupted for want of disk at 08:54**, 1 plan played, 1 pass; it goes on since 09:00: the six named first are through (four through, one more with a wrong note, one not judged), the rest: `____` |
| 04:00 | production images; then the suite on that commit and the dry run (the coordinator's plan) | `____` |

**Behind the production build, so no evidence for the deploy unless the line has ended by 07:00:** first s2218 s2220 s2187 s2230 (the lines of the release notes that hang on the first three wait for them); the class proof's other scenarios (78 on its list; s1749, s1726 and s723 of them play in the night); s2060 s725 s2058 s2147 s1711 s2232 s2229
s1983, s2093 as a loading test, s2094 s2223, s1719 on WebGPU, s1613 s1997 s1716 s2222; the ends of the three stories and the main quest's twelve; s2002 s1010; the guilds' first contracts; s1886 and the other named ones;
s1313; Firefox with s98 and s80; the rest of the matrix and the gap list.

**The three stories, two friends, as of 12-24, 18:35 UTC:** acts 1 and 2 (s2057, on the head), Red Mountain and the end (s2059, on e3469d9bd) and Hircine's Hunt to the last gate (s2063, on cafd3f71b) have passed on builds
that count. Three were each red once: act 3 (s2058, 39 of 40 beats then; played again on 98b03052f: PASS, 40 of 40), the second half of Tribunal
(s2061, 24 of 29) and the first half of Bloodmoon (s2062, 28 of 40; Korst's part has since passed in s2240). Those two are the largest pieces of story without a whole pass; they play again before the build: s2061 **PASS** as a whole (12-24 22:12 UTC, 30 of 30), s2062 red once more (22:20 UTC, 41 of 43).

### A. Gameplay

| Part | Run, slot (UTC), length | The line that counts | Seen before | Result |
|---|---|---|---|---|
| Gate, run 1 | `gate40.sh <worktree> <name>`; 12-24, begun 18:24:55 on 36aaf16f6, `gate-36aaf16f-1`; about 70 min | first line `renderer webgpu script classes 1`; `GATE <name> END ... journey=0 s170=0 s241=0`; `==> 40 passed, 0 failed over 1 lane(s)` | twice on `2dd6c723` (12-02). With classes ON on `fa9f1157`: 34 of 40 | **40 passed, 0 failed, 0 skipped**, 19:31:47; s170 PASS (365.1 s), s241 PASS (118.2 s); `GATE 36aaf16f-1 END 19:40:08 ... journey=0 s170=0 s241=0`; no retry, 86 clients on WebGPU, 0 WebGPU errors, `scriptClasses = true` in all 40 (`gate-36aaf16f-1/journey.out` 1146, 1190; `s170.out` 120; `s241.out` 71). s170 and s241 asked for WebGPU, but their pages did not report which renderer ran |
| Gate, run 2 | the same, straight after, `gate-36aaf16f-2` | the same | the same | **40 passed, 0 failed, 0 skipped**, 20:47:01; s170 PASS (350.7 s), s241 PASS (118.0 s); `GATE 36aaf16f-2 END 20:55:09 ... journey=0 s170=0 s241=0`; the same 40, no retry, 86 clients on WebGPU, 0 WebGPU errors, `scriptClasses = true` in all 40 (`gate-36aaf16f-2/journey.out` 1146, 1190; `s170.out` 112; `s241.out` 71) |
| s170 with classes ON | in both gates; it can switch them on since `c2a9eb0a2` | `script classes ON: [mp] script classes: ...` for each player | with classes ON never; PASS without on `fa9f1157`, 368.8 s | run 1: ON for the host and for the guest, also after the guest's new login (`s170.out` 63, 74, 110), PASS; run 2: the same (`s170.out` 62, 73, 100), PASS |
| s1246, stolen goods keep their owner | 12-24 14:15, alone, 5 min | `PASS  s1246-` | never run | `____` |
| Full sweep | on the released commit from 12-26 (the coordinator, 12-23); one lane needs days | `==> n passed, m failed over ...`, and a reason beside every FAIL | `2cdbf4ea` (12-02): 392 passed, 75 failed, from 40 scenarios | `____` |
| No urgent or high defect open under OT3-1063 | Plane count on the day | open = every state but Merged, Shipped, Cancelled | 12-23 06:35: 358 awaiting a run, 6 in progress, 3 waiting for a decision | `____` |
| Urgent defects that need a run of their own | s1719 (OT3-1842), s2033 (OT3-1908), s723 (OT3-2776), party rows eb_pest co_10 tr_shrinedead (OT3-2872), `swarm.ts` with 100 bots (OT3-2244); on the release list (12-25 08:30, `rc-final-goal.txt`); s723 in the class proof; the rows on 12-24 20:45; `swarm.ts` after the crowd slot of 12-24 | their PASS; `KILLS <plan> <record> A <a> B <b> of <n>` for the rows (being written; without it a green row does not show it); `swarm.ts`: main thread at most 110 % of a core with the fixed probe at most 2,000 us, `onRivalBusiness` under 5 % | s1719 PASS `2e333f58`; s2033 5 of 6 verdicts on `60271e3a`, 550 and 652 among them, and 6 of 6 on `65b8c54f` (12-24 11:42), and it stays on the release list: 550 and 652 are played on the release head on 12-25, s2033 there: `____`; s723 FAIL with classes on, PASS off, `1152f3dc` | `____` |
| Loading in is quiet: no fight | s1713, 2 min; night of 12-24 | `PASS  s1713-quiet-join` | `2e333f58` (12-22) | `____` |
| Loading in is quiet: no sound | s1831, 2 min; night of 12-24 | `PASS  s1831-` | `0bc4bf81` (12-22) | `____` |

**The gate pair on the release head is played with three scenario files that are newer than the head**, by the coordinator's word: `s207-private-fight.mjs` from d410cf2d3,
`s432-upload-refusals.mjs` from f6d935d7c and `s241-new-player-to-friend.mjs` from 053b6de88. Engine, server and Lua are 36aaf16f6 (`overlay.txt` and the first lines of the gate's log say it). The pair began when s432 and s241 had each passed alone.
**Two rounds before it are no gate rounds**, red in scenarios whose own question or stand-in was out of date:

| Round, begun (12-24, UTC) | Result | The red one | The mend, scenario only | Alone with it |
|---|---|---|---|---|
| 16:22, stopped at 17:02 (`STOPPED-round-36aaf16f-1622-s207`) | 24 PASS, 1 FAIL | s207: "two characters with the same facts in -2,-9 hold 3 peer phases (they must share one)". It counted the whole region; since finding 1587 every character has facts of their own in the two cells next door as well | it asks for exactly 1 in the fullest cell; that both hold equally many facts there is still asked first | PASS, 142.2 s, 17:05, "omwmp_phase_max_per_cell = 1 (in the region: 3)" (`gate-36aaf16f-s207alone/journey.out` 69, 74) |
| 17:05:57 (`NOT-A-GATE-36aaf16f-1705-s432`) | 39 PASS, 1 FAIL; s170 PASS (380.5 s), s241 FAIL (33.0 s) | s432: it waited for the file name "Bloodmoon.esm" in the upload page's note. The page's texts changed with findings 2159 and 1715 and name the expansion. s241: "Nothing this server needs is in that folder" (`notgate-s241.out` 56). The folder the scenario hands to the page lists no files, and since finding 2158 the page looks for the three files by listing the folder | it asks for the new texts: which expansion is not in the folder, and for a wrong file its name and how to get an unchanged copy. s241 hands the page a real folder of the browser's private storage, so the page's own search runs | s432 PASS, 55.7 s, 18:22 (`gate-36aaf16f-s432alone/journey.out` 53 to 68). s241 PASS, 118.0 s, 18:24 (`gate-36aaf16f-s241alone/s241.out`). **The browser's own folder dialog is not covered by any run:** a headless browser cannot click it |

Until 2026-12-23 06:33 `gate40.sh` set neither the renderer nor the classes, so it played WebGL2 without them. The older gates in this file
are such gates unless they say otherwise. The rehearsal on `fa9f1157` took 94.7 min for the 40 scenarios on WebGPU (machine not idle) and
8 min for s170 and s241.

**Point A is open, sweep from 26 December.** The waiting tickets on 12-23 at 07:10 UTC ([TICKETS-TO-RUNS.md](TICKETS-TO-RUNS.md)): 358 urgent and high.
114 of them have no scenario (113 since 361 counts as proven on the server); for 96 of these nobody has been asked for a beat. 70 more have a scenario that is on no list. Nobody has said that these will close.
Finding 1360 (scripted walks) is not proven before s2156 and s2065 pass. On `65b8c54f` (12-24) s2156 failed through 1361 and passed with the second mend (63f55d636) laid over it; s2065 did not reach a verdict on 1475 at first and passed at 09:41 UTC.

Two defects stay **unproven**, and no run is planned that would show them: 900 (OT3-2111, goods on a bought pack animal; it takes two days of the world clock,
96 minutes of play, and nothing can move that clock) and 1453 (OT3-2720: after one player's lost fight Almalexia strikes the next one during her speech; s1941 passed on
`65b8c54f`, but it keeps both friends alive). A third, 690 (OT3-1972, Dagoth Ur's doors after a relog), has a run: its first mend never took effect in the
running game, and s2031 saw the doors shut on `65b8c54f` (12-24, 09:36 UTC). The second mend is 9767b429d; seen right in s2031 on `e3469d9bd`, 12-24 15:18 UTC, VERDICT 690 PASS.

**Played on the release build, 12-24** (WebGPU, script classes, asset pack and the settings of the head in every log, 0 WebGPU errors, one lane, no retry). The engine is the same in all four
builds; the server was built four times:

- `109ab2100`, 12:29 UTC.
- `e3469d9bd`, 13:14 UTC: with 2465 and 2466, two rules that touch only Mehra Milo and Gothren.
- `cafd3f71b`, 15:12 UTC: with 2467 (somebody a script moves on from a cell a quest had brought them to; old records of seven named people healed at the login), 2468 (the prize of Hircine's
  aspects) and the config check's number 128.
- `36aaf16f6`, 15:28 UTC, **the release head**: three more names on that list of the login, Mehra Milo, Garding and Brallion; nothing else. Sinnammu
  Mirpal was looked at too and stays off it (the coordinator, 12-24). This is the image the gate runs on.

What an older build showed counts for the head where the later mends do not touch it, with the build named beside it. That is read in the diff, not played (the coordinator for the second
build, the scenarios' author for the later ones):

- **Counts, on 109ab2100:** s2237, s2238, the way back alone in s2239, the 39 good beats of s2058.
- **Counts, on e3469d9bd:** s2239 with the killer leading, s2059, s1885, s2031.
- **Counts, on cafd3f71b:** s2240, s2063. The three names play in nothing that passed there.
- **Played on the head itself:** s1102 and s2057 (they play Mehra), 2320 of s2235, s2172, s2233, s2156 and 2205 of s2235, PASS. 2211 of s2235 was not judged at 16:22 and is red by the game at 21:55. s2066 was red by the scenario; the mend of 2461 is shown, and at 22:01 the whole scenario is a **PASS**, stages 70 and 80 with it. s2061 is a **PASS** at 22:12, s2062 is red at 22:20 (41 of 43). To come: s2058. The gate, the crowd runs and the matrix are played on the head itself.

| Run (UTC) | Build | Seen right | Not right, or not judged | Log, line |
|---|---|---|---|---|
| s2237, 12:36, PASS, 236.7 s | 109ab2100 | 2464 (`TR_ShrineDead` 60 by Dulni's own script), 2464105 (Rigmor to the pen, `BM_Trial` 105), one player alone | none | `rc-109ab210/z0sent-on.out` 123, 124 |
| s2093, 12:39 and 12:41, FAIL twice (the prepared-pipelines check, high with HDR and low) | 109ab2100 | no entry refused so far: `failed` 0 | **not judged:** 51 of 241 and 14 of 134 were done at the only look, and the run through Balmora covered 919 and 922 units ("nothing was tested"). Not proven. It plays again behind the gate, mended (a walk of more than 1,000 units): `____` | `p1hdr.out` 54, 59; `p2low.out` 54, 59 |
| s2057, 12:54, FAIL, 609.4 s, 41 of 45 beats without a finding | 109ab2100 | acts 1 and 2 of the main quest by two friends | **the game's: Mehra still says "follow me" after her walk (2465)**. The scenario's: Huleeya left behind, because the friends were moved away 10 ms before his copy stood (two beats); Divayth Fyr, who asks for one pair of boots and saw two. Hooks set the stages, the later beats rest on them | `z0act12-on.out` 123, 133, 156, 228 |
| s2058, 13:00, FAIL, 477.8 s, 39 of 40 beats without a finding | 109ab2100 | act 3 by two friends, first run ever | **the game's: the friend who stood by never has Gothren's vote (2466)**. And the simulator stood still once for 3.5 s at 12:55:01, in its Lua (3,460 of 3,465 ms): **open, cause not known**, being read. Not the only long frame of the simulator: on this build also 1.37 s in s2057 (between 12:47:55 and 12:48:27) and 1.18 s in s2238 (about 13:19:14), the other three runs under 0.7 s; on `e3469d9bd` 1.59 s in s2061 (half minute to 14:02:56), 1.22 s in s2057 (to 13:38:54), 0.54 s in s2062, under 0.4 s in s1102, s2239 and s2059 (`worst=` of the half-minute lines in the server logs). The whole story once more: **PASS on 98b03052f**, 12-25 11:50 | `z0act3-on.out` 236; `verdicts.txt` |
| s2059, 13:08, FAIL, 506.7 s, 7 of 8 beats without a finding | 109ab2100 | Red Mountain and the end by two friends, first run ever | Dagoth Ur's first form: the scenario did not know the server's line for his death, mended in 7b2d2b03e. **The doors to the Heart are not judged**; played again: PASS on e3469d9bd and on 98b03052f | `z0red-on.out` 93 |
| s2239, 13:13, PASS, 278.0 s | 109ab2100 | the way out of 2466 without the mend: the friend goes back alone, kills Gothren, six votes | none | `z0goth-on.out` 85 |
| s2238, 13:21, PASS, 467.0 s | 109ab2100 | three of the main quest arrive for one player alone and their own script writes the stage: Huleeya (`A1_7HuleeyaInformant` 20), Sinnammu Mirpal (`B2_AhemmusaSafe` 40), Falura Llervu (`B3_ZainabBride` 47) | none. Not played: the roads, and the walk where it stalled (four snaps) | `z0walk-on.out` 101 to 103 |
| s1102, 13:27, PASS, 206.3 s | e3469d9bd | **2465:** Mehra walks and A reaches `A1_10_MehraMilo` 50 by her own lines, without the seam. 1990 | B, second to come, gets her last line at once and skips stage 10 (known, page 2465) | `rc-e3469d9b/z0mehra-on.out` 113 to 115, 125 |
| s2239 with the killer leading, 13:31, PASS, 260.1 s | e3469d9bd | **2466:** six votes for the friend at the first visit | none | `z0goth2-on.out` 80 |
| s2057 again, 13:40, PASS, 490.2 s, 46 of 46 beats; played again on the head, below | e3469d9bd | **acts 1 and 2 of the main quest by two friends**, from the package to Moon-and-Star, each beat done by one and credited to the other, kept after a relog; Mehra's walk (2465), Huleeya and Divayth Fyr in it | none. By seams: the walks between places and some goods | `z0act12-on.out` 269, 273 |
| s2059 again, 13:48, PASS, 483.3 s, 8 of 8 beats | e3469d9bd | **Red Mountain and the end by two friends:** both struck the Heart, left it, met Azura and hold her ring, also after a relog | none. By seam: Wraithguard, and the walks | `z0red-on.out` 149 to 154 |
| s2061, 14:05, FAIL, 999.4 s, 24 of 29 beats without a finding | e3469d9bd | second half of Tribunal by two friends, first run ever, without a finding in the beats of 471 (credit across stages), 1000 and 1002 (one ash storm for both, by the lever of the one who had not powered it), 1003, 1410 (Azura after both pages started again) | five beats red: Karrod did not come back after the day, so no duel (`TR_Champion` 70, 80), and `TR_Assassins` 85. Cause named by the coordinator: a new test world begins a month before the day `DaysPassed` counts from, the live world is far past it (OT3-3462, January). Mended in 546f9fde4 (31 days of rest first); the replay on 36aaf16f6 shows it for all five: PASS, 12-24 22:12 UTC, 30 of 30 steps (`rc-36aaf16f/z0trib2b-on.out` 78 to 129, 217) | `z0trib2-on.out` 94, 99, 115, 119, 133 |
| s2062, 14:22, FAIL, 1064.8 s, 28 of 40 beats without a finding | e3469d9bd | first half of Bloodmoon by two friends, first run ever | twelve beats red. Eleven wait for Korst Wind-Eye outside: the scenario had skipped the line that sends him to the lake (mended in c704fdce1). The twelfth, Rolf Long-Tooth (`BM_BearHunt1` 25), said goodbye at once; the scenario's author puts it down to the Korst beat before it, which failed, so the friends never rested until night. That is a reading; the replay behind the gate has to show it: `____` | `z0bm1-on.out` 134 to 252, 193 |
| s2240, 14:32, FAIL, 10 of 14 beats without a finding | e3469d9bd | Korst goes to the lake, and after the fight in the Greathall he stands outside in the village, for both friends | **the game's, finding 2467: after the second friend's login their page never put Korst up again**, while the first friend saw and spoke with him. His move from the lake had been filed as if the lake were his home. So his lines for `BM_SkaalAttack` 100 and `BM_Ceremony1` 10 and 20 are not to be had, and hooks set them. The scenario's share: that friend died several times, back in the game with 30 of 515 health among werewolves a hook had left alive. On cafd3f71b: PASS, below | `z0korst-on.out` 69, 92, 112, 120, 138, 160 |
| s2063, 14:41, FAIL, 550.4 s, 18 of 19 beats without a finding | e3469d9bd | Hircine's Hunt by two friends, first run ever, to the last gate | **the game's, finding 2468:** the aspect's body took the amulet of Strength with it, so one friend ends the story without it, also after a relog. On cafd3f71b: PASS, below | `z0bm2-on.out` 107, 119, 140, 141 |
| s2240 again, 14:54, FAIL, 759.5 s | e3469d9bd | the way out of 2467 without the mend: into Korst's hut and out again, and he stands there | 2467 as before: not after the login, a second login, leaving the cell and coming back, or a login in the Greathall | `z0korst2-on.out` 116, 131, 142, 149, 161 |
| s1885, 15:06, PASS, 775.6 s, first try | e3469d9bd | **1444 for Krish, all four parts:** the peace on record at the first visit (14:57:06.170, Fight 30) and at the second (15:04:16.235), no blow on B before or after the relog. **2463:** the order of his script came from the page at the first visit. 1784: the simulator 4 blows, 51.4 health, the page by itself none | none. This stays a result of e3469d9bd: a server build with more mends follows, and its author reads nothing in it that touches Krish | `z0peace-on.out` 70, 77, 116; `z0peace-on-server.log` 684 to 687, 1248 |
| s2031, 15:18, FAIL as a whole, 4 of 5 verdicts, first try | e3469d9bd | **690** (both doors to the Heart open for A after a relog, and for B, who was elsewhere, beside A), 692, 693, 694; of 887 the look after a relog in the chamber: the Heart is gone | 887 on the visit in which the script hides the Heart: the server puts it back (page 887). Looks only, after the end of the main quest: the coordinator decided on 12-24, 15:15 UTC, that 887 waits for January; it stands in the known problems, and the run is not repeated for it. 690, 692, 693 and 694 count, the run as a whole is no PASS | `z0ends-on.out` 77, 80, 105, 124, 134 to 139 |
| s2240, 15:24, PASS, 360.2 s, 16 of 16 beats, first try | cafd3f71b | **2467, for new characters:** Korst stands outside for both friends after the second one's login; `BM_SkaalAttack` 100 and `BM_Ceremony1` 10 and 20 are then had by his own lines, without a hook | not shown: the healing of old records at the login, which had nothing to heal here (no `phase.moves_refiled`). On the copy of the live data of 12-24 it has nobody to heal either: 0 of 54 characters (`korst-real.txt`), so it stays proven by tests alone | `rc-cafd3f71/z0korst3-on.out` 120, 151, 166, 175 to 179, 205 |
| s2063 again, 15:33, PASS, 532.6 s, 19 of 19 beats | cafd3f71b | **Hircine's Hunt by two friends to the last gate; 2468:** each holds one amulet of Strength after the aspect's death, also after a relog | by seams: the stages before the hunt. Not played, server test only: the aspects of Speed and of the Hunt, and a prize taken from the body by hand | `rc-cafd3f71/z0bm2b-on.out` 108 to 114, 140, 144 |
| s1102 again, 15:37, PASS, 205.5 s, first try | **36aaf16f6** | 1990; 2465 as on e3469d9bd; Mehra stands in the Holding Cells for A alone, and B still has her in the library after a relog | as on e3469d9bd: the second player skips stage 10 | `rc-36aaf16f/z0mehra2-on.out` 113 to 130, 149 |
| s2057, third time, 15:44, PASS, 451.1 s, 46 of 46 beats, first try | **36aaf16f6** | **acts 1 and 2 of the main quest by two friends**, whole, with Mehra's flight to Holamayan (beat 37) for both, kept after a relog | not looked at: whether she still stands in Holamayan after a login there (the two log in elsewhere). No old record was healed in either run | `rc-36aaf16f/z0act12b-on.out` 210 to 214, 268, 272 |
| s2235, part 2320 alone, 15:47, PASS, 175.1 s, first try | **36aaf16f6** | **2320:** the aspect that was chosen stands there, though the line died in Hircine's last words and the page was loaded anew; red without the mend (65b8c54f, 12-24 morning) | `BM_WildHunt` 82 by hook. The barrier of Aesliip and the Puzzle Canal, the other two cases of 2320, are not played. Parts 2205 and 2211: to come | `rc-36aaf16f/z0hirc-on.out` 59 to 64 |
| s2066, 15:47 to 16:01, **FAIL**, 794.6 s, 4 findings, all by the scenario | **36aaf16f6** | **The second walk (2461), yes:** Rolf's way back over the edge was taken for both friends (`phase.rest_crossed`, server log 898); he spoke 0 and 21 units from his first and second stop; no `variant_left_cell`, no `variant_stale`. Stages 15 to 60 for both friends by play, and after the hook at 70 the Spirit Bear (75) and Korst's thanks (100); the login afterwards and the stranger without a finding | **Not shown: 70** (the third way and the werewolves: the scenario had put one friend 560 units from Rolf, and his script holds him when somebody is more than 500 away) **and 80** (the heart: the same script writes it only after its own 70, and that was a hook). `BM_Ceremony1` 100, the evening hour and the trips between cells by hook too. The other two findings: a limit of 134 units for the two bodies, the script looks within 200. Mended in 045ca45dc, scenario only; once more behind the crowds: ____ | `rc-36aaf16f/z0ristaag-on.out` 77 to 140 |
| s2172, 16:05, PASS, 259.2 s, first try, 3 of 3 verdicts | **36aaf16f6** | **630, 2424:** each of Raven Rock's four spriggans rose twice by her own script, never by the server's rescue, no order refused, and stayed down after the third death. Three of the four got their second order 7.0 to 7.6 s after the first, which is what 2424 lost. The last death wrote `CO_10` 30, Unel Lloran's talk 40 | One player alone, script classes on. `CO_10` 20 and `ColonySide` by hook, blows by hook, the way to the bar not played. The seed grove's five (`BM_Trees`), the Rite and the forest's spriggans are not in it | `rc-36aaf16f/z0grove-on.out` 54 to 157 |
| s2233, 16:09, PASS, 225.2 s, first try, 3 of 3 verdicts | **36aaf16f6** | **2380:** the owner of the Redoran stronghold is indoors, and house and street door still stand for the friend in the yard. **2381:** the owner signs out, the roof goes, the friend falls 1,037 units and loses nothing; a fall of 900 units costs 28 of 155 before it and after it. **2382:** the hired companion falls 1,040 units and loses nothing. All three were red on 65b8c54f | The stronghold by hook; street door, hatch and ways not played. Tel Uvirith, Raven Rock, an owner who walks or teleports away, and summons are not in it | `rc-36aaf16f/z0roof-on.out` 58 to 93 |
| s2156, 16:13, PASS, 240.9 s, first try, 2 of 2 verdicts | **36aaf16f6** | **1360, 1361:** two strangers at different legs of the walk each saw their own Fargoth go to all seven places and home, and the stump was filled for both. No order dropped in the server's log | The clock moved to 23 by hook, the lookout by hook | `rc-36aaf16f/z0watch-on.out` 58 to 96 |
| s2235, parts 2205 and 2211, 16:22, red as a whole, 506.2 s: 2205 PASS, 2211 not judged | **36aaf16f6** | **2205:** the friend who heard Almalexia from 542 units off sees her, her body and the band; both have the band and both leave the Clockwork City | **2211: nothing shown.** Krish did not follow. By the logs the scenario had moved both friends about 2,100 units up the way by 16:21:31.83, half a second before his order to follow took effect (16:21:32.34, held back by the talk), and an escort sets out only once the leader has been near him (`aifollow.cpp`, some 384 units). That is my reading, not played. `TR_SothaSil` 20 and `BM_FrostGiant1` 75 by hook. Once more: ____ | `rc-36aaf16f/z0last2-on.out` 46 to 128; `z0last2-on-server.log` 728 to 773 |

**Four scenarios whose earlier runs must not be read as a pass** (asked for by the coordinator, 12-24; every line checked in the log):

| Scenario | What has really been played | What may be said | On 36aaf16f6 |
|---|---|---|---|
| s2201 "Every kill counts" (1554) | once, on `60271e3a`, 12-23, **red**: two trolls in one second counted right (15542 PASS); the reload was not judged (15541), the count had moved before the page was gone (`m2once-on.out` 64 to 68) | the scenario was mended (566f23b84) and has not played since | 21:31, FAIL, 564.0 s: 15541 PASS, 15542 not judged, the player died first (the scenario, see the night's table). A whole PASS: `____` |
| s2200 striking back (1615, 1616) | once, on `60271e3a`, 12-23, **red**: the thief's bounty went from 1 to 41 for striking back (1615); 1616 passed (`m2back-on.out` 61, 62). By 461193e2a the thief had died just before that blow, so the scenario had a share in it | a second mend of the game and of the scenario, 461193e2a, is in 36aaf16f6; **no run has shown it** | 21:22, FAIL, 99.3 s: 1616 PASS; 1615 says 1 to 41 again and is **no verdict**: the server had the thief's death at 21:21:45.281, the simulator wrote the assault at 45.609 (`z0back-on.out` 64, 65, 72, 136). Scenario mended in a7c15605e; 1615 stays open. Once more: `____` |
| s2167 killed and gone (1430) | twice on `65b8c54f`, **both red**. First: nothing judged. Second: 2 of 3 passed (14302, 14303); the third part asked for something the scenario no longer asks (43058c7fc) (`n0kill.out`, `n0kill2-on.out` 71 to 74) | **no whole PASS before the night of 12-24.** That the quest hears of the kill was seen (14302), with the page loaded anew, not by the door | **PASS**, 12-24 21:34, 160.6 s, 14301, 14302 and 14303, first try, classes on (`z1kill-on.out` 73 to 76). The way by the door was too quick for the server to have anything to play (line 60); the page loaded anew played the death once |
| s2232 companion (1062) | four times on `65b8c54f`: without the mend not judged, red, red; **with the mend of 1062 laid over the simulator one PASS** (`n0copym1-on.out` 124) | seen on 65b8c54f with the mend, not on the final build | 12-25, behind the dry run, if there is room: `____` |

**Seen on `60271e3a`, 12-23** (logs in `rc-60271e3a/`; WebGPU, classes on, 0 WebGPU errors). They show that the fixes work there and prove nothing for the
release head. The scenario files of s2132 and s2193 were newer than the images.

| Scenario | Findings | Result | Lines | Before, on the same build |
|---|---|---|---|---|
| s2169 | 1460 (OT3-2661, urgent) | PASS, 1 of 1, 168.0 s | `e3-on.out` 90 to 92 | |
| s2193 | 1527 to 1530 (OT3-2744, 2747, 2748, 2758) | PASS, 4 of 4, 184.2 s | `n0laid2-on.out` 86 to 91 | 3 of 4: 1530 not judged, the test's window was too small for the inventory (`n0laid.out` 82 to 87) |
| s2132 | 1302, 1303 (OT3-2432, 2444) | PASS, 2 of 2, 138.6 s | `n6world4-on.out` 69 to 72 | 1302 failed twice (`m4small-on.out` 232, `n6world3.out` 64). Both times the scenario: first its own way of dropping a thing (`31b90e46e`), then the thief was killed before the third drop (`n6world3.out` 114 and 115: `player.death` and `respawn.sent` at 07:06:27; mended in `38c4e8237`) |
| s2033 | 550, 552, 652, 743, 903 pass; 746 not judged | FAIL, 5 of 6, 440.1 s | `m2restart-on.out` 53 to 87 | |

s2033: the server never heard that the pack rat was told to stay, so there is no verdict on 746. For 550 the character had 2 quests, 3 topics, one kill and a
bounty of 40 to lose, and had them all on the second computer.

**Seen on `65b8c54f`, 12-24** (logs in `rc-65b8c54f/`; WebGPU, classes on, 0 WebGPU errors, with the mends of 2213 and 1062; message compression not switched off, so not as shipped).
s2035 and s2036 had never run; s2132 passed on `60271e3a` without 2060. They prove nothing for the release head.

| Scenario | Pass | Red or open | Lines |
|---|---|---|---|
| s2035, 06:00 UTC, FAIL, 512.8 s | 466 467 468 704 760 762 812 | 683 red: the slave B had bought was gone from B's screen beside the leader. 708 red: Falura no longer followed A after a door and a login. **709 printed PASS and is not proven:** the page showed the slave following, the server had refused that very order (`actor.dropped`, "follow claim without the conversation", `n6people-on-server.log`, 06:05:31.937), and he stayed behind; 683 comes after it with the same slave | `n6people-on.out` 114 to 126 |
| s2036, 06:09 UTC, FAIL, 284.0 s | 695 801 808 986 | 1159 red: the reward was on the page after the reload, the server's record was at least 47 s behind and had it at the next login. 767 open, not red: the log shows the companion followed to Balmora (`phase.escort_rebound` 06:11:08.534, `phase.escort_crossed` 06:12:00.970), and the check asked for too long a walk | `n6road-on.out` 97 to 106 |
| s2132, 06:14 UTC, FAIL as a whole, 162.1 s | 1302 1303 2060 ("PASS SO FAR") | nothing red among the findings: the run's last check met five server lines (`state.implausible_gain`) about the extra health the scenario gives A. 1530 is not judged here: the things are laid down by `Player->Drop`, the way round that finding | `n0crouch-on.out` 73 to 80 |
| s2156, 06:33 UTC, FAIL, 428.3 s | none; "B's begins at the tree while A's goes on" was right | 1361 red, and the game's fault: both strangers' Fargoths stopped at the third of seven places, their orders dropped with `why=rate`. 1360 red through the same stop only | `n0walk-on.out` 125 to 139 |
| s184, 06:31 UTC, PASS, 127.6 s | the first three places of the same walk: counts for 1474 (his first step after his copy stood up), says nothing about 1361 | | `n0walk-on.out` 71 |
| s2156 again, 06:54 UTC, PASS, 246.6 s, with 63f55d636 laid over the build | 1360 1361 | none | `n0watch-on.out` 132 to 138 |
| s1886, 07:07 UTC, PASS, 156.6 s | 1182 1184 (no verdict lines; the scenario fails if a part of either is wrong) | 1956 is not judged here, though it is the only scenario near it: Ragash had been neither given anything nor moved by the friend's own quest. Its mend (b544a2a6d) is newer than this build too. It has a server test with made-up tables only (`lentdeath1956.test.ts`), by its author's word as well | `n1keep-on.out` 70 to 80 |
| s2165, 06:58 UTC, FAIL | none; no finding hangs on it. Three readers looked at its 24 pictures and saw nothing wrong | red by its own picture check, mended (463b3f365), not played since | `firstten-on.out` |
| s1885, 07:10 UTC, PASS, 550.0 s | 1784 (VERDICT), 1180 (B kept Krish after A had killed him) | **1444 is red for Krish, though the run passed** (for Spurius it passed, s1743; two later runs of s1885 are below): he struck B ten times right after his talk, and the server never filed the calm (`n0twice-on-server.log`, 07:18:12 to 07:18:44). The scenario tops up B's health and does not look at it | `n0twice-on.out` 72 to 112 |
| s1935, 05:59 UTC, PASS, 205.7 s | 1146 (no verdict line) | none | `n8moved3-on.out` 66 to 75 |
| s2022, 08:15 UTC, FAIL, 235.2 s | 735 913 914 915 1120 | 1890 red: of eight things out of a basket the first was told as gained before it was taken. The page leaves the first 0.2 s open on purpose; January (OT3-2932) | `n0basket-on.out` 130 to 135 |
| s1885 again, 08:04 UTC, PASS, 616.1 s, with 3341ebe09 and d754510ea | 1784 | **1444 printed PASS and is not counted:** nobody was struck, but the server had dropped the calm (`out_of_reach`, 08:12:55.221) and had no peace on record | `n0krish-on.out` 122 and 158, `n0krish-on-server.log` |
| s2236, 08:55 UTC, PASS, 124.5 s | 1463: his second walk was ordered 14 s after the first; he came within 70 units of the second place, and 30 was written there | not judged: at the moment 30 is written the player's copy of him ends, and in the last look he stood by the fort's gate, 4,700 units from the player. His words opened all the same (picture). By the code he stays there (his walk ended in the cell where it began); no step is lost as far as read; OT3-3451, after Christmas | `n6messenger-on.out` 50 to 62, `walk.json` |
| s2034, 09:24 UTC, FAIL, 254.4 s | 434 765 1125 | 429 431 1122 1126 red, 530 not judged, all five by the scenario as its author reads it (mended in 8be659221) | `n6bars-on.out` 90 to 97 |
| s2034 again, with the mended scenario, 10:35 UTC, FAIL as a whole, 268.8 s | 429 434 530 765 1122 1125 1126. For 530 the fourth cast was the first to reach the man, 208 to 189 health | 431 not judged: the spear was up 2.3 s after the cast, and the old fault lasted 2 s; Lua runner only | `n6fight-on.out` 95 to 102 |
| s2223, 09:27 UTC, PASS, 175.4 s | 2074: 1.1 s of waiting for files in four steps, 10.6 s without the mend in the same run (not judged at 05:56, the files were here already) | the journeys to the two towns are not played | `n6slow-on.out` 71 |
| s2031, 09:36 UTC, FAIL, 536.9 s | 692 693 694 | **690 red, as expected:** the mend that takes effect (9767b429d) is newer than this build. Both doors to the Heart are shut after A's relog, and for B, who was elsewhere. 887 not judged: A died at the Heart (scenario, mended in 54f193cc7) | `n6maze-on.out` 109 to 113 |
| s2065 again, 09:41 UTC, PASS, 290.5 s | 1475: Uryn walked 60 s, seen at 49 places, to the ore and on to the place where he speaks | 2270 is not judged here: the leader stays outside on purpose | `n6uryn-on.out` 100 to 103 |
| s1885, third time, 09:42 UTC, FAIL, 756.3 s, with the server's files up to ad73e9a03 | 1784; **of 1444 the second visit:** the peace is on record 0.2 s after B came in (`world.hostile_calmed`, 09:51:40.150), and no blow from Krish after it, before the relog or after | **1444 red on the first visit:** six blows on B, 09:45:31.876 to 09:45:44.226. That is finding 2463, whose mend (863579f42, engine) is not in this build: seen right on `e3469d9bd` ("Played on the release build"). 2462 is not shown either: no order had to wait | `n6peace-on.out` 126 and 165, `n6peace-on-server.log` |
| s448, 08:35 UTC, FAIL, 196.6 s | 1837 2070 | 1832 not judged: the scenario's gateway had no owner (mended, not played since); it passed in s2147 on this build | `n0shared-on.out` 72 to 74 |
| s2210, 08:24 UTC, FAIL, 160.8 s | 1880 | 1881 (locked hatch) and 1972 not judged | `n0hatch-on.out` 64 to 66 |
| s2210 again, with the hatch's key, 10:27 UTC, FAIL, 149.8 s | 1880 | 1881 not judged: the scenario's limit is wrong for this hatch. The simulator took her down with A within 0.1 s (10:25:58.791 and .891), and 0.2 s after going down A stood upstairs again, she with A; why is not known. 1972 not judged, by the scenario: its question to the page was a syntax error (mended in a1105c69b; the first run had the same). She was 88 units from A in the river, on the page too (line 112) | `n6hatch-on.out` 107 to 116, `n6hatch-on-server.log` |
| s2210, third time, with that question mended, 10:39 UTC, FAIL, 176.4 s | 1880 | 1881 not judged, the same limit. 1972 not judged: 7 usable looks of the 10 it needs, for she sets off seconds after A and the count is over too early (scenario). What little there is looks right: drawn 96 ms behind her (the line is at 223), no change of stroke | `n6swim-on.out` 62 to 68 |
| s1102, 08:27 UTC, PASS, 223.9 s | 1990 | none | `n0mehra-on.out` 75 |
| matrix rows `bm_skaalattack` and `hr_attackrethan`, party, 09:56 UTC, stopped by hand at 10:23, no verdict; with the server's files up to ad73e9a03 | 2462, by the server's log: four orders said too early were held and given once each, in order, for the player and again for the friend; none dropped | `bm_skaalattack` has no result: its plan waited for somebody the quest had killed. The Arena is not shown | `n6early-on-server.log`, 09:58:40.964 to 09:58:41.250 and 10:04:22.713 to 10:04:22.964 |
| s2175, 10:44 UTC, FAIL, 321.4 s | 1441 (behind a door and over a cell's edge), 1443, 1505 | 1442, the game's: Botrir was asked along on the dead line and never came over to 13,8. The server took the claim; the simulator had it 2812 u from the player and he did not move | `gap2175-on.out` 105 to 108; `gap2175-on-server.log`, 10:41:28.577 to 10:41:30.919 |
| s2082, 10:51 UTC, PASS, 98.0 s | 393, 1102 (one row, one locked), 1106 (typing while the other side offers), 1107 | not in it: lists past the 60th stack (1102), a friend who changes cell while you type (1106) | `gap2082-on.out` 58, 59, 63 |
| s2191, 10:52 UTC, PASS, 104.5 s | 1501, 1502 (a ring put into a chest) | not in it: a thing dropped or sold on the dead line (1502) | `gap2191-on.out` 57 to 72, 75 |
| s2041, PASS, 124.2 s | 518, at three spots beside the bed in Drarayne Thelas' house | 519 is **not** judged: the run passes only if nobody falls out of the world, so nobody had to come back | `gap2041-on.out` 55 to 63 |
| s2081, demo world, PASS, 189.5 s | 1100, 1101, 1105, 1108 (behind an open window) | not in it: a notice that comes behind the loading screen or with the join (1108) | `gap2081-on.out` 28 to 36 |
| s2018, 11:01 UTC, second run, PASS, 110.5 s, with the scenario mended in ed7c92ae0 | 598: gear, potion, quick key and map note, after the reconnect and (without the potion) on a fresh page | the first run (10:56 UTC) was red on the potion; the scenario most likely looked too early (read). Not in it: a daily power, a skill book | `gap2018b-on.out` 53, 60, 63; first run `gap2018-on.out` 54 |
| s1801, 11:04 UTC, PASS, 119.5 s | 554 (a worn helmet the player made), 555 (the creation window), 556 (a skill point) | not in it: quick keys to made potions and spells, a page closed in the next seconds (554); a jail term, a rest (555); a level-up, a bought spell, a cure (556) | `gap1801-on.out` 52, 59, 62 |
| s448 again, 11:07 UTC, FAIL, 181.9 s | 1837 2070 | 1832 not judged, by the scenario again: the run had the old file, without its mend 6fe6dd8cf | `gap448-on.out` 72 to 74 |
| s2036 again, 11:11 UTC, FAIL, 242.9 s, with the mended check of 767 | 695 767 801 808 986 | 1159 red as in the morning, for January (OT3-2292): the page is right after the reload, the server's record still has 0 belts and 5 shirts. At the next join it had the belt and the 5 shirts; the shirts left it 12 s later | `n6road2-on.out` 99 to 104; `n6road2-on-server.log` 765, 766, 818 |
| s2188, 11:27 UTC, PASS, 190.6 s | 1398 (a friend and another person who lose health out of sight), 1511 (6 sprays, all at a place in the world) | the engine had no bad number to refuse (0), so 1398's own guards were not seen at work: the mend of 1511 takes the cause away | `n0nan.out` 60 to 71, 75 |
| s2158, 11:34 UTC, FAIL, 389.6 s | 1378 after a reload (`13783`): Karrod attacks again, the server gave the order again at 11:32:48.858 | **1378 after a death: the game's, decided, January, OT3-3454:** A stood up in the throne room itself, and Karrod did nothing for 76 s. The scenario called it not judged, because it waits for A outside. After a Recall: not judged, the Recall never took in 8 tries under his blows (a guess: each blow broke off the cast). Won: not judged, he was not beaten in time | `n0k.out` 63 to 78; `n0k-server.log` 588, 589, 602, 670 |
| s2033, 11:42 UTC, PASS, 393.0 s | 550 552 652 743 746 903 | none. By hooks: things out of the barrel and the body, the potions onto the rat, the way through Mournhold, a bounty of 40 | `n0pet-on.out` 86 to 95 |
| s2060, 11:54 UTC, FAIL, 685.3 s, 23 of 25 beats without a finding | 2119 (the friend who was awake got no `TR_DBAttack`), 1001 (both friends see Almalexia after `TR_MazedBand` 100) | two beats red, causes found since. Step 15, `TR_ShrineDead` 60 not written (a seam set it): the game's share is 2464, the first friend's order to walk was dropped; the scenario's share is A's window left open, which held Dulni for two minutes, and a PositionCell in the middle of his walk. Step 2, another greeting for B: the scenario's, two lines have the same result and B carried the dart. Scenario mended in 1aecf77ab. Final build: `____` | `n0rest-on.out` 57 to 164, 68, 124, 189 |
| s2057, 12:32 UTC, FAIL, 563.8 s, 41 of 45 beats without a finding, WebGPU, classes on | acts 1 and 2 of the main quest by two friends, first run ever; a hook set the stage after three of the red beats | four beats red, put down to the scenario: the Dwemer box (new characters went in without health), Mehra's walk (asked once only; the next run showed that the game had a fault there too, 2465), Divayth Fyr (he has a greeting of his own for whoever carries the artifact), Mehra at Holamayan (48 was hooked before the change of cell that moves her). Mended in 3f3117db2 and 28d877bd5, the next run is under "Played on the release build" | `n9st2057-on.out` 76, 131, 200, 226 |

**Red on purpose, 12-24, 12:16 UTC, s2237, one player alone** (608.6 s, WebGPU, classes on, `red2237-on.out` 133 to 136): VERDICT 2464 FAIL (Urvel Dulni, `TR_ShrineDead` stays at 50) and
VERDICT 2464105 FAIL (Rigmor, `BM_Trial` 105; never nearer than 2317 units to the pen). Both were let go and wandered about; the server's log has the end of each following
(`red2237-on-server.log` 570, 1014) and no walk passed on. So the scenario notices the fault. The mend 53911178a is in the final build 109ab2100, where s2237 was the
first run of all: **2464 PASS, 2464105 PASS** (12-24 12:36 UTC, 236.7 s, engine 25e4da2b500a, WebGPU, classes and asset pack on, `rc-109ab210/z0sent-on.out` 123, 124, 134). Dulni wrote
`TR_ShrineDead` 60 by his own script (line 108), Rigmor walked to the pen (line 120); the server passed the walk on (`z0sent-on-server.log` 684).

**Red on purpose, 12-24, 09:00 to 09:20 UTC:** five faults whose mends are newer than `65b8c54f` were played there, to see that the scenarios notice them. Seen: 2300 and 2301
(s2234, `n6lever-on.out` 114 and 115), 2281 (s2234, `n6lever2-on.out` 77; its first try passed because the fault needs a click on door 6 first), 2205 (s2235, `n6ends-on.out` 136),
2320 (s2235, `n6hunt2-on.out` 87). 2211 was not judged, twice (`n6krish-on.out` 79; `n6krish2-on.out` 96, 10:31 UTC): the
second time Krish, hostile at a first visit without the mend of 2463, had come 11 blows long after the player, and then stood 1,154 units from the place where the scenario puts A; his script opens the door
within 512. The third try (s2235, 10:49 UTC, `n6krish3-on.out` 70 to 73 and 103) judged it. Second half red, as it should be: the player who left the hall by the scroll came back to the caverns and waited 60 s without Krish, who stood in
the hall (`n6krish3-on-server.log` 903 to 949). First half **not** red: the friend at the door was in the hall right behind the first, so a pass of that half on the final build says little; its proof stays `krishdoor2211.test.ts`. The final build needs both halves of
VERDICT 2211 green, but only the second counts as seen in a game. Their green runs belong to the release head: 2281 **PASS**, 2300 **PASS**, 2301 **PASS** (36aaf16f6, 12-24 21:39 UTC, `z0way-on.out` 109 to 111), 2205 **PASS** (36aaf16f6, 12-24 16:22 UTC), 2320 **PASS** (36aaf16f6, 12-24 15:47 UTC), 2211 **FAIL** (36aaf16f6, 12-24 21:55 UTC, `z0krish-on.out` 106 to 109). This time the scenario played it to the
point, and the game is red: the friend who had left the hall by the scroll was back in the caverns after 5 s and had no Krish on their screen for 60 s. On the server the mend did its work: he was given back to them at 21:54:34.063 and
stood there, following them, from 21:54:34.439 to the end (`rc-36aaf16f/night/s2235-three-ends-that-stopped-for-good-a1-server.log`). Their page was not told. The server writes that down itself at 21:54:34.066: `world.fact_delta_unrestorable`,
"back from a relocation … the next session places it" (`server/src/core/worldstate.ts` 2331, read). `krishdoor2211.test.ts` asks the server only, so it is green.

The three decisions: OT3-2331 (urgent, 20 invite codes an hour for the whole server), OT3-2804 (sneaking forward is Ctrl+W),
OT3-2032 (party members away from the leader do not share a world).

**How much of what was mended has been played** (counted 12-24, 07:21 UTC; the last count comes on 12-25 at 07:00 UTC, for the go/no-go). 484 findings are rated high or worse,
476 of them have a fix on the tip. The count is made by script from the findings' index, the scenarios, the logs and the lists; the titles were read, the pages were not.

| Of the 476 | |
|---|---|
| passed on 65b8c54f, not on the release head | 62: 45 with a verdict line of their own, 17 by a scenario that passed and names them or by a server log. For five of them (1062, 1360, 1361, 2213, 2461) the mend was laid over that build. 1430 counts by two verdicts of three; its scenario s2167 was red as a whole |
| not passed yet, planned on a list for the release head | 51 |
| not passed yet, on the list of 12-25 that plays as far as time allows (`rc-final-gap.txt`) | 113 |
| neither | 250: 8 were played on 65b8c54f and are red or open, for 9 a scenario that names them passed on an older build, for 55 there is a scenario without a pass, 178 have server or Lua tests only |

Three groups of the last kind are entered here as groups. Their numbers are the findings in [sp-with-friends](sp-with-friends/INDEX.md):

- **Crowd and load (33): proven by server test only, not seen in a game; open at the release head; named to the maintainer on 24 December.**
  511 513 515 516 610 612 618 658 659 710 1020 1021 1022 1023 1025 1027 1030 1037 1038 1039 1631 1634 1638 1763 1875 1877 1879 1950 1951 2030 2152 2155 2290
- **Server, deploy and admin pages (23): proven by server test only, not seen in a game; open at the release head; named to the maintainer on 24 December.**
  255 568 615 617 650 706 1630 1635 1639 1709 1710 1711 1815 1818 1819 1835 2035 2036 2038 2039 2071 2112 2131. (650 is proven on the server by the rule above.)
- **Characters from before the release (8): proven by server test only, not seen in a game; open at the release head; named to the maintainer on 24 December.**
  941 942 1494 1553 1920 1928 2125 2126

**Script classes** (runbook section 4) decide one config line and touch every point:

| Run, slot, length | The line that counts | Seen before | Result |
|---|---|---|---|
| `SKIP_GATE=1 HARNESS_RENDERER=webgpu scriptclasses-proof.sh <commit>`; 12-25 03:00 to 08:20; 70 scenarios. The gate's 40, s170 and s241 are left out only when both gates passed with classes on | `==> 70 passed, 0 failed` | the whole list never; s723 FAIL with them on, PASS off, on `1152f3dc` | `____` |
| s118 s206 s207 s425 on WebGL2; 12-25 08:20; 8 min | four PASS | with classes on, on WebGL2: not looked up | `____` |

### B. Every quest

Two proofs by two players, both wanted (the coordinator, 12-23): **"pair" in the goal is two strangers**; the party run stands beside it.

| | Solo | Two strangers (`pair`) | Two friends in a party (`party`) |
|---|---|---|---|
| Run | `--fast --model --modes solo` | `--modes pair --minutes 85`, blocks 1 to 4 | `--modes party --minutes 115` |
| Slot (UTC) | 12-24 18:55 to 20:45 | 12-24 22:50 to 12-25 00:25 | 12-24 20:45 to 22:50 |
| The line that counts | `MATRIX solo fast: {"defect":0,"company":0,...,"original":17,"open":0,"pass":755}; leaks 0` | the same for `pair`; `ROSE` on the second's rows | the same for `party`; `CREDITED` on the second's rows in the first ten plans |
| Plans it can reach | 755 (128 min on `fa9f1157`, 108 planned) | 234; blocks 5 to 7 (521 plans) have no slot | unknown: its length was never measured |
| Seen before | `fa9f1157`, classes OFF: 661 passed, 82 defects, 12 only after other plans, 17 original, 0 leaks | `f8a771dc` (11-23): 129 plans | never in a browser |
| **Result** | `____` | `____` | `____` |
| Leaks | `____` | `____` | `____` |
| Not played (`"open"`) | `____` | `____` | `____` |

| Part | Run, slot (UTC), length | The line that counts | Seen before | Result |
|---|---|---|---|---|
| Every stopped row explained | agent a7fe290b9635e9133, as the results come in | for each row: the fix and its PASS, or why the original game stops there too | 17 plans have no step the game data sets | `____` |
| No "not covered" row in FULLGAME-COVERAGE | the party matrix fills some; agent ad0558f420e3eebcf goes through the 30, as the results come in | the row names a scenario or plan with a PASS on this head | 30 of 81 rows not covered | `____` |
| **Party quests played on 36aaf16f6, and how many pass** (the number for the go/no-go; a stage set by a hook counts as played) | party matrix; the first line of `rc-36aaf16f/PARTY-COUNT.txt`, written anew after every slice, the first about 12-24 23:00 | the reasons of those that did not pass stand below that line | never counted on one head | `____` |
| Main quest and each faction line, start, middle and end for a party | party matrix; by written scenario see the table below | PASS on this head | see below | `____` |

All matrix runs need `S2073_PARAMS='&tier=low'`; classes are on by default. `"open"` counts what the clock cut off: anything but 0
means the 772 were not all played. 17 plans have no steps.
Of 88 plans played again on `1152f3dc`, 79 passed; still stopped: mv_traderabandoned, a2_2_6thhouse, tr_showpower,
tr_sothasil, tr_blade, bm_lycanthropycure, bm_frostgiant1, and after other plans c2_sunder and bm_tymvaul.

**The stopped rows of the class matrix of 12-23** (65b8c54f, script classes ON, solo, 48 plans, 0 leaks; agent a7fe290b9635e9133). 40 passed,
two more on their replay alone, six did not get through. "Runner" means that the game was not at fault. Logs: `rc-65b8c54f/matrix-on-main-server.log`
("main") and `matrix-on-rest-server.log` ("rest"). The mends of the runner and the plans are OT3-2599.

**Played again with the mends** (12-24, 04:46 to 04:52 UTC, 65b8c54f with 2213 and 1062, script classes ON, solo, `n0rows-on.out`; tables: the new
ones of finding 1061, both fabricants 4, `bm_werewolf_skaal2a` 2). Six of seven got through: tr_mhattack 110, bm_beasts 100, co_2 100, co_13a 60,
ms_battlebots2 20, bm_smugglers 100. **bm_skaalattack stopped at 20 twice:** the runner's fault. The page's mirror of the count names only the
record that died last; the guards felled another werewolf 0.24 to 2.3 s later, and the runner read 0 for the one before (server: `world.kill`
`bm_werewolf_skaal1d3` 1 at 04:47:47.125, `..1g3` at 04:47:49.432; `..1c3` at 04:48:46.402, `..1g3` at .645). The same stop on 12-24 at 01:25. In the
first try the journal went on to 20 by itself. Played twice more on 12-24: 05:06 past 20, then stopped at 25 by an old
plan (`n0skaal-on`); 05:33 stopped at 20 (`n0skaal2-on`): two werewolves fell 0.39 s apart (05:34:42.649 and 05:34:43.042), the mirror never named the
first, and the runner waited 339 s for a body the server had credited to the character, with the journal at 20 all the while.
**Then through from 20 to 95** (06:18 UTC, `n0skaal3-on`, runner of 154e535ec, 55 s): 10 and 20 set by hook, `skaalattack` 3 by seam; both
werewolves of stage 30 counted for the character (06:18:02.173 and 06:18:06.493) and the script wrote 30. The siege's seven were still alive there,
because 20 was hooked, and struck the character outside (27 refills). Not shown: the whole quest in one run, and the mended case itself (two dead within
one write of the mirror) in the game; the evening's matrix plays the quest whole. In tr_mhattack
all eight fabricants counted for the character, none was dead before the attack began, so the case of finding 1061 did not come up; stages 10, 20
and 25 were set by hook.

| Row | Whose fault | The line that says so |
|---|---|---|
| tr_mhattack 30 (twice) | runner; beside it finding 1061, in the game | main 22:35:34.027 to .035: all eight fabricants switched off for the character. The runner looked for them before it had begun the attack (`FabAttack` 1). Guards had killed three by 22:35:47 |
| bm_beasts 40 (twice) | runner | the script writes 40 and, a frame later, 50; the runner waited for the journal to read 40 |
| bm_skaalattack 25 | plan | main 22:33:03.578 `phase.capture` kill, `skaalwere6Script`: the quest itself kills the guard the plan wanted to talk to. Any living Skaal has the line |
| ms_battlebots2 20 (twice) | plan | rest 22:52:11.656 and 22:54:23.200 `phase.capture` disable: IgnatiusScript keeps two of the eight centurions away until `BotFix`, which the quest before sets. The plan had skipped that quest's visits. By reading, the server stores `BotFix` for the character (findings 130, 131) |
| co_2 50 | runner | page: "a Dialogue window was open after hroldar the strange gave up ...: closing it"; then rest 22:49:39.603 `busy_combat`. Hroldar begins this talk himself, and the runner shut it without looking at the stage. That the stage was written by then is inferred; no line shows it. The same again on 12-24 with 2213 (`p2213matrix-on.out` line 211) |
| co_13a 40 | the simulator stood still | rest 22:50:51 to 22:51:23, 33.6 s in one frame; the blows on Audmund fell into it. No fault of the quest: with the mend of finding 2213 it passed alone at the first attempt (`p2213matrix-on.out` line 244, 12-24) |
| mv_slavemule 101 (passed alone) | the simulator stood still | the same standstill: Rabinna died at 22:51:24.123, before the page had seen her follow, and her script counts only then. With the mend of 2213 it passed after two other plans (`p2213matrix-on.out` line 283) |
| bm_smugglers 90 (stopped 23 Dec 22:42, 24 Dec 01:36, 01:37, 02:44 and 02:46 UTC; through 23 Dec 22:43 and 24 Dec 02:48; with the mend through three times of three) | **game, finding 1062** | Saenus Lusius stood still at the entrance of the caverns on the page, so Gualtierus Spurius was not calmed. Simulator, "carried followers step aside" / "variant c:23705:3 re-homed to solstheim, gandrung caverns": 02:44:35.732 / .733 and 02:46:33.916 / .916, one frame, stopped; 02:48:41.206 / .242, two frames, through. The same in the four older tries: the three that stopped had both in one frame, the one that got through had not. In those three the character also died within three seconds of the jump, so they prove little alone. Mend 024ea69c3 (simulator Lua, peer image), played with s2232: doors with both lines in one frame froze him 10 times of 10 without it (`n0copy2-on.out`, `n0copy3-on.out`) and 0 of 6 with it (`n0copym1-on.out`). This quest with it: through to 100 three times of three (24 Dec 04:41 to 04:45, `n0smug4-on` to `n0smug6-on`); in the first both lines fell into one frame at the cave door (04:40:41.934 / .934), the case that had stopped it each time; in the others 38 and 22 ms |

**What the matrix does not show:** the way there, a fight at its real length, prices, any stage a hook sets (`seams` on the row).

**The lines by written two-player scenario.** Every PASS here is older than the code. "Planned" = on a list for the release head.

| Line | Start | End | Planned on this head | Result |
|---|---|---|---|---|
| Main quest | s444 s493 `bada13b8` | s446 `4af9ae17`, s963 `16cdd7c5`, s429 `bada13b8` | goal list; s492 s406 s860 s965 | `____` |
| Fighters Guild | s489 `bada13b8` | s495 `bada13b8` | goal list; s1120 s1121 (middle) | `____` |
| Mages Guild | s480 `bada13b8` | s496 `bada13b8` | goal list; s1430 (middle, never passed) | `____` |
| Thieves Guild | s481 `bada13b8` | s495 `bada13b8` | goal list | `____` |
| Imperial Legion | s482 `bada13b8` | s496 `bada13b8` | goal list | `____` |
| Imperial Cult | s483 s977 `bada13b8` | **no scenario** | goal list (start) | `____` |
| East Empire Company, Morrowind | s1147 `bada13b8` | **no scenario** | goal list (start) | `____` |
| East Empire Company, Bloodmoon | s987 `8093645c`, s1142 `bada13b8` | **no scenario** | s987 s1142 s462 (start, colony) | `____` |
| Blades | s444 s493 `bada13b8` | the main quest's | goal list | `____` |
| Temple | s484 `bada13b8` | **no scenario** | goal list (start) | `____` |
| Morag Tong | s485 `bada13b8` | s494 `bada13b8` | goal list (end); s485 s1162 s1163 | `____` |
| Ashlanders | s492 `bada13b8` | s490 `bada13b8` | goal list (end); s492 (start) | `____` |
| House Hlaalu | s488 `bada13b8` | s1182 `bada13b8` | goal list | `____` |
| House Redoran | s486 `bada13b8` | s1180 `bada13b8` | goal list; s475 (middle) | `____` |
| House Telvanni | s487 `bada13b8` | s1181 `bada13b8` | goal list; s1340 (middle) | `____` |
| Tribunal | s455 `bada13b8`, s458 `f694ab05` | s718 `f694ab05`, s719 `bada13b8` | s714 to s717, s760, s1450 to s1453 | `____` |
| Bloodmoon | s456 s720 `bada13b8` | s725 `f694ab05`, s726 `bada13b8` | s723 s725 s726 s1461 s1465 | `____` |

"Goal list" = `~/opentes3-work/rc-final-goal.txt`, 12-25 08:30 to 11:00, cut from its end when it runs over: quiet loading and freezes, the six ends, the
main quest, the first contracts. Rows with "no scenario" at the end can be proven by the matrices only.

### C. Crowds

| Part | Run, slot (UTC), length | The line that counts | Seen before | Result |
|---|---|---|---|---|
| **128, the number the release opens with** (the maintainer, 12-24; before that 256, then 100) | `s128` and `o128`; tonight after the gate, first in the crowd slot | these two carry the rule: mean sim/real 0.95 or more, never under 0.8 for 30 s, loop p99 under 100 ms, no crash | never | **s128 (Seyda Neen 70, Balmora 46, four quest cells 12) PASS: sim/real mean 1.000, lowest 1.000, loop p99 33.6 ms, no crash, 0 crossovers, 81 of 81 stages read back after the new login**; **o128 (all 128 in Seyda Neen) PASS: 1.000, lowest 1.000, 34.5 ms, no crash, 0 crossovers, 73 of 73 read back** |
| 256 in the towns | soak `--profile xmas --only t256`; 12-24 17:50 | `VERDICT:` line and `[peer] N=256 ... simReal= ... loopP99=` | never with a real simulator | `____` |
| 200, the first hour | `s200`: **not played on this build**, neither tonight nor on 12-25 (the coordinator, 12-24: it could start until 20:15 UTC only, and the gate had to begin afresh); planned after the release | mean sim/real 0.95 or more, never under 0.8 for 30 s, loop p99 under 100 ms, no crash | FAIL three times on `65b8c54f`, 12-23, below | **not measured; open** |
| 100, the first hour | `s100`: only if s128 or o128 is under 0.95 or gives no number, then tonight at any hour | the same | PASS on `65b8c54f`, 12-24, below | not needed: both 128 runs are at 1.000 |
| 100 and 200 in the towns | `--only t100,t200`: not played on this build, they stepped out for 128 | the same | never | not measured |
| Nobody's quest state on another, 19 quests of all factions | in each of these runs; a line for each quest since `d84d63625` | `[iso] ... crossovers=0 persistence=0`; `[iso] quest <id>: bots n ..., read back after the new login n of n, crossovers 0` | OT3-306, 2026-11-17 | 24 quests in s128, 21 in o128: 0 crossovers, 154 of 154 stages read back |
| 30 spread out | `spread30`; only 12-23 18:15, on the noon build | `[peer] N=30 frameP99=... simReal=...` | 0.61 on 2026-11-16 | does not count here |
| Quests of every faction still complete (the server's part) | `server/bots/questcrowd.ts`; written, **never run, no slot yet**. 100 and 200 bots, each solo and with two strangers on the same quest; up to 34 plans: the first ten of the main quest, two of each of 12 lines (three Houses, three guilds, Morag Tong, Temple, Cult, Legion, Blades, East Empire Company) | four lines `QUESTCROWD ... PASS`, and the printed list of plans. `NOT A RESULT` = the machine was too full | never run | `____` |
| Strangers cannot block, kill or advance | the same run: four rivals hold the speaker in talk, write the same quest to its end for themselves, remove the speaker from their own world, or kill the step's victim | the same lines | never run | `____` |
| Strangers cannot steal | `server/bots/questthieves.ts`, 12-23: four strangers, real server, **stand-in simulator**, not in a crowd; table below | `THIEVES` lines; a `BLOCKED` line is named and explained below | no quest that ends alone was stopped by strangers | not at 100 or 200, not in a game |
| The player count measured | from the lines above | the highest N that kept 0.95 | 30 in one town (2026-11-16) | **128**, five minutes, also all in one town; more was not tried on this build |

**Point C is open and is not to be read as passed.** The goal asks for 100 and then 200 players. On this build the crowd runs are played with 128, the number the live server allows from Christmas on:
both PASS on 12-24, 20:55 to 21:08 UTC. 200 is not measured on it and is planned after the release.
What the two runs do not show: they are bots, not game clients, five minutes each, on the laptop with 6.5 of its cores and 6 GB for the server, not on the live machine. Nobody fought to the death, and no quest was
finished against a rival. The bots' tree is `a95dad1c1`; the server is the image `openmw-mp:h36aaf16f` (`preflight.txt`), with script classes on, compression off, 30 players shown and `maxPlayers = 128`.

**200 on an older build, `65b8c54f`, 12-23, 23:14 to 23:28 UTC: FAIL three times.** Mean sim/real over the window (asked: 0.95): 0.945 with script classes on (`s200-on`), 0.843 with them
off (`s200-off`), 0.896 with the mend of 2213 laid over (`s200-2213`; all under `~/opentes3-work/soak-xmas/`, `verdict.txt`). All 200 bots were in the world to the end.
Speed was not the only red line. The first two also report 2,856 and 2,775 crossovers between characters: by 1b5b1fed1 the bench's own fault, which called what the game hides from everybody a leak (read, not
played again with 200). The third reports 0. In the second and third a bot that signed in again to be read back was refused with SERVER_FULL, so that check is unfinished there.

**Seen on `65b8c54f`, 12-24, 11:11 to 11:17 UTC: s100, 100 bots, PASS.** Server image `openmw-mp:h65b8c54f-2213-1062` (the mends of 2213 and 1062 laid over), the new
bench, script classes on. **Not the final build: point C stands on that build's s128 and o128.** The run is in `~/opentes3-work/soak-xmas/s100-newbench/` (`verdict.txt`, `run.out`, `census.txt`).

- Simulated against real time 1.000, mean and lowest, over 29 samples. The server's loop p99 28.3 ms at worst (limit 100). 100 of 100 bots in the world at the end, no crash, no restart.
- The simulator's frame p99 was 113 ms, above the 100 ms once set for it. For this profile that line only informs; the simulator kept real time.
- 0 violations, 0 crossovers, 0 lost after a new login. Looked at: journal, globals, disable, enable, kill, lock, additem. **Unlock was not looked at.** No fights: kills are those of quest scripts.
- `peer_dropped` 4: the four orc workers in -9,4, explained by a862d841f4d66868f.

**What the crowd's quests are** (its author, 12-23). Each bot has a fixed target among the first four stages of one quest and
*reports* the stages up to it to the server, again in every turn; some have not started. Nobody talks, fights, fetches, trades or steals.
Proven by a pass: with 100 or 200 there, each character keeps its own stage, also after a new login, and nobody gets another's.
**Not proven by these runs: that quests can be finished in a crowd, and that a stranger cannot block, steal or kill.**

**What the run with thieves shows** (`questthieves.ts`, its author, 12-23). Every plan that asks for a thing to be had in that way; the player
takes it from the real server by the client's own messages, and four strangers take, buy, lift, kill and loot there first, at the same moment,
or after. Things had at once + things had later (the wait is on the game's clock, at most 72 hours = 2.4 real hours):

| the thing comes from | quests | alone | strangers first | same moment | strangers after |
|---|---|---|---|---|---|
| somebody the quest has killed | 24 | 59 of 59 | 59 + 0 | 59 + 0 | 59 + 0 |
| a chest | 57 | 108 of 112 | 104 + 4 | 105 + 3 | 108 + 0 |
| the ground | 82 | 143 of 143 | 140 + 3 | 141 + 2 | 142 + 1 |
| a trader | 31 | 63 of 65 | 15 + 48 | 40 + 23 | 50 + 13 |
| a living pocket | 114 | 170 of 182 | 107 + 60 | 147 + 20 | 153 + 14 |
| a dead body | 114 | 167 of 185 | 162 + 1 | 139 + 24 | 163 + 1 |

- The waits at traders and pockets are the shared shelf (finding 1960). 23 of the 24 at a body are about 5 seconds: the first opening
  is not answered when several kill at the same moment.
- `BLOCKED`, two things: the book of `bm_brodirgrove` (the bot looked in the wrong place; in a run of its own it is had at once and the quest
  ends in every order), and one Dwemer gear of `ms_battlebots1`: lifted by a stranger, it was not back in that pocket after 100
  game hours. The cause was not looked for. The quest's gears also lie in chests, had there in every order, and the quest ended.
- **176 quests in all, and each ended with the strangers first, at the same moment and after**, in at least one of these ways. Three
  needed a run of their own for one way: `bm_brodirgrove`, `bm_ceremony1`, `bm_wildhunt` (the bot's limits, the same with nobody else there).
- A source that gives nothing to somebody alone is not counted: 4 things in chests, 2 at traders, 12 in pockets, 18 on bodies.
- **Not proven:** the real simulator (here one blow kills, nobody is caught at a pocket, levelled lists give nothing), windows, prices, walks, a
  crowd of 100 or 200, more than four thieves. `server/test/questthieves.test.ts` plays one quest of each kind (needs the retail files).

**What the run with the quest model shows** (its author, 12-23). It answers a click with the line the game's own rules give that character, and the
real server judges every stage. A pass shows that the server takes, keeps and gives back each stage under load, and that the four rivals change nothing.
**Not that a fight, a script or an escort completes:** the simulator is a stand-in, one blow kills, nobody walks, no escort follows, and a stage a
game script writes is written as the plan says. Tribunal, Bloodmoon's own story and the vampires are not among its lines.

### D. WebGPU

| Part | Run, slot (UTC), length | The line that counts | Seen before | Result |
|---|---|---|---|---|
| Default in Chrome | every harness run on WebGPU asks for it by address; the default itself: `/worlds` after the deploy | `/worlds` says `renderer ... "default"`; a client without `renderer=` in its address logs `[renderer] webgpu` | live since 2026-12-09 (hotfix 13, a config line) | `____` |
| Default in Firefox | s98 and s80, `HARNESS_BROWSER=firefox`, both renderers; 12-25 02:40; 20 min: joins and resumes, no more | PASS, and the client's renderer line says webgpu | 65b8c54f, 12-24, on the card, classes on: s98 and s80 PASS on WebGPU, 0 errors (`rc-65b8c54f/firefox-webgpu.out` lines 1066 and 1108), and on WebGL2 (`firefox-webgl2.out` lines 84 and 124); s98 as a walk with message compression off PASS (`firefox-walk2-on.out` line 109); a lost card, s2216 PASS (`firefox-lostcard.out` line 74) | `____` |
| Default in Edge | **no run before the release: unproven.** 12-26, runbook 7.3: a person opens the game in their own Edge (its terms for Linux do not clearly allow it in an image), and the live log is counted | `[renderer] boot to=webgpu why=... fam=edge` | none. Our own half, choosing WebGPU for Edge's name, has a unit test (`edgedefault.test.ts`). The live build writes no browser family, so 12-10 to 12-23 cannot be counted |  `____` |
| Zero wgsl misses, no GPU error | count over all WebGPU logs of this head | 0 lines `[gpu] wgsl miss`, and `[WebGPU errors: <client> 0; ...]` behind every verdict | `fa9f1157`: 0 misses in its kept logs | `____` |
| Nothing missing, nothing black: the picture set | 12-25 08:30, `rc-final-goal.txt`: s1716 early, s2002 and s1010 at its end, so these two may fall off (they also play in the night of 12-23, on the noon build, if it is long enough); 34 min; the three no build has ever judged. The other five (s1001 s1002 s1012 s1000 s1013, 42 min) only with the sweep. None of the eight has a verdict on a build after `8093645c` | 8 PASS | s1001 s1012 s1000 `bada13b8`, s1002 `16cdd7c5`, s1013 `b7c67860`; s2002 s1716 never run; s1010 never passed | `____` |
| No freeze over 1 s after loading | s2093 (it fails on a frame over 1 s) and s2094 (doors), about 10 min; 12-25 08:30 | `PASS: no freeze and no lasting hole on a first visit` | never run | `____` |
| Prepared shaders | `pipeline-list.mjs check`; 12-24 14:15 | no WARN | not looked up | `____` |
| WebGL2 only as the last step | 12-25 08:30, right after quiet loading: s1613 (the step down, 4 min) and s1997 (the GPU comes back, 2 min). s118 s206 s207 s425 show only that WebGL2 plays | 2 PASS | s1613 never run; s1997 FAIL on `2e333f58`, the script's own reading, mended since (`f91e860bf`) | `____` |

### E. Low-end machines

| Part | Run, slot (UTC), length | The line that counts | Seen before | Result |
|---|---|---|---|---|
| Four places at 1080p on low | s2097, `MEASURE_ON=1`, twice; 12-25 00:25; 60 min | `S2097 <place> p50=... p95=...` for Seyda Neen, Balmora, Vivec and Arrille's; `RESULT: PASS on <GPU>` (p50 at most 33.3 ms, p95 under 50) | never run | `____` |
| 60 minutes without running out of memory | s2069, `MEASURE_ON=1 MEASURE_TOUR_MIN=60`; 12-25 01:25; 72 min | the last `GROWTH at home, ...` and `RESULT: PASS: <n> places ... peak <x> of <y> MB` | played 12-24 22:41 to 23:43 on 4dbd5fc74 | **FAIL** by the limits: 653 to 1101 MB, peak 1440 of 1100 MB; it did not run out of memory: 116 places, no stop, heap 1536 MB throughout. **On 98b03052f, 12-25 10:35 to 11:37: FAIL again, on the frame time alone.** Memory inside its limits: 589 to 717 MB, peak 1033 of 1100 MB, heap 1536 MB throughout, 112 places |
| The hardware | write it down | here: Arc A750, a desktop card. **s2097 says itself that a pass there proves the processor's half only** | | `____` |
| Integrated graphics | **no machine.** Live telemetry counts, but this build has none before it is live | `gpu=igpu tier=low` windows without `hidden=1`, `settling=1`, `chargen=1`: `fps`, `worstFrameMs`, sessions of an hour without `[mem] oom` | only older builds | `____` |

**Measured on `65b8c54f`, 12-24, 11:19 to 11:24 UTC: s2005 with the extra looks off, WebGPU, on the Arc A750** (`barenew.out` 57 to 102). Frame times in ms, p50 / p95:

| Place | high (view distance 24576) | low (view distance 8192) |
|---|---|---|
| Balmora, noon | 25.9 / 30.5 | 14.4 / 31.5 |
| hill, noon | 19.4 / 23.2 | 11.4 / 13.6 |
| Balmora, Mages Guild | 9.9 / 26.0 | 7.7 / 9.5 |

- **A fast desktop card alone does not prove point E.** These are numbers for this card only.
- **There is no comparison with the live site:** the same run on the live engine (`barelive.out` 56 to 80) gave no numbers, because that engine has no test hooks.
- In Balmora low makes the usual frame 44 % shorter, but not the slow ones: 41 of 328 frames took over twice the p50.
- **The run itself is red:** in both settings the fix for the mesh `flora_bc_fern_02` was not applied, because its file has another hash than the list says (`barenew.out` 105, 106).
  Four earlier s2005 runs on this build say the same (`alllooks`, `fxoff`, `light`, `lowrooms`). The cause was not looked for. The frame times were taken all the same.

E can therefore close only after the release, from live sessions or on a borrowed laptop. The telemetry line gives an average over
about 5 s and the worst frame, not p95: someone has to say what is accepted in its place.

### F. Release

| Part | Run, slot (UTC), length | The line that counts | Seen before | Result |
|---|---|---|---|---|
| Upgrade rehearsal with the live version's code | runbook section 3; 12-24, after the suite; 2 to 5 min | `pass 5`, `skipped 0` | not looked up | `____` |
| Production images | `deploy/build-prod.sh`; before the go/no-go of 12-25, which waits for it; 35 to 60 min | `ok   no omw_debug_* exports, no testHooks flag ...`, `ok   WebGPU: <n> baked shader files`, `ok   tables stamp: schema 3 ... tool <commit>` without `-dirty`, `build-prod: done` | hotfix 13, engine `541aa95e601e` (live) | `____` |
| Dry run | `deploy-compose.sh ... --set-pin --dry-run`; straight after, and the go/no-go waits for it; 1 min | `ok   host pre-flight`, `--set-pin: [engine] pin 541aa95e601e -> <hash>`, `0 error(s)` | not for this release | `____` |
| Room on the server | the maintainer clears it (runbook 1.1) | `disk ... need ... + floor 5 GiB` with room | 6.47 GiB free, 6.01 needed (12-23) | `____` |
| Go or no-go | the maintainer, 12-25, about 08:00 UTC | their words and the hour | | `____` |
| It is live | runbook 5.5 | `__ENGINE_VER` = the production hash above | | `____` |

### Still planned by nobody (2026-12-23)

1. A full sweep before the release: it follows on the released commit from 12-26. 250 of the 795 scenarios have no verdict line in any log.
2. 521 plans for two strangers (blocks 5 to 7).
3. Strangers who steal in a crowd or with the real simulator (four of them with a stand-in: done 12-23); quests finished in a crowd in a browser, with the real simulator. An hour for `questcrowd.ts`.
4. Edge; Firefox beyond joining on this head; five of the eight scenarios of the WebGPU picture set.
5. A machine with integrated graphics.
6. The waiting tickets that no planned run closes: `docs/TICKETS-TO-RUNS.md`.
7. The faults mended on 12-23 that no run would notice: [FIXES-TO-RUNS.md](FIXES-TO-RUNS.md), which also has a place for the result of each one that a run does watch.

## Module gates (status of 2026-11-30)

Status as of 2026-11-30 21:50 UTC, `OpenTES3` head `80ec59a4`. The newest evidence is "Evidence 2026-11-30: RC
`88b3e8a1` (chain16)" below, which is OT3-998's release evidence so far. Gates are the pass/fail tests written in each
Plane module description (project OT3). **No module gate is signed off**: signing one is the maintainer's call, and
every module but 04 still has an open line (the "Still open" column). This file separates what has been measured from
what is still open, so nobody reads a green unit suite as a passed gate.

**The newest proven head is RC `88b3e8a1`** (it contains `4c5e81c6` and everything the earlier draft listed as
unproven). The OT3-407 gate passed twice in a row on its `h88b3e8a` images. It is **not** the release head: two fixes
are held for chain17 (OT3-1021 weather, client Lua; OT3-1022 item duplication, server), and `80ec59a4` adds OT3-1020
(WebGPU code), the s243 scenario fix (`4e74422d`) and the redirect page polish (OT3-1019) on top of `88b3e8a1`. The
release head is proven only once chain17 has run ("Still open for the release" in the `88b3e8a1` section).

**2026-12-01 (OT3-1058): the release stays invite-only.** The maintainer kept the invite code instead of opening
sign-up, superseding the 2026-11-30 open-beta decision for this release (DECISIONS-V2 "OT3-1058"): `[login]
requireInvite = true` and `[content] serveToInvited = true` stay, `[content] serveToAll` stays off, and the live config
gains `[login] inviteHelpUrl` = the Discord invite. s243 (the open-beta path) is no longer a release requirement.

Legend: **gate 88b3e8a1** = the OT3-407 40-list pair of 2026-11-30 evening; **chain16 88b3e8a1** = the other 1-lane
runs of chain16 on `h88b3e8a` (s994, s243, s995/s996, s493); **wg 88b3e8a1** = the early WebGPU runs on
`morrowind:webgpu-88b3e8a`; **sweep 88b3e8a1** = the 2-lane full sweep that was still running at the time of writing;
**full 0ed264dd** = the 2-lane full sweep of 2026-11-30 morning (below); **fixed 1d7e11cf** = that sweep's FLAKY set
again on `h1d7e11c`, no retry; **gate 1d7e11cf** = the OT3-407 40-list pair of 2026-11-30; **gate 17eabffd** = the
40-list pair of 2026-11-27 that went live on 2026-11-28; **wg b7c67860** / **wg 1d7e11cf** = the WebGPU set on the
WebGPU bakes of those heads; **full c2ab0bde**, **gate 11-27** and **triage 8fcd3763** = the 2026-11-27 runs (further
down); **local** = Lua runner and server suite; **human** = needs people; **owner** = the owner's decision or the frozen
dashboard. Logs are under `~/opentes3-work/logs/`; `file:N` is a line number in that file.

| Module | Gate (short) | Proven (scenario, run) | Still open |
|---|---|---|---|
| 00 Prod hotfix | release strips test hooks and debug exports; tampered snapshot refused; the usual sweep passes | `deploy/build-prod.sh` printed `ok   no omw_debug_* exports, no testHooks flag in the baked Lua` for `8fcd3763` (engine 17d15d5cecd6) and `17eabffd` (engine 25bf46200948, `build-prod-17eabffd.out`), both with all 16 phase tables and `tables stamp: schema 3`; full 0ed264dd: 344 of 345 scenarios green (338 first try, 6 FLAKY, all since fixed and 20/20 in fixed 1d7e11cf), 1 FAIL (s994, a 2-lane capacity verdict; PASS alone on `h1d7e11c` and again on `h88b3e8a`, `s994alone-88b3e8a1.out:509`), 11 SKIP | no production build since `17eabffd` (chain17 runs build-prod on the release head); sweep 88b3e8a1 not finished; P7 (dashboard) is **owner** |
| 01 Security | no verified ESM = no `/mwdata` and no join; bans end sessions; placed objects protected | full 0ed264dd: s104, s432, s201; gate 1d7e11cf and gate 88b3e8a1: s432 2 of 2, s241 (Discord sign-in, ESM upload, real chargen) 2 of 2; chain16 88b3e8a1: s243's product path held (`/auth/providers` `"inviteRequired":false ... "hostedFiles":"all"`, `ok: no upload wizard; the game rebooted onto the hosted copy (mwdata=1)`, `s243-88b3e8a1.out:485`, `:496`) | s243 itself FAILED on a scenario count (the sim peer's account, fixed by `4e74422d`), so the open-beta path has no PASS yet: rerun in chain17; "session ends within a minute" and "cannot delete or relock a placed object" by server tests only; `/admin` TOTP is a follow-up ticket |
| 02 Death expiry | only levelled spawns and respawn-flagged actors expire | full 0ed264dd: s157, s22, s77 | the gate's run on a fresh peer after 80 game hours: no scenario for it |
| 03 Quest/phase generator | 20 cells + 20 quests spot-checked; production peer has non-empty phase tables | build-prod `ok   phase tables: ...` (16 files) and `ok   tables stamp: schema 3` on `8fcd3763` and `17eabffd`; every 2026-11-30 run had `phase tables: auto` | **human** spot-check; the quest matrix (OT3-645) has not run since `8fcd3763` |
| 04 Progress attribution | peer writes A's stage, B's doc unchanged; non-admin joins | Plane: completed 2026-11-12; full 0ed264dd and gate 1d7e11cf: s197 | none |
| 05 Server-owned character | cheat bot gains nothing; no false flags over 4 h | full 0ed264dd: s431 (honest player never punished), s782, s463 (`sweep-0ed264dd.out:7507`, OT3-990: a trade no longer repairs a worn item) | the 4 h honest run; **s1030 FAILED both attempts in sweep 88b3e8a1** and found OT3-1022, a live item duplication (below); its fix `bc7019a8` is held for chain17 and unproven; enforce for the observe checks is the maintainer's (DECISIONS OT3-421) |
| 06 One world | 20 bots on distinct characters in one world; old characters resume | full 0ed264dd: s216 (`sweep-0ed264dd.out:3004`, crowd batching), s178, s427; OT3-305 migration rehearsal PASS (2026-11-17/18) | no run named as this gate |
| 07 Per-character progression | two players on one quest at different stages both finish | full 0ed264dd: s197, s62, s203; gate 1d7e11cf and gate 88b3e8a1: s197, s203 2 of 2; full 0ed264dd: main quest s445, s446 and the nine first contracts s480-s488; chain16 88b3e8a1: s493 (the Blades' first errand A1_2 for two players, OT3-1018) PASS 146.7 s (`s493-88b3e8a1.out:518`), s996 (below) | a pass with `[sharing] scriptClasses` on (s965 runs one path with it on: PASS in full 0ed264dd) |
| 08 Interest index | 500 bots/50 cells; 3x3 only; loop p99 < 20 ms | 2026-11-16 gate bot: 0 full-roster scans, 0 deliveries outside the 3x3 | loop p99 at 500 bots failed on 2026-11-16 (OT3-525); nothing measured since |
| 09 Roster delta | idle bytes/s/player flat 50 to 500 | 2026-11-16 gate bot PASS (89.0 and 98.8 B/s) | nothing new |
| 10 Batched persistence | 1,000-doc flush < 50 ms on the loop; kill writes no `world_global`; restore drill | restore drills OT3-657 and OT3-305 PASS (2026-11-17/18); OT3-954 `persiststall.test.ts`; full 0ed264dd (after OT3-953/954): s178, s425, s426, s427, s428; gate 1d7e11cf and gate 88b3e8a1: the same five 2 of 2 | the flush timing as a live run; OT3-954's power-cut recovery by unit tests only |
| 11 Cell queues | race test; RSS flat over a 2 h, 2,000-cell tour | `cellqueue.test.ts` | the 2 h tour |
| 12 Parties | party of 4 runs 10 quests; 3 bots on a mudcrab all get credit | full 0ed264dd: s198, s199, s136, s406, s407, s435, s437, s465; gate 1d7e11cf: s198, s208, s406, s407 2 of 2 (s198 failed once in g40b-4a2a73a7, fixed by OT3-997), and 2 of 2 again in gate 88b3e8a1; s995 (agent-run party playtest) PASS on `01d9ab99`, `f04bb9d2` and `h88b3e8a` (`playtest-88b3e8a1.out:633`); s996 (two parties of four on the main quest and the Mages Guild) PASS on `h88b3e8a`, `265 checks, 0 failed; 0 blocks; 0 hard` (`playtest-88b3e8a1.out:800`, `:810`) | a scripted party of 4 through 10 quests |
| 13 Clock and crime | 50 resting bots do not move the world clock | 2026-11-16 gate bot PASS; full 0ed264dd: s150, s135, s453, s182, s652; gate 1d7e11cf and gate 88b3e8a1: s150 2 of 2 | a 50-bot engine-side run |
| 14 Grief locks | griefer bot fails every row; 20 bots talk to Fargoth | 2026-11-16 gate bot PASS; full 0ed264dd: s200, s201, s202; gate 1d7e11cf: s200, s202 2 of 2; s340 FLAKY in full 0ed264dd, fixed by OT3-1002, PASS in fixed 1d7e11cf and 2 of 2 in gate 1d7e11cf and gate 88b3e8a1 | a browser griefer-bot run |
| 15 Death, trade, storage | 1,000 trades, no dup or loss; a bound item cannot leave | full 0ed264dd (head after OT3-952/953/954 and OT3-990-992): s461 `PASS: 1000 trades (0 aborted cleanly) between two players; every item total is unchanged in the packs and in the server's record` (`sweep-0ed264dd.out:7415`, 6165.4 s, first try); s463, s466, s108, s845, s160, s163, s631 | **the "no dup" line is broken on the live build**: s1030 in sweep 88b3e8a1 found OT3-1022 (a take, pickup, buy-back, trade or letter credited the record twice; present since OT3-278, 2026-11-12, in every release including the live `17eabffd`); fix `bc7019a8` held for chain17, s1030 to pass on it; the bound-item line by the server suite only |
| 16 Staff tools | admin restores one character to an hour ago while 20 bots play; audit row | full 0ed264dd: s220, s101, s93 | the 20-bot restore run; dashboard pages are **owner** |
| 17 Region peers | capacity number with the peer; region kill isolated | OT3-308 closed by the maintainer 2026-11-17 | capacity number with a peer; the two-peer kill test |
| 18 Server phases | per-character world, gate lines (1)-(6) | full 0ed264dd, one scenario per line: (1) s200, s207, s242, s428; (2) s206; (3) s208; escorts s340 (FLAKY there, PASS in fixed 1d7e11cf); items and locks s209, s201; staff clear s220; gate 1d7e11cf and gate 88b3e8a1: s200, s206, s207, s208, s209, s242, s340, s428 2 of 2; OT3-306 isolation soak PASS 2026-11-17 | (4) Raven Rock at 3 colony stages **deferred past 2.0**; (5) 100 players across 20 phased cells (OT3-209) not measured; (6) full sweep green: 0ed264dd had 6 FLAKY and s994, all fixed and passed on `h1d7e11c`; sweep 88b3e8a1 (the first full sweep with those fixes) was still running, with s1030 FAIL so far |
| 19 Engine variant refs | 100 players across 20 phased cells | none | **deferred past 2.0** |
| 20 opentes3.com launch | new accounts reach chargen; deploy reconnect < 20 s; a stopped world pages someone | `17eabffd` deployed 2026-11-28 01:34 UTC (below); full 0ed264dd, gate 1d7e11cf and gate 88b3e8a1: s426 (deploy TERM and crash KILL under two partied players); s170 PASS in gate 1d7e11cf run 2 and in both runs of gate 88b3e8a1; the redirect page for the old address (OT3-1019, `808150b6`, `0fb78a0a`) is built | alerting and the real-account sign-ins are **owner**; the release deploy (invite-only, OT3-1058) waits on chain17 and the maintainer's go-ahead; the redirect page deploys after the release, with the maintainer's confirmation |
| 21 Open | full sweep, human playtest, capped beta | full 0ed264dd (below); the Claude-simulated playtest (maintainer's 2026-11-30 decision): s995 PASS (`playtest3-01d9ab99.out`, `playtest6-f04bb9d2.out`, `playtest-88b3e8a1.out:633`) and s996 PASS, 265 checks, 0 failed (`playtest-88b3e8a1.out:800`); OT3-159 Merged on it | sweep 88b3e8a1 not finished; the 2.0 playtest is **invite-only** (OT3-1058, 2026-12-01, superseding the 2026-11-30 open sign-up), `maxPlayers = 30` concurrent, and is **owner** to launch; opening sign-up (OT3-161) is a later decision |
| 22-25 | built-in performance, cleanup, WebGPU | 25: the WebGPU acceptance table below (s1002, s1013, s1020, look918 PASS; s992 PASS on WebGPU on `b7c67860`); wg 88b3e8a1: s989 Balmora parity 4/4 (ssim 0.9597-0.9936) and **OT3-811 black land fixed** on WebGL2 (0 black composite maps); s992 WebGL2 PASS | 25: s992's WebGPU pass FAILED on 88b3e8a1 (OT3-1021, a product weather bug, fix held for chain17); s1000, s1001, s1010-s1012 still open; OT3-983: WebGPU frames about 1.5x WebGL2's; WebGL2 stays the default (OT3-258) until WebGPU matches or beats it; 22 unmeasured |

## Evidence 2026-12-02 evening: the live head `2dd6c723` (hotfix 4), OT3-407 gate PASSED twice

Live since 2026-12-02 17:22 UTC: engine `4af5724b28c7` (WebGPU default for Chrome desktop and Edge), built from `2dd6c723`;
test images `morrowind:h2dd6c723` / `openmw-mp:h2dd6c723` (`OMW_WEBGPU=1 TEST_HOOKS=1`). Hotfixes 2-4 since `2cdbf4ea`:
OT3-1417, 1444, 1445, 1446, 1429, 1430, 1440, 1451, 1452, 1438, 1378, 1167, 1103, 1454 (each proven by its own scenario,
see the tickets).

| Run | Head / images | Lanes / retry | Journey list | s170 | s241 | Window (UTC) |
|---|---|---|---|---|---|---|
| g40rc1-2dd6c723 | `2dd6c723` / h2dd6c723 | 1 / 0, phase tables on, idle machine (load 0.7) | 40/40 PASS | PASS | PASS | 17:25-18:36 |
| g40rc2-2dd6c723 | same | same | 40/40 PASS | PASS | PASS | 18:36-19:47 |

Logs: `~/opentes3-work/logs/gate-g40rc{1,2}-2dd6c723/`. Proof runs on the same images: s728, s1340, s1480, s102 PASS;
s1481 (OT3-1453) PASS on webgl2 and webgpu. Soaks: OT3-308 closed by the maintainer 2026-11-17; OT3-306 and the OT3-305
migration rehearsal passed earlier (sections below). `deploy/build-prod.sh` produced verified images for each of hotfixes 3 and 4.

## Evidence 2026-12-02: the live head `2cdbf4ea` (release 8 + hotfix OT3-1416)

`2cdbf4ea5` is what play.opentes3.com runs: release 8 (`169dd1e1`, deployed 2026-12-01 21:49 UTC) plus the
OT3-1416 melee fix (`35d7538c`, deployed 23:24 UTC, engine `f95c157ac270`, WebGPU on for chrome-desktop and edge). The
commits after `35d7538c` change tests and the harness image only, so the TEST images `morrowind:h35d7538c` and
`openmw-mp:h35d7538c` carry exactly the live product code. Script: `~/opentes3-work/gate-pair-2cdbf4ea.sh`, which runs
`gate40.sh` twice on a worktree pinned to `2cdbf4ea5`. Every run used the Arc A750 (`HARNESS_GPU=intel`), phase tables
`auto`, one lane and `HARNESS_RETRY=0`, so no FLAKY was possible. Nothing else used the harness during the pair. Code
agents were editing in other worktrees, and no bake ran.

An earlier pair on `169dd1e1` (release 8 without the hotfix) was stopped in run 1. s109 and s118 failed there on a real
bug: OT3-1081's lag slack let a friend's avatar win the swing. That bug is OT3-1416, fixed and deployed before this pair.

### OT3-407 gate: PASSED twice in a row on `2cdbf4ea`

| Run | 40-list | s170 | s241 | Window (UTC), load at start | Verdict |
|---|---|---|---|---|---|
| g40rc1-2cdbf4ea | 40 passed, 0 failed (`gate-g40rc1-2cdbf4ea/journey.out:1493`) | PASS 341.0 s (`s170.out:591`) | PASS 71.9 s (`s241.out:547`) | 2026-12-01 23:26:31 - 2026-12-02 00:38:20, 0.82 | `GATE g40rc1-2cdbf4ea END 2026-12-02T00:38:20+00:00 journey=0 s170=0 s241=0` (`gate.out:17`) |
| g40rc2-2cdbf4ea | 40 passed, 0 failed (`gate-g40rc2-2cdbf4ea/journey.out:1447`) | PASS 315.5 s (`s170.out:585`) | PASS 71.7 s (`s241.out:547`) | 2026-12-02 00:38:20 - 01:49:10, 4.46 | `GATE g40rc2-2cdbf4ea END 2026-12-02T01:49:10+00:00 journey=0 s170=0 s241=0` (`gate.out:23`) |

`GATE PAIR END run1=0 run2=0` (`gate.out`). Logs are in `~/opentes3-work/logs/gate-g40rc{1,2}-2cdbf4ea/`.

### Other gate items, as of 2026-12-02
- **OT3-305 (migration rehearsal on a copy of live data):** PASS, 2026-11-17/18, as recorded below.
- **OT3-306 (isolation soak):** PASS, 2026-11-17.
- **OT3-308 (capacity soak):** closed by the maintainer, 2026-11-17.
- **deploy/build-prod.sh verified images:**
  - every release on 2026-12-01 passed `verify-images.sh`: no `omw_debug_*`, no test hooks, non-empty phase tables and `tables-stamp.json`;
  - the hotfix images, built with `OMW_WEBGPU=1`, too (`build-prod-hotfix.out`).
- **Unit evidence on the release 8 head `169dd1e1`:** server suite on a pinned snapshot `5023 tests, 3610 pass, 0 fail` (`npmtest-head.out`). Lua runner `4121 passed, 0 failed`.
- **Not part of this gate, still open:** the readiness module's OT3-158 and OT3-998 (full sweep / full feature pass on the release head). That sweep runs next, and it also re-proves audit Phase 1: s445, s446 (OT3-438) and s480-s488.

### Full sweep of `2cdbf4ea` (OT3-158, OT3-998; audit Phase 1)
Two lanes with retry on, all 456 scenarios, test images h35d7538c, from 2026-12-02 01:49:58 to 12:02:15 UTC:
`==> 392 passed, 75 failed over 2 lane(s)` (`sweep-2cdbf4ea.status`). The 75 failures (retries included) come from 40 scenarios:
- **29 new scenarios on their first run.** They were added 2026-11-30 to 12-01 and never ran before. Each one is ticketed.
- **11 older scenarios:** s123, s431, s460, s660, s728, s782, s810, s90, s963, s992 and s994. They are under diagnosis. s992's failure is the known black-window detector false alarm on interiors, and one real fix, OT3-1417 (an outbox overflow dropped journal and faction messages), came out of the new ones.

**Audit Phase 1 met on the live head:** the main-quest kill gates s445 and s446 (OT3-438), and the nine faction first
contracts s480-s488, all PASS (`sweep-2cdbf4ea.out`).

## Evidence 2026-11-30: RC `88b3e8a1` (chain16)

`~/opentes3-work/chain16.sh` with `H=88b3e8a1`; its progress lines are `chain16.out`. Images `morrowind:h88b3e8a` +
`openmw-mp:h88b3e8a` (`bake h88b3e8a: BAKE END 2026-11-30T17:32:22+00:00 engine=0 peer=0 HEAD 88b3e8a1`,
`chain16.out:4`), engine `TEST_HOOKS=1`, WebGL2; the WebGPU engine `morrowind:webgpu-88b3e8a` from the same head
(`webgpu bake exit 0`, `chain16.out:6`). Every harness run below used the Arc A750 (`HARNESS_GPU=intel`), phase tables
on, and, except the sweep, 1 lane with `HARNESS_RETRY=0`, so no FLAKY was possible.

### Unit evidence on `88b3e8a1`
- Whole-tree server suite (pinned worktree with `play/mwdata`, ci/capped.sh): `ℹ tests 4456`, `ℹ pass 4434`,
  `ℹ fail 0`, `ℹ skipped 22` (`npmtest-whole-88b3e8a1.out:121593-121598`).
- Lua runner: `3705 passed, 0 failed` (`lua-88b3e8a1.out:4751`).

### OT3-407 gate: PASSED twice in a row on `88b3e8a1`
`~/opentes3-work/gate40.sh` (the decided 40-list, `HARNESS_LANES=1 HARNESS_RETRY=0`, then s170 and s241 through
`run-fresh-install.sh` with `HARNESS_RETRY=0`), images `h88b3e8a`, phase tables `auto` (`journey.out:448`), clients
`86 webgl2` per run. chain16 runs its steps one after another, so none of its bakes or other harness runs overlapped
the pair (`chain16.out:11-13`).

| Run | 40-list | s170 | s241 | Window (UTC), load at start | Verdict |
|---|---|---|---|---|---|
| g1-88b3e8a1 | 40 passed, 0 failed (`gate-g1-88b3e8a1/journey.out:1395`) | PASS 310.1 s (`s170.out:544`) | PASS 70.5 s (`s241.out:502`) | 18:16:34-19:25:28, 0.37 | `GATE g1-88b3e8a1 END 2026-11-30T19:25:28+00:00 journey=0 s170=0 s241=0` (`gate1-88b3e8a1.out:5`) |
| g2-88b3e8a1 | 40 passed, 0 failed (`gate-g2-88b3e8a1/journey.out:1397`) | PASS 235.0 s (`s170.out:539`) | PASS 71.7 s (`s241.out:502`) | 19:25:28-20:33:17, 3.90 | `GATE g2-88b3e8a1 END 2026-11-30T20:33:17+00:00 journey=0 s170=0 s241=0` (`gate2-88b3e8a1.out:5`) |

84 of 84 scenario runs passed with no retry. This is the first complete pair since `17eabffd` (on `1d7e11cf` run 1
never started s170). It proves `88b3e8a1`, not the release head: chain17 repeats the pair there.

### The other 1-lane runs on `h88b3e8a`
| Run | Verdict | Detail |
|---|---|---|
| s994 alone | **PASS** 117.3 s (`s994alone-88b3e8a1.out:499`), `==> 1 passed, 0 failed` (`:509`) | `high: view distance 16384 (ceiling 16384), at the ceiling from 0 s` (`:489`); `lanes 1, lane cpus 32 of 32, load 3.1 3.3 3.9` (`:490`) |
| s243 open beta (OT3-1011) | **FAIL** 35.3 s (`s243-88b3e8a1.out:499-502`): `exactly the newcomer signed up` / `2 !== 1` | **A scenario bug, not the product.** The accounts list was `Outlander-2ad8bb` (`invited":false`) plus `simpeer-world` (`:498`): on the real stack the sim peer registers its own account, and s243 excluded only the owner. Fixed by `4e74422d` (scenario only, on OpenTES3). The product path before the assertion held: `/auth/providers` `"inviteRequired":false,...,"hostedFiles":"all"` (`:485`), `ok: the front door and the arrivals notice say no invite and no upload` (`:490`), `ok: no upload wizard; the game rebooted onto the hosted copy (mwdata=1)` (`:496`), joined (`:497`). The 502s later in the log (`:649`) are the teardown after the FAIL. **Rerun in chain17**: no PASS yet |
| playtest (s995 + s996, `PLAYTEST_ON=1`) | **PASS** both, `==> 2 passed, 0 failed` (`playtest-88b3e8a1.out:822`) | s995 (guild contracts) 445.5 s, `133 checks, 0 failed` (`:624`, `:633`). s996 (two parties of four, the main quest's early stages and the Mages Guild's first contract, members ahead, behind, fresh and outside) 521.4 s: `265 checks, 0 failed; 0 blocks; 0 hard / 18 soft anomaly lines; 8 soft findings` (`:800`, `:810`); the soft lines are logged seams (interior moves by PositionCell). Report kept in `playtest-88b3e8a1-evidence/playtest-s996/`. This is the Claude-simulated playtest the maintainer decided on 2026-11-30; **OT3-159 is Merged** on it |
| s493 (OT3-1018, the Blades' first errand for two players) | **PASS** 146.7 s (`s493-88b3e8a1.out:518`), `==> 1 passed, 0 failed` (`:528`) | audit Phase 1 gap 7 |

### WebGPU and OT3-811 on `88b3e8a1` (early runs)
| Run | Verdict | Detail |
|---|---|---|
| s989 renderer A/B, Balmora (`wg-s989early-88b3e8a1.out`) | **PASS** 813.1 s (`:591`), `RESULT: PASS: parity 4/4 pairs (worst Balmora river ssim 0.9597)` (`:590`) | Both renderers `pinned at 16384` (`:542`, `:564`). Parity river 0.9597, east-bank 0.9852, rooftops 0.9936, street 0.9789, all `view distance 16384/16384 -> ok` (`:583-586`): the OT3-1008 proof. **OT3-811 black land fixed on WebGL2**: every WebGL2 view `no black land (0% pure black above the HUD)` with composite maps `"checked":29,"black":0,"blackMips":0,"retried":0` (street 40 of 40) (`:545`, `:548`, `:551`, `:554`); on the WebGPU pass the same counter reads `"checked":0`, so the black-map count is a WebGL2 measure. Fixes baked: `8b7f24ac`, `723db3f8`, `88b3e8a1` (OT3-811 comment). OT3-811 is Merged; it ships with the next deploy |
| s992 walk, both renderers (`wg-s992early-88b3e8a1.out`) | WebGL2 **PASS** 361.2 s, `RESULT webgl2: PASS: 8/8 views` (`:648-649`); WebGPU **FAIL** 688.9 s (`:778`), `==> 0 passed, 1 failed` (`:898`) | The WebGPU pass failed only on weather: `walk-a ...: the sky is NOT Clear after 182 s: the engine draws cloudy, not clear` (`:715`), so `pair seyda-street: different skies` (`:766`, `:776`). Every other pair matched, ssim 0.9159-0.9897 (`:767-773`). This is **OT3-1021, a product bug** (a character's own ChangeWeather could queue behind a shared weather transition and lose for the rest of the session in that region); fix `679977e5` (client Lua, branch `ot3-fan-sky`) is held for chain17 |

**Frame time (OT3-983).** WebGPU is about 1.5x WebGL2 on the Arc. Frame p50 WebGL2 / WebGPU in ms: s989 river
26.11/41.17, east-bank 23.21/33.84, rooftops 28.31/41.56, street 26.2/42.04 (`wg-s989early-88b3e8a1.out:543-577`);
s992 exteriors 1.49-1.69x (seyda-street 28.45/48.13 to region-watch 19.84/29.48), interiors 7.16/9.24 and 8.9/10.32
(`wg-s992early-88b3e8a1.out:766-773`). The maintainer's rule is match or beat before a default flip, so WebGL2 stays the
default. `80ec59a4` (OT3-1020, after this bake) measured that the replayed encoder calls are not the cause.

### Full sweep of `88b3e8a1` (OT3-158): in progress
`sweep-88b3e8a1.out`, 2 lanes, `HARNESS_RETRY=1`, started after s493 (`chain16.out:17`, 21:00 UTC):
`==> 367 scenarios over 2 lanes` (`:451`). At 21:48 UTC the lane logs held 73 PASS, 7 SKIP and 2 FAIL lines, both
s1030 (no verdict line yet). **Not evidence yet**: the counts are a snapshot.

**s1030 (item states on honest paths) FAILED both attempts, and found OT3-1022, a live item duplication.**
- First attempt (`:818-819`): `leg 2 round 2: after A took the empty gem back: is-a-...'s record should hold 2
  misc_soulgem_petty, 1 of them holding mudcrab: players.db never agreed within 40 s; the record ... is {"n":3,...}`.
- Second attempt (`:1047`): `leg 2: after the empty gem was dropped and picked up, 6 s later: ... engine holds
  {"filled":2,"empty":0,"other":0}`, a different check; s1030 on the fixed peer decides both.
- Cause (OT3-1022 comment, commit `bc7019a8`): a take that landed before its declaration left its server-seen credit in
  the ring for 30 s; a later declaration spent that stale credit as "explained", and the take then credited the record
  a second time, so the record held 3 against 2 in the pack and the next relog would hand over the third. The same flaw
  was reproduced on the old code for a drop picked up again and a merchant buy-back; trade and mail escrow left the
  same credit; and a modified client could redeclare the same count within 30 s with no take at all. Present since
  OT3-278 (`947def23`, `d55ce2a8`, 2026-11-12): **in every release, including the live `17eabffd`**.
- Fix `bc7019a8` (server only, branch `ot3-fan-dupe`; a peer rebuild, no engine rebake): the credit is spent when the
  server writes the units (and after a trade commit or escrow), plus an invariant check (count = the states' units +
  the plain units) with a metric and a log line. Unit tests only so far: **unproven until s1030 passes in chain17**.
- **Maintainer's decision, 2026-11-30: the thorough path, not a hotfix.** The fix ships with the release after chain17;
  the live build is not patched on its own.

### Maintainer decisions of 2026-11-30 (evening): open-beta settings
Set in the deploy's config edit (docs/RELEASE-2026-11-30.md sections 3.2 and 3.3):
- ~~`[login] requireInvite = false` and `[content] serveToAll = true` (OT3-161 / OT3-1011).~~ **Superseded on
  2026-12-01 by OT3-1058** (next section): invite-only stays.
- `[server] maxPlayers = 30`: the concurrent cap ("uncapped" was said of sign-ups), to be raised once the alerts and
  metrics are calm.
- `[limits] probationHours = 24`.
- `[moderation] appealContact = "https://discord.gg/PzFfDkbSue"`.
- `[admin] requireTotp`: not decided; left as it is.

### Maintainer decision of 2026-12-01: invite-only at the release (OT3-1058)
Supersedes the open-sign-up line above for this release (DECISIONS-V2 "OT3-1058"); the deploy's config edit
(docs/RELEASE-2026-11-30.md section 3) is now:
- `[login] requireInvite = true` (unchanged) and `[content] serveToInvited = true` (unchanged): new players need the
  invite code, given on the Discord; invited accounts get the hosted files with nothing to install or upload.
- `[login] inviteHelpUrl = "https://discord.gg/PzFfDkbSue"` (new): the invite screen says "Need an invite code? Join our
  Discord and ask there." (`ff7a4478`; `server/test/play-front-door.test.ts` 29/29).
- `[content] serveToAll`: not set. The OT3-1011 code ships dormant.
- maxPlayers 30, probationHours 24 and appealContact (the Discord link) stand.
- The landing site (`~/opentes3-site`, branch `faq-2026-11-30`) says invite-only again (`accd7ee`, supersedes
  `88ad1e8`); the release notes say the same.

### Release plan (chain17)
`~/opentes3-work/chain17.sh`, on the release head = `OpenTES3` with OT3-1021 (`679977e5`) and OT3-1022 (`bc7019a8`):
1. whole-tree server suite and Lua runner;
2. rebake engine and peer, regenerate the WGSL, bake the WebGPU engine;
3. s992 on both renderers and s1000/s1001 on both (OT3-1021's proof), then the script's `EXTRA_SCENARIOS` run at 2
   lanes, which is to carry s1030 (OT3-1022's proof) and any other FAIL the `88b3e8a1` sweep turns up once fixed;
4. the OT3-407 gate pair again on the release head (idle box), then s243 (the dormant `serveToAll` path; not a
   release requirement since OT3-1058);
5. `deploy/build-prod.sh` with verify-images;
6. the deploy, by docs/RELEASE-2026-11-30.md, only with the maintainer's go-ahead for it.

chain17's header states that chain16's long sweep, quest matrix and WebGPU set stand for the code chain17 does not
change.

**OT3-1019, the redirect page** for morrowind.virtastic.app (`808150b6`, `0fb78a0a`; `deploy/redirect/virtastic/`,
`server/test/redirect-virtastic.test.ts`): built and on OpenTES3. It deploys **after** the release, on the edge vhost
by its README, with the maintainer's confirmation first. Not deployed.

### Still open for the release (OT3-998), at 21:50 UTC
1. **Sweep 88b3e8a1** to finish; every FAIL becomes a ticket (s1030 already is: OT3-1022).
2. **chain17 on the release head**: bake, the gate pair, build-prod, as above. Nothing on the release head is proven yet.
3. **s1030 PASS** on the rebuilt peer (OT3-1022, a live duplication; Awaiting Bake/Sweep until then, as is OT3-1021).
4. ~~**s243 PASS** (the open-beta front door)~~: no longer required for this release (OT3-1058 keeps invite-only;
   s243 proves the dormant `serveToAll` path). The invite-code sign-in is s176 (no run on the release head yet).
5. **s992 WebGPU and s1000** on the OT3-1021 fix.
6. **Quest matrix** (OT3-645, solo and pair): chain16 step 6 runs it after the sweep; last run on `8fcd3763`.
7. chain16's WebGPU set (s992, s989, s1000-s1002, s1011, s1020, s1010, s1012, s1013) and the look runs (s990 for
   OT3-925, 964, 958, 957): queued after the quest matrix. WebGPU is not a release blocker while WebGL2 is the default.
8. **The deploy** with the live config edits above (invite-only, `inviteHelpUrl`, no `serveToAll`; OT3-1058) and the
   new engine pin, on the maintainer's go-ahead; then the redirect page (OT3-1019).

## Evidence 2026-11-28 to 2026-11-30 (heads `17eabffd` to `1d7e11cf`; branch head `4c5e81c6`)

The coordinator's chains are `~/opentes3-work/chain13.sh` (bake and full sweep of `0ed264dd`), `chain14.sh` (the WebGPU
set on `b7c67860`) and `chain15.sh` (bake of `1d7e11cf`, the fixed set, the gate pair, s994 alone, then the WebGPU set
on `1d7e11cf`); their progress lines are in `chain13.out`, `chain14.out` and `chain15.out`. Every harness run below used
the Arc A750 (`HARNESS_GPU=intel`) and phase tables on (`phase tables: auto`), with engines baked `TEST_HOOKS=1`.

### OT3-407 gate pairs since 2026-11-27
`~/opentes3-work/gate40.sh`: the decided 40-list on one lane with `HARNESS_RETRY=0`, then s170 and s241 through
`run-fresh-install.sh`, also with no retry. Each run's verdict line is `==> N passed, M failed over 1 lane(s)` in
`gate-<run>/journey.out`.

| Run | Head, images | 40-list | s170 | s241 | Window (UTC), load at start | Verdict |
|---|---|---|---|---|---|---|
| g40rc1-17eabffd | `17eabffd`, `h17eabff` | 40 passed, 0 failed (`journey.out:1449`) | PASS 241.0 s | PASS 72.2 s | 11-27 17:15:24-18:24:13, 4.29 | `GATE g40rc1-17eabffd END ... journey=0 s170=0 s241=0` |
| g40rc2-17eabffd | same | 40 passed, 0 failed (`journey.out:1398`) | PASS 261.0 s | PASS 71.4 s | 11-27 18:24:13-19:32:25, 3.60 | `GATE PAIR END run1=0 run2=0` (`chain-gate-17eabffd.out`) |
| g40a-4a2a73a7 | `4a2a73a7`, `h4a2a73a` | 40 passed, 0 failed (`journey.out:1449`) | PASS 300.9 s | PASS 70.8 s | 11-29 21:54:28-23:03:28, 1.73 | `journey=0 s170=0 s241=0` |
| g40b-4a2a73a7 | same | **39 passed, 1 failed** (`journey.out:1636`) | PASS 315.5 s | PASS 71.2 s | 11-29 23:03:28-11-30 00:12:43, 2.95 | `journey=1`: s198 `walk:0,1 never moved the player 10 units (6 attempts)` (`journey.out:778`), fixed by OT3-997 (`dd51af38`, `cec4bf0f`) |
| g1-1d7e11cf | `1d7e11cf`, `h1d7e11c` | 40 passed, 0 failed (`journey.out:1395`) | **not run** | PASS 71.5 s (`s241.out:507`) | 11-30 12:10:32-13:33:16, 4.98 | `journey=0 s170=1 s241=0`: s170's harness image rebuild failed on apt (`E: Package 'gdb' has no installation candidate`, `s170.out:128`, `ERROR: failed to build` at `:153`); the build cache had been pruned at 11:52 for disk. Infrastructure, not a scenario verdict |
| g2-1d7e11cf | same | 40 passed, 0 failed (`journey.out:1396`) | PASS 240.1 s (`s170.out:540`) | PASS 71.0 s (`s241.out:502`) | 11-30 13:33:16-14:42:04, 3.29 | `GATE g2-1d7e11cf END ... journey=0 s170=0 s241=0` |

So the gate is met on `17eabffd` (that head went live), went 1 of 2 on `4a2a73a7`, and on `1d7e11cf` has 80 of 80
journey runs and 2 of 2 s241, with s170 1 of 2 because run 1 never started it. **s170 on `h1d7e11c`, alone on an idle
box, completes run 1** (OT3-407 comment of 2026-11-30). No FLAKY is possible in these runs (no retry).

### Full sweep of `0ed264dd` (OT3-158 part 1)
Images `morrowind:h0ed264d` + `openmw-mp:h0ed264d` (bake `BAKE END 2026-11-30T01:15:16+00:00 engine=0 peer=0 HEAD 0ed264dd`,
`chain13.out`), WebGL2, 2 lanes, `HARNESS_RETRY=1`, 01:15-08:09:30 UTC. Log `sweep-0ed264dd.out` (+ `-lane1.log`,
`-lane2.log`, `-fails.txt`).

`==> 356 scenarios over 2 lanes` (`:452`) ... `==> 344 passed, 8 failed over 2 lane(s)` (`:11560`): **344 of the 345
scenarios that ran are green, 338 on the first try; 6 FLAKY; 1 FAIL (both attempts, so 8 failed attempts); 11 SKIP**
(measurement or opt-in scenarios: s470 s471 s710 s742 s850 s874 s905 s989 s990 s993 s995). Clients: `705 webgl2`.

| Scenario | First failure (sweep) | Ticket, fix | Proof on `h1d7e11c` |
|---|---|---|---|
| s171 FLAKY | `the fight is not what the player expects` | OT3-1001 `3410d80d` (scenario) | fixed 1d7e11cf PASS 48.8 s |
| s340 FLAKY | `"eldafire" did not walk toward A's destination while B talked to it` | OT3-1002 `cf731fa2` (peer follow-teleport, client Lua) | fixed 1d7e11cf PASS 67.2 s; gate 1d7e11cf 2 of 2 |
| s434 FLAKY | `no creature the peer named stands in both players' own cell` | OT3-1003 `ffe111ea` (scenario) | fixed 1d7e11cf PASS 125.1 s |
| s59 FLAKY | `need the living, unique mudcrab visible to both clients` | OT3-1005 `2f86c211` (scenario; also s51, s109, s164) | fixed 1d7e11cf: s59, s51, s109, s164 PASS |
| s991 FLAKY | `timeout (30000ms) waiting for: the server granted the conversation with Fargoth (DialogueLock)` | OT3-1007 `4cf6b381` (scenario) | fixed 1d7e11cf PASS 133.4 s |
| s992 FLAKY | `at the Balmora port: ... puppet ... did not converge (72.1 u, eps 64)` | OT3-1006 `92c7856c` (client Lua) | WebGL2 leg failed again on `wg 1d7e11cf` for a scenario order, fixed by `8057311f` (below); not yet proven |
| s994 FAIL | `high: the far shore is not drawn 20 s after arrival ... a capacity verdict ... (lanes 2, lane cpus 16 of 32, load 9.3 10.2 9.8 ...)` (`:9225`) | none: a capacity check valid only alone (OT3-998 comment) | `s994alone-1d7e11cf.out:499` PASS 116.8 s: high at the 16384 ceiling from 0 s, mid at 12288, `lanes 1, lane cpus 32 of 32` |

The other 338 passed on the first try, among them every scenario of the 40-list but s340, s461 (1,000 trades, `:7415`), s463
(`:7507`), the main quest s445/s446, the nine first contracts s480-s488, s492 (OT3-993), s965 and s166.

**Fixed set on `1d7e11cf`** (`fixed-1d7e11cf.out`, 2 lanes, `HARNESS_RETRY=0`, 11:51-12:10 UTC): the 14 ids
`s171 s340 s434 s59 s51 s109 s164 s991 s123 s114 s117 s622 s407 s181` (the `s59` prefix also ran s590-s595) gave
`==> 20 passed, 0 failed over 2 lane(s)` (`:1220`), no FLAKY possible.

Earlier full sweeps of this window: `01d9ab99` (11-28 07:03-14:05, `full-01d9ab99.out:11521` `==> 342 passed, 10 failed`:
342 green, 4 FAIL (s492, s991, s992, s994), 2 FLAKY (s304, s463), 10 SKIP; each fixed: OT3-993, OT3-994, OT3-966,
OT3-978/986, OT3-990, OT3-999) and `17eabffd` (stopped at s198, did not finish).

### WebGPU acceptance (module 25)
WebGPU engines are baked with `OMW_WEBGPU=1` from the same head (`morrowind:webgpu-b7c6786`, `morrowind:webgpu-1d7e11c`)
and run against that head's peer, 1 lane, `HARNESS_RETRY=0`, Arc A750 (`renderer webgpu adapter=intel/gen-12hp`).
`HARNESS_RENDERER=both` runs the scenario once per renderer; the A/B scenarios run one client per renderer.

| Scenario (ticket) | Run | Verdict | What it says, what is pending |
|---|---|---|---|
| s992 walk (WG6, OT3-966/982) | wg b7c67860 | WebGPU **PASS** 297.5 s (`wg-s992-b7c67860.out:833`); WebGL2 FAIL (`:619`, the OT3-1006 puppet wedge) | pairs seyda-street ssim 0.9625, region-watch 0.9922, region-south 0.9074; frame p50 WebGL2 / WebGPU 28.07/49.58, 19.06/39.79, 18.46/25.45 ms. OT3-982 Merged on it |
| s992 walk | wg 1d7e11cf | **FAIL** on both (`wg-s992-1d7e11cf.out:591`, `:809`): `indoors: the puppet on walk-b moved 0 u` (1 u on WebGPU) `while walk-a walked 74 u` | a scenario order, fixed by `8057311f` (OT3-1006, after the bake). Every pair matched: ssim 0.90-0.99 (balmora-port 0.9038, interior 0.9602, interior-watch 0.9905); frame p50 WebGPU 1.3-1.9x WebGL2 (balmora-port 30.55/57.49 ms, interior 7.49/9.82 ms) |
| s989 renderer A/B (WG15, OT3-257) | wg b7c67860 | **FAIL** (`wg-s989-b7c67860.out:667`): `Balmora east-bank: parity 16.7% of pixels differ > 10%; Balmora rooftops: parity 12.1%` | cause OT3-1008: the dynamic view distance put the WebGPU client at its floor (fog near), not a fog bug; fixed by the `vdpin:` pin `1f21948a`. Seyda Neen pairs ok (ssim 0.86-0.98). WebGPU frame p50 1.3-2.0x WebGL2 (Balmora river 25.7/51.23 ms; shots at different view distances, see OT3-1008) |
| s989 renderer A/B | wg 1d7e11cf | **running** at the time of writing | first lines: both renderers `pinned at 16384`; Seyda Neen parity street 0.9692, coast 0.9037, shore 0.9706, grazing 0.9385, all `view distance 16384/16384 -> ok`, `no black land` on every shot so far. Balmora (the OT3-1008 proof and OT3-811's diagnostics) and Vivec pending |
| s1000 sky and weather (WG7, OT3-249) | wg b7c67860 | **FAIL** on both (`wg-sky-b7c67860.out:582`, `:937`) | dawn, rain and ash views judged `not a rendered scene` (dim frames), `the engine recorded no weather particle permutation` for ash, chargen timeout. Fixes `1c098077` (dim-frame judging), `e3f26191` (OT3-1009 ash storm and blight fallbacks), `3527de4c`; queued in chain15's `skywater` run on `1d7e11cf`, not run yet |
| s1001 water (WG8, OT3-250) | wg b7c67860 | **FAIL** on both (`:711`, `:1075`) | ripples and the flooded cabin judged `not a rendered scene`; fix `d3c8b117`; queued on `1d7e11cf`. OT3-1012 (WebGPU shore fringe, In Progress) and OT3-1013 (s1000-s1002 unpinned view distance) are open |
| s1002 shadows (WG9, OT3-251) | wg b7c67860 | **PASS** both: WebGL2 515.5 s (`:816`), WebGPU 519.1 s (`:1191`) | `RESULT webgl2: PASS: 8/8 shots`; OT3-251 Merged |
| s1010 post (WG10, OT3-252) | wg b7c67860 | **FAIL** (`wg-post-b7c67860.out:633`) | `webgpu live: 1 "[gpu] post: an omwfx pass has no WGSL module"`, debug-technique pairs ssim 0.40; fix `7395a3a0` (the debug technique's WGSL); queued on `1d7e11cf` |
| s1011 GUI (WG11, OT3-253) | wg b7c67860 | **FAIL** (`:899`) | chargen windows `never came up` on both renderers (the deep link's QA auto-chargen); fixes `e12785bf`, `3527de4c` (the second is after `1d7e11cf`); queued |
| s1012 depth (OT3-962) | wg b7c67860 | **FAIL** (`:1047`) | `webgpu: depth: only 0% of the depth view reads far`, pair ssim 0.37/0.42; fixes `7395a3a0`, `1d7e11cf`; queued |
| s1013 soft particles (OT3-984) | wg b7c67860 | **PASS** 920.2 s (`:1208`) | `pair smoke: ssim 0.9518`, `smoke-msaa: 0.9624`, `fire: 0.9889`, `RESULT: PASS: 3/3 pairs`; OT3-984 Merged |
| s1020 distortion bin (OT3-963) | wg b7c67860 | **PASS** both: 34.1 s and 36.2 s (`wg-s1020-b7c67860.out:516`, `:548`) | OT3-963 Merged |
| s990 look918 (OT3-918) | `hb7c6786` WebGL2 | **PASS** 367.0 s (`look918-b7c67860.out:515`), `RESULT: PASS: 4/4 shots` | bloomlinear compiles and changes the picture; OT3-918 Merged |
| s990 look925 (OT3-925) | `hb7c6786` WebGL2 | **FAIL** (`look925-b7c67860.out:509`): `command "mwscript:fargoth:DisableVanityMode" failed: timeout; ... hill-sun: a shot is missing` | the sun glare is now on by default (`2a66582d`, after `1d7e11cf`): unproven |

**Still pending for WebGPU** as of the `1d7e11cf` runs (nothing here changes the default renderer, which stays WebGL2 by
OT3-258's server switch). Since then, on `88b3e8a1`: s989 Balmora parity PASS 4/4 and OT3-811 fixed (the `88b3e8a1`
section above), which closes the first and third bullets below.
- **s989 parity after OT3-1008**: the `1d7e11cf` run above, Balmora east-bank and rooftops at one view distance.
- **OT3-983 performance**: WebGPU frames are 1.3-2.1x WebGL2 on the Arc in every exterior pair above (the target is 1.5x
  or better, and the maintainer's rule is match or beat before a default flip). `5e0d6f72` (OSG's per-draw state calls
  quiet in wasm, cached casts, lazy matrices) landed after the `webgpu-1d7e11c` bake: its effect is unmeasured.
- **OT3-811 black land on WebGL2**: root cause not proven. `8ccab4e9` adds the `blackLand` check and the composite-map
  diagnostics (`?terraindiag=1`) plus one fix (a composite compile that could not finish is re-queued). In the running
  s989 the Seyda Neen WebGL2 shots report `no black land (0% pure black above the HUD)` with
  `composite maps {"added":16,"compiled":32,...,"checked":32,"black":32,"blackMips":16,"retried":16,"lost":0,...}`; the
  Balmora shots, where the black land was seen, have not run yet. The counters are diagnostics to read, not a verdict.
- s1000, s1001, s1010, s1011, s1012 on a WebGPU bake with their fixes (chain15's `skywater` set, then the final head).

### Unit evidence
- Server suite on a `server/`-only pinned snapshot: `0ed264dd` 4263 tests, 3430 pass, 0 fail, 833 skipped
  (`npmtest-srv-0ed264dd.out`); `1d7e11cf` 4365 tests, 3430 pass, 0 fail, 935 skipped (`npmtest-srv-1d7e11cf.out`).
- Whole tree at `b7c67860` (`npmtest-whole-integ-b7c67860.out`): 4324 tests, 4288 pass, **1 fail**, 35 skipped. The fail
  was `OT3-249: the particle verdict reads the lines wgpu_scene.cpp prints`, a test reading the log call; fixed by
  `eb7ab246` (test only). Whole tree at `4c5e81c6` (`npmtest-whole-4c5e81c6.out`) was still running at the time of writing.
- Lua runner: `0ed264dd` 3630 passed, 0 failed (`lua-0ed264dd.out`); `1d7e11cf` 3675 passed, 0 failed (`lua-1d7e11cf.out`).

### Production build and deploy of `17eabffd`
`deploy/build-prod.sh` (`build-prod-17eabffd.out`): `ok   no omw_debug_* exports, no testHooks flag in the baked Lua
(/srv/e/25bf46200948)`, `ok   tables stamp: schema 3, Morrowind.esm, Tribunal.esm, Bloodmoon.esm (win1252), tool
17eabffd6290`, all 16 phase tables, `build-prod: done`. Deployed 2026-11-28 01:34 UTC on the maintainer's go-ahead
(`deploy-17eabffd.out`): `ok   smoke passed`, `host gate passed`, `notes: worlds listed: 1; engine 25bf46200948` (was
35f9f483822b). The script had no CDN token; the 18 stable page URLs were purged through the Cloudflare API by hand. It is the build live
now: `__ENGINE_VER = "25bf46200948"` on play.opentes3.com at the time of writing.

### Maintainer decisions of 2026-11-30
- **Deploy when proven**: the release deploys once the final head passes its bake, sweep and gate (OT3-998).
- **Open beta, uncapped, hosted files for everyone**: `[login] requireInvite = false` and the new `[content] serveToAll
  = true` (DECISIONS-V2 "OT3-161 / OT3-1011"; code `19480449`, scenario s243). **Superseded on 2026-12-01 by
  OT3-1058: invite-only stays at this release.**
- **WebGPU must match or beat WebGL2 before a default flip**; until then WebGL2 is the default (OT3-258's switch).
- **Fog reference 24576** on every tier (OT3-958, DECISIONS-V2; `83a7b96c`).
- **Sun glare on** for WebGL2 by default (OT3-925, `2a66582d`).
- **Flora alpha test**: the 27 flora meshes draw alpha-tested (OT3-964, `e88c2d30`).
- **Mesh hand-fixes** from the ranked list in docs/MESH-HANDFIX.md (OT3-214, In Progress).
- **Claude-simulated playtest**: the human playtest (OT3-159) is run by Claude with bots (s995, s996 `4c5e81c6`).
- **`/mwdata` stays on the origin** (OT3-44).

### Still open for the release (OT3-998), as of the 1d7e11cf runs
Superseded by the list in the `88b3e8a1` section above: items 2, 4 and the gate pair of item 1 are done on `88b3e8a1`;
s243 and s1030 ran and failed (a scenario count and a real bug); the rest carries over.
1. **Final-head bake and sweep**: engine and peer from the release head (`4c5e81c6` or later), a full 2-lane sweep, then
   the 40-list gate twice on it. The 11 commits after `1d7e11cf` change the engine, client Lua, page and server.
2. **s170 make-up** for gate run 1 on `h1d7e11c` (superseded if the final head's gate pair runs complete).
3. **Quest matrix** (OT3-645, solo and pair): last run on `8fcd3763` (`qm-solo-8fcd3763.out`), none since.
4. **s996** (the Claude-simulated playtest, two parties of four) has not run.
5. **s1030** (item states on real engines: OT3-965, 968, 969, 972-975, 991, 992) has not run; those tickets are Awaiting.
6. **s243** (open beta: no invite, hosted files for a new account) has not run.
7. **`deploy/build-prod.sh`** with verify-images on the final head (last verified: `17eabffd`).
8. **The deploy** with the live config's `[login] requireInvite = false`, `[content] serveToAll = true` and the new
   engine pin, with the maintainer's go-ahead for that deploy.
9. WebGPU (not a release blocker while WebGL2 is the default): the pending items above.

## Evidence 2026-11-27 (heads `c2ab0bde` to `8fcd3763`)

### Full sweep of `c2ab0bde`
Images `morrowind:hc2ab0bd` + `openmw-mp:hc2ab0bd`, 2 lanes, retry on, phase tables auto, clients on the Arc GPU
(`HARNESS_GPU` auto). 05:07:49-11:46:50 UTC. Log `full-c2ab0bde.out` (+ `-lane1.log`, `-lane2.log`).

`==> 347 scenarios over 2 lanes` ... `==> 336 passed, 8 failed over 2 lane(s)`: 336 PASS, **0 FLAKY**, 4 FAIL (each
failed both attempts, so 8 failed attempts), 7 SKIP (six measurement scenarios s470 s471 s710 s742 s850 s905, and s166:
no creature in -2,-7 that can outlive a sting). All four FAILs were the first run of a new scenario:

| FAIL | Assertion | Cause | Fix | Proof |
|---|---|---|---|---|
| s463 | `the trade request from lk-a never arrived ... last refusal to the asker: "busy"` | **real bug**: the Social panel a trade opened stayed open after the trade, so both stayed busy | OT3-952 `38f6eae2` (client Lua, engine rebake `h38f6eae`) | triage 8fcd3763 PASS (below) |
| s464 | `timeout waiting for: Almsivi Intervention landed in 4,-13 (Vivec, Temple)` | scenario: expected the wrong marker | OT3-439 `601ccb99` | rerun 22029b47 PASS 92.5 s |
| s912 | `shared on at -1 (an exterior is held)` | scenario: the ESM3 exterior water level is -1 | OT3-912/913 `2672fbbc` | rerun 22029b47 PASS 85.5 s |
| s943 | `timeout waiting for ... stands at the high door landing` | scenario: both players drowned at the sewer start | OT3-943 `22029b47` | rerun 22029b47 PASS 199.1 s |

The other full sweeps since `75690b46` (2-lane, logs `full-<sha>.out`) all finished with 1 to 5 FLAKY or did not
finish (`53e84629`; `00350fe0`, disk full); `c2ab0bde` is the only finished one with no FLAKY.

### s463 after the sweep
- rerun 22029b47 (13:25, images `h38f6eae`, 2 lanes): s464, s912, s943, s108 PASS; s463 FAIL both attempts,
  `after round 4: ... holds 0 iron dagger, the ledger says 2`: the drop hook takes the whole stack, a scenario
  assumption, fixed by OT3-439 `64a381c7`.
- rerun-s463 (13:33, images `h38f6eae`): **FLAKY**, first attempt `the trade ended without the swap:
  {"why":"no_trade",...}`. Root cause from the server log: a ~14 s event-loop stall at the run's first
  `commitTogether` (an fsync at synchronous FULL), so the peer and both clients reconnected and the trade ended in
  silence. Fixed by OT3-953 `5122c16b` (a dropped connection holds its trade side for a grace, every trade end is
  logged) and OT3-954 `acb6611c` (no fsync on the event loop). A FLAKY pass is not evidence.
- triage 8fcd3763 (ended 14:45, engine `h38f6eae` + peer `hacb6611`, 2 lanes): **12 passed, 0 failed**, all on the
  first attempt: s463 (189.5 s), s108, s426, s160, s163, s428, s431, s845, s134, s913, s203, s178. Log
  `triage-8fcd3763.out`.

### OT3-407 gate runs of 2026-11-27
`~/opentes3-work/gate.sh`: one lane, `HARNESS_RETRY=0`, phase tables auto, clients on the Arc GPU, then s170 and s241
through `run-fresh-install.sh`. Logs `gate-pair-<sha>.out` and `gate-rc{1,2}-<sha>/`.

| Run | Images | Journey list | s170 | s241 | Window (UTC), load at start |
|---|---|---|---|---|---|
| rc1-38f6eae2 | engine `h38f6eae`, peer `h38f6eae` | 25 passed, 0 failed | PASS 350.8 s | PASS 72.0 s | 11:47:16-12:32:42, 1.88 |
| rc2-38f6eae2 | same | 25 passed, 0 failed | PASS 260.5 s | PASS 71.1 s | 12:32:42-13:16:38, 3.16 |
| rc1-8fcd3763 | engine `h38f6eae`, peer `hacb6611` | 25 passed, 0 failed | PASS 300.8 s | PASS 71.3 s | 14:45:42-15:28:19, 4.23 |
| rc2-8fcd3763 | same | 25 passed, 0 failed | PASS 325.5 s | PASS 72.2 s | 15:28:19-16:20:37, 4.31 |

Both pairs ended `GATE PAIR END run1=0 run2=0`: 108 of 108 scenario runs passed with no retry.

The images match the heads: no engine or client-Lua file changed from `38f6eae2` to `8fcd3763`, so `h38f6eae` is the
engine of both; the peer `hacb6611` was built from `acb6611c`, and `8fcd3763` changes one test file only.

**What these runs are not.** `gate.sh` runs the 25 journey scenarios (the audit's DQ4 list), not the decided 40-list
of the 2026-11-19 runs: the 15 others (s200 s206 s207 s242 s340 s400 s401 s405 s406 s407 s425 s426 s427 s428 s432)
passed only in full c2ab0bde (2 lanes, retry on, none FLAKY, on the older `hc2ab0bd` images), and s426/s428 again in
triage 8fcd3763. So the formal 40-list gate has **not** run twice on one head since `75690b46`. During rc2-8fcd3763's
s170 a fan-out agent ran the Lua runner and one server test file (ci/capped.sh, about two minutes).

### Unit evidence
- Whole-tree server suite at `4a18fcaa` (ci/capped.sh, pinned snapshot): 3924 tests, 3893 pass, 0 fail, 31 skipped
  (`npmtest-full-4a18fcaa.log`).
- Whole-tree at `acb6611c`: 3967 tests, 3935 pass, **1 fail**, 31 skipped. The fail was keyroute.test.ts's OT3-278
  guard (`server prompts never open the Social panel by themselves`), which whitelisted the old literal OT3-952 moved;
  fixed by `8fcd3763` (test only). keyroute.test.ts at `8fcd3763`: 14 of 14.
- Peer image `openmw-mp:hacb6611` (suite on a `server/`-only copy of `acb6611c`): 3961 tests, 3313 pass, 0 fail, 648
  skipped (`bake-peer-hacb6611.log`).
- Lua runner at `8fcd3763`: 3376 passed, 0 failed.

### Still open after today
- The decided 40-list plus s170 and s241, twice on one head (see above).
- A full sweep on a head with OT3-952/953/954 (the `hc2ab0bd` images predate all three).
- s461 (1,000 trades) on the head: it last passed before the trade and persistence changes.
- No production build or deploy of any 2026-11-27 head; the last deploy recorded here is `75690b46` (2026-11-19).

## OT3-407 gate: PASSED twice in a row on `75690b46` (2026-11-19), LIVE

The full decided 40-list plus s170 and s241, twice on one head, `HARNESS_RETRY=0 HARNESS_LANES=1`, phase tables on,
clients on the Arc GPU, an otherwise idle machine.

| Run | Head | 40-list | s170 | s241 | Window (UTC) | Log |
|---|---|---|---|---|---|---|
| g40d-rc1 | 75690b46 | 40 passed, 0 failed | PASS 255.0 s | PASS 70.7 s | 15:38:17-16:46:31, load 4.73 at start | ~/opentes3-work/logs/gate-g40d-rc1/ (`GATE g40d-rc1 END ... journey=0 s170=0 s241=0`) |
| g40d-rc2 | 75690b46 | 40 passed, 0 failed | PASS 335.5 s | PASS 71.2 s | 16:46:31-17:56:01, load 3.70 at start | ~/opentes3-work/logs/gate-g40d-rc2/ (`GATE g40d-rc2 END ... journey=0 s170=0 s241=0`) |

An earlier pair on `cac7cf57` (g40c) stopped at 39/40: s432 lost its refusal line from the 400-line page log, a scenario
race fixed by OT3-837 (75690b46), which is why the head moved.

### What `75690b46` carries over `780a3d98` (27 commits)
OT3-821 to OT3-837: phase-aware area spells (OT3-825), revived actors stand up fresh (OT3-826/828/833), forced greetings
from a fighting NPC (OT3-827), a phase-ack gate on actor frames at relog (OT3-829), a fight bystander's held script
(OT3-831), the relog brandy credit (OT3-834), the Wraithguard's first-equip health shock (OT3-835), the main-quest back
path scenario (OT3-644, s660), the respawned avatar's spells (OT3-789), LAND stream failures (OT3-811), and scenario fixes
for s432, s660, s716, s720, s726, s728.

### Proof on the same code
- 2-lane triage sweep of `cac7cf57` (the same game code but OT3-835/837): s716 s718 s720 s726 s728 PASS clean, plus the
  gate scenarios; log ~/opentes3-work/logs/sweep-cac7cf57-results.txt.
- s660 alone on the `75690b46` images with the 0169386c scenario (scenario only), `HARNESS_RETRY=0`: PASS 170.9 s.

### Production images (`75690b46`, verified 2026-11-19)
`deploy/build-prod.sh` from the pinned worktree (gitignored inputs hard-linked). Peer suite inside the build: 3652 tests,
3184 pass, 0 fail, 468 skipped.
- Engine `opentes3:prod` 11c0b6e3493d: ok no omw_debug_* exports, no testHooks flag in the baked Lua (engine 35f9f483822b).
- Peer `opentes3-mp:prod` 538a849fd2f4: ok tables stamp schema 3, Morrowind/Tribunal/Bloodmoon (win1252); all 16 phase
  tables non-empty. Log ~/opentes3-work/logs/build-prod-75690b46.log.
- The gated test images are kept as `morrowind:rc-75690b46` and `openmw-mp:rc-75690b46`.

### Deployed
2026-11-19 18:24 UTC, `deploy/deploy-compose.sh ... --config-profile playtest`: the smoke beside the live site passed, the
data dir was backed up (`/opt/opentes3-mp/backups/*-20261119T182355Z`), and the host gate and single-player gate passed.
CDN purged (18 URLs). Live engine `35f9f483822b` (was `7d1fc11a918e`), both containers fresh, 0 restarts, `/worlds`
lists vvardenfell. OT3-811 waits for a look at a live coast; everything else in the range is Shipped.

### Other gate conditions
Unchanged from the `780a3d98` entry below: OT3-305 migration dry run PASS, OT3-308 closed by the maintainer, OT3-306
isolation soak PASS (2026-11-17, iso24), audit Phase 1 (OT3-438 and the nine faction first contracts) PASS.

## OT3-407 gate: PASSED twice in a row on `780a3d98` (2026-11-19)

The full decided 40-list plus s170 and s241, twice on one head, `HARNESS_RETRY=0 HARNESS_LANES=1`, phase tables on
(built from the retail ESMs), clients on the Arc GPU, an otherwise idle machine (no bakes, sweeps or agents).

| Run | Head | 40-list | s170 | s241 | Window (UTC) | Log |
|---|---|---|---|---|---|---|
| g40b-rc1 | 780a3d98 | 40 passed, 0 failed | PASS 300.3 s | PASS 71.4 s | 06:08:37-08:01:36, load 3.37 at start | ~/opentes3-work/logs/gate-g40b-rc1/ (`GATE g40b-rc1 END ... journey=0 s170=0 s241=0`) |
| g40b-rc2 | 780a3d98 | 40 passed, 0 failed | PASS 305.3 s | PASS | 08:01:36-09:12:13, load 2.80 at start | ~/opentes3-work/logs/gate-g40b-rc2/ (`GATE g40b-rc2 END ... journey=0 s170=0 s241=0`) |

The 40: s01 s03 s45 s53 s55 s100 s109 s118 s120 s121 s131 s134 s150 s155 s161 s178 s181 s183 s197 s198 s202 s203
s208 s209 s913 s200 s206 s207 s242 s340 s400 s401 s405 s406 s407 s425 s426 s427 s428 s432.

This supersedes the 2026-11-18 note that only 25 of the 40 had passed twice on `846a5381`: on `780a3d98` all 40 did.

### What `780a3d98` carries over `846a5381` (26 commits)
OT3-799/807 contract pay-at-capture, OT3-801/803/805/806/808 phase isolation follow-ups (phased script spawns, held
blows for refused forks), OT3-809/798 the chargen placeholder name, OT3-811 terrain stream failures, OT3-812 to
OT3-820 (s428 relog brandy: a peer remove takes only a peer-applied effect instance), OT3-714/715/758/787 forced
greetings and Tribunal paths, OT3-276 fact repair.

### Proof sweep on the same images (2 lanes, triage)
17 PASS (s150 s428 s460 s712 s713 s714 s715 s717 s719 s721 s722 s723 s724 s725 s760 s845 s977), s710 SKIP,
5 FAIL, all diagnosed (~/opentes3-work/diag/s7xx-780a3d98.md), fixes on OpenTES3 after 780a3d98, none in a gate path:
- s720, s726, s728: scenario only (00b71cc8, eaab1732, 448a490a/4fd3b834).
- s718: an area spell ignored phases, OT3-825 (b760ecc0).
- s716: a busy actor refused its forced greeting (29de2ad4) and a revived actor kept its combat package, OT3-826 (2346e502/22b4a4e2).
- s660: scenario waited on a puppet in a cell whose only actor is dead for A (7870f482); it exposed a one-frame
  actor leak to a relogged killer, OT3-829 (185f4313).
These ride the next bake (Tribunal/Bloodmoon two-player paths); they are known issues of `780a3d98`, not gate failures.

### Unit evidence
- Peer image build of `780a3d98` (deploy/build-prod.sh, the suite runs inside it): 3647 tests, 3181 pass, 0 fail, 466 skipped.
- OpenTES3 head `185f4313` (pinned snapshot, ci/capped.sh): 3651 tests, 3203 pass, 0 fail, 448 skipped; Lua runner 3142 passed, 0 failed.

### Production images (`780a3d98`, verified 2026-11-19)
`deploy/build-prod.sh` from the pinned worktree at exactly `780a3d98` (gitignored inputs fsroot/gamedata, icudt68l.dat,
deps/wasm64 hard-linked from the main checkout; the first attempt stopped on the missing demo data, by design).
- Engine `opentes3:prod` abcbc338dcb7 (09:22 UTC): ok no omw_debug_* exports, no testHooks flag in the baked Lua.
- Peer `opentes3-mp:prod` db2b9592e845 (09:37 UTC): ok tables stamp schema 3, Morrowind/Tribunal/Bloodmoon (win1252);
  ok all 16 phase tables non-empty; door-links 1768 cells, cell-water 237, weather-regions 16 regions / 1549 cells.
  The stamp reads `780a3d985307-dirty`: the worktree held one edited scenario (s660), which .dockerignore keeps out of
  both build contexts. "build-prod: done". Log ~/opentes3-work/logs/build-prod-780a3d98.log.
- The gated test images are kept as `morrowind:rc-780a3d98` and `openmw-mp:rc-780a3d98`.

### Other gate conditions
- Migration dry run OT3-305 on a copy of the live data: PASS (2026-11-17/18, see the 2026-11-18 update); restore drill OT3-657 PASS.
- Capacity soak OT3-308: closed by the maintainer 2026-11-17 (not a beta blocker).
- Isolation soak OT3-306: PASS 2026-11-17 08:35 UTC, iso24 (24 bots at mixed quest stages sharing cells, production phase tables) on images from 1d545cd5: 0 isolation violations, 0 crossovers, 0 persistence leaks, soak.ts exit 0 (the separate move-drop margin 2.21 % is tracked on its own ticket). Not re-run on 780a3d98.
- Audit Phase 1: main quest kill gates OT3-438 (s445, s446) and all nine faction first contracts PASS (s480-s488, last on one head a8e57a07/31b30b2e); s486's scenario race is fixed.

### Go/no-go
**Recommendation: GO for the UAT beta on play.opentes3.com with `780a3d98`** (invite code required, hosted files for
invited accounts). The gate passed twice on one head and the production images are verified. Open: OT3-306 passed on 1d545cd5
but was not re-run on this head, and the Tribunal/Bloodmoon two-player fixes listed above wait for the next build. The maintainer decides; nothing is deployed.

## Baseline 2026-11-12 (`7539ea3d`)

The first version of the module table, kept for history; the table at the top of this file replaces it.

Legend: **local** = measured by `bash wasm-build/lua-tests/run.sh` (817 checks) and `cd server && npm test`
(1452 tests, 1451 pass, 1 skipped, tsc clean) on the final head; **sweep** = needs the browser harness
(`ci/jenkins/run-harness.sh`) against freshly built `morrowind:test` + `openmw-mp:tier2`;
**human** = needs people; **owner** = the owner's decision or the frozen dashboard.

| Module | Gate (short) | Local evidence | Still open |
|---|---|---|---|
| 00 Prod hotfix | release strips test hooks and debug exports; patched snapshot refused | Lua runner: hooks off unless the bake wrote buildflags; server tests for the record whitelist and gold cap | sweep on a release-style bake; P7 (dashboard) is **owner** |
| 01 Security | no verified ESM = no `/mwdata` and no join; bans revoke sessions; placed objects protected | locker-esm, mwdata-serve, ban/session and object-ownership tests | sweep; H6 `/admin` TOTP is In Review; origin-firewall/Cloudflare items are **owner** (cancelled in Plane as ops) |
| 02 Death expiry | only levelled spawns and respawn-flagged actors expire | server tests | actor/death scenario on a fresh peer after 80 game-hours (**sweep**) |
| 03 Quest/phase generator | 20 cells + 20 quests spot-checked in game | generator runs in the image build | **human** spot-check |
| 04 Progress attribution | peer writes A's stage, B's doc byte-identical; non-admin joins ownerless world | server tests (`step7gate`, attribution) | **sweep** |
| 05 Server-owned character | cheat bot gains nothing; no false flags over 4 h | ledger/chargen/spell-record server tests | cheat-bot + 4 h honest run (**sweep**); OT3-95 (script classes on the peer) is **open, needs a design** |
| 06 One world | 20 bots on distinct characters in one world; old characters resume | single-world tests, migration test | 20-bot run (**sweep**); OT3-149 deferred to module 23 |
| 07 Per-character progression | two players on one quest at different stages both finish | `step7gate.test.ts` (two players, one quest) and per-character journal/global/topic tests | in-engine two-client run (**sweep**): s197 (one quest, two stages, both finish), s62 (story/rent globals, NPC locals, factions, crime per character), s203 (survives relog) |
| 08 Interest index | 500 bots/50 cells; each event reaches only its 3x3; loop lag p99 < 20 ms | `interest.test.ts`: every relay reached exactly its occupants; 10k relays about 31 ms, per-relay p99 0.0075 ms (relay slice only) | live loop-lag p99 with real bots (**sweep**) |
| 09 Roster delta | idle bytes/s/player flat from 50 to 500 bots | `presencedelta.test.ts`: 0 idle PresenceDelta bytes at 50 and 500 simulated players | engine rebake exercises the Lua handler (**sweep**) |
| 10 Batched persistence | 1,000-doc flush blocks the loop < 50 ms; kill writes no `world_global`; restore drill | `killtable`, `nowdebounce`, transaction tests | `restore-drill.sh` against a real hourly backup (**sweep/ops**) |
| 11 Cell queues | race test passes; RSS flat over a 2 h, 2,000-cell tour | `cellqueue.test.ts` (race on two cells and one cell, throw rollback) | 2 h RSS tour (**sweep**) |
| 12 Parties | scripted party of 4 runs 10 quests; 3 bots on a mudcrab all get credit | party/quest-credit/helper-reward/party-frame tests; Lua runner for the client | harness run (**sweep**): s198 (mixed-level party kill credit, own loot, helper/mentor gold, party credit, daily cap), s199 (levelled spawns at the lowest level present); **human** party playtest |
| 13 Clock and crime | 50 resting bots do not move the world clock | `worldtime`, personal-clock and jail-timer tests | 50-bot run; OT3-153 rent/restock check (**sweep**) |
| 14 Grief locks | griefer bot fails every row of the griefing and spell tables; 20 bots talk to Fargoth | grief-table, PvP-consent, spell-rule and dialogue-lock tests | griefer-bot run (**sweep**); s200 (story NPC spared, not lockable), s201 (placed item once per character), s202 (three talk to Fargoth at once); arrival stagger OT3-147 deferred |
| 15 Death, trade, storage | 1,000 scripted trades, no dup or loss; bound item cannot leave | trade, stash and bound-item tests | 1,000-trade run (**sweep**) |
| 16 Staff tools | admin restores one character to an hour ago while 20 bots play; audit row | staff-rename, offline-staff, audit tests | 20-bot restore run (**sweep**); dashboard pages are **owner** |
| 17 Region peers | published capacity with the peer in the loop; killing one region's peer affects only that region | `regions`, `capacitymetrics` tests; Node-only soak (first wall: hub of about 100 in one cell, 71% CPU, about 3,000 backpressure drops, loaded laptop, indicative only) | real two-peer kill test; capacity number with a peer (**sweep**) |
| 18 Server phases | per-character world (P3-P16, OT3-278); Raven Rock at 3 colony stages | Lua runner and server suite for facts, forks, escorts, party phase, capture | **sweep**, one scenario per gate line: P7 licensed kill beside a bystander s200 (asserts the fork, not the old respawn), unlicensed private fight s207; P3/P4 quest stage removes an NPC for that player only s206; P9 two players on the same escort s340; P10 quest items and locks per character s209, s201; P11 mixed party follows the leader's world s208; P12 cross-phase visibility s207/s208 (the other player never sees the private copy), refused interaction across phases by server tests only (`absent_in_phase`, locked-in-your-world; s209 notes it), no browser scenario yet; facts survive a relog and a server restart, for the owner only s242 (s428 on ot3-scen-b adds the full relog restore); staff clear s220. Raven Rock at 3 colony stages stays **deferred past 2.0** (Bloodmoon colony phases need a phase key per stage; no scenario) |
| 19 Engine variant refs | 100 players across 20 phased cells | none | **deferred past 2.0**, depends on 18 |
| 20 opentes3.com launch | new Google/Discord accounts sign in, upload three ESMs, reach chargen; zero-downtime deploy; stopped world pages someone | front door built | DNS/TLS/OAuth, R2/Worker, alerting, legal sign-off: all **owner** |
| 21 Open | full sweep, human playtest, capped beta | `docs/QA-PLAYTEST-V2.md` | sweep (**sweep**), playtest (**human**), beta (**owner**) |
| 22-25 | cleanup, built-in performance, WebGPU | not in scope for 2.0 | unscheduled |

## Evidence update 2026-11-16 (head `1e15ed9f`)

The table above is the 2026-11-12 baseline at `7539ea3d`; this section adds what 2026-11-15/16
measured. **Still no module gate is signed off**: nothing below is a quiet-machine sweep on one head.

**Harness sweep 2 (images from `be3e844c`): timing verdicts void.** It ran 5 lanes beside the
fan-out agents: load 118-142 on 32 cores, clients at 1-2 fps (below the engine's 200 ms frame cap,
so the game ran slower than real time). Lanes are now CPU-capped and triage sweeps take at most 2
lanes (`03204f83`, OT3-506). Passes on that sweep: s01 s03 s100 (FLAKY) s109 s118 s121 s178 s181
s197 s203 s206 s242. The confirmed failures, triaged:

| Failure | Cause | Fix |
|---|---|---|
| s161 | stale scenario: its fixed trader carries CharGenBoatNPC | `4f1215ac` (OT3-155) |
| s150, s70, s135 | stale: they asserted +8 h on the sleeper's clock; the default `restSky = "shared"` keeps the shared sky | `447d9216`, `c182a0ee` (OT3-278) |
| s120 | harness: `snapBeside` waited on selfDivergence, which the WoW model never sends | `097e6235` (OT3-518) |
| s183 | stale: booted without the launcher's provisional id | `10b60219` (OT3-520) |
| s134 (and s127) | stale: dropped the test-granted dagger before the server credited it | `e12c2cac` (OT3-522) |
| s131, s170 | stale since OT3-176 (death notice is cell + party only); harness respawn point was open water | `fd3e11bc`, `c149fda9`, `501a495d` (OT3-524) |
| s209 | harness: the mwscript hook ran before Fargoth was in A's 3x3 | `ae3f5b8e` (OT3-526) |
| s155 | **real bug**: `--start` and the void reset into the Census office took the PrisonMarker and landed outside the rooms | `8640f36b` (OT3-519) |
| every client (sweep 1) | **real bug**: the DifficultyBox layout never reached a bake | `85cea2dd`, `be3e844c` (OT3-505) |
| s340 | **real bug**: a released dialogue lock's answer was read as a refusal, the NPC stayed parked | `be287ae1` (OT3-352) |
| dialogue at 1-2 fps | **real bug**: the 1 s "window never opened" release fired before a slow frame opened it | `b3db7d27` (OT3-155) |

All of these are committed on `OpenTES3` and **unproven** until sweep 3 (images rebaking from
`1e15ed9f`, 2 lanes).

**Server-level module gate bots (OT3-509, `ea56822a`; `bots/gates.ts`, `test/modulegates.test.ts`).**
Real server in process, bots on real sockets. Engine-side behaviour still needs a sweep.

| Module | Full-size verdict (`GATE_FULL=1`) |
|---|---|
| 08 Interest index | **FAIL on load** (OT3-525). 500 bots / 50 cells: 0 full-roster scans in hot relays, 0 deliveries outside the 3x3, say 95737/95741, but loop p99 29 s on events and the loop stalled under moves. At 200 bots: events p99 284 ms, moves p99 35 ms. Partial fixes: `7816f22e` (OT3-515/525: hot relays on the interest index, prepared statements, PvP pairs in view only), `8e428af2` (OT3-452: encode a relayed event once), `d5df8d75` (OT3-527: display cap party lookup once per tick; 80 bots in one cell loop p99 2238 -> 85 ms). Remaining: batch frames per recipient, coalesce the peer pass on cell change. |
| 09 Roster delta | PASS: 89.0 B/s/player at 50, 98.8 at 500 (ratio 1.11). |
| 13 Clock and crime | PASS: 50 bots x 6 rests of 8 h, shared clock moved only by its own run; 50/50 levelled, 50/50 regained magicka. |
| 14 Grief locks | PASS: 12/12 grief rows, 24/24 spell rows, 20/20 Fargoth talkers. Found OT3-516 (ObjectMove had no owner check; fixed `7770f75e`). |

**Phase 2 bots (OT3-512, `f1170464`).** Module 15: 1,000 seeded randomized trades between 6 bots
over the real wire, seeds 0-6 and the default: no duplication, no loss (server-level gate met).
Module 05: the cheat bot found the redeclare dupe (OT3-513, fixed `7dd837c7`); `[economy]
redeclareCheck` ships **observe** (counted and logged); enforce is the maintainer's decision
(DECISIONS OT3-421). The 4 h honest-bot run has not run.

**Not run yet:** isolation soak (OT3-306), capacity soak (OT3-308), production build (OT3-302),
deploy (OT3-304, needs the maintainer's go-ahead), the formal OT3-407 gate (twice, 1 lane, no retry).

## OT3-407 gate: PASSED twice in a row on `d50fbbe1` (2026-11-16)

The formal playtest gate below, run as written: the 40-scenario list (the 35 + `s425 s426 s427 s428
s432`) with `HARNESS_RETRY=0 HARNESS_LANES=1`, phase tables on (`HARNESS_PHASE_TABLES=auto`, built
from `play/mwdata`), then `s170` and `s241` through `ci/jenkins/run-fresh-install.sh`, twice in a row,
on images baked from the release-candidate head `d50fbbe1` (`morrowind:test` TEST_HOOKS=1 and
`openmw-mp:tier2`, both from the build cache of that commit; `openmw/` unchanged since `cbaf0687`).

| run | start (UTC) | load at start | suite | s170 | s241 | end |
|---|---|---|---|---|---|---|
| 1 | 19:49:48 | 1.64 | **40 / 40 PASS**, 0 fail, 0 retry | PASS | PASS | 20:57:30 |
| 2 | 20:57:30 | 5.06 | **40 / 40 PASS**, 0 fail, 0 retry | PASS | PASS | 22:05:23 |

Logs: the coordinator's scratchpad `gate-1.out`, `gate-2.out`, `gate-*-s170.out`, `gate-*-s241.out`,
`gate.summary` (session a0df6f5d).

Conditions, stated plainly:
- Clients rendered on the laptop's Intel Arc A750 (`HARNESS_GPU=intel`, ANGLE gl-egl on Mesa iris;
  DECISIONS-V2 row 16), not software rendering.
- The machine was not perfectly idle. A coordinator wait loop (`read -t 30 < /dev/zero`, a bug: it
  does not sleep) kept ONE of 32 cores busy for most of both runs, and the production UI deploy
  (OT3-689, 21:21-21:24 UTC: image ship over ssh and a smoke test on the VPS) ran during run 2.
  Load stayed between 3 and 9 on 32 cores; both runs started under 8. No scenario failed or was
  retried. Judge the result with that in mind; the next gate run should use `sleep`.
- The playtest gate's other items: the migration rehearsal on a copy of live data passed (OT3-305,
  2026-11-16); the capacity soak (OT3-308) and the isolation soak (OT3-306) run next, after the
  release build.

## The playtest gate (OT3-407, decided 2026-11-13)

What proves a build is ready for the playtest (blocks OT3-159 go/no-go). All of it on ONE head,
the release candidate, with images built from it (engine `TEST_HOOKS=1` + tier2 peer).

**Machine.** The laptop (32 cores) or the builder, otherwise idle: no docker build, no `npm test`,
no other harness, load under 8 before the start. Software rendering is accepted (no GPU on
either box). `HARNESS_LANES=1`.

**How often.** The scenario list below passes **twice in a row** with `HARNESS_RETRY=0` (no retry:
a first failure counts). A failure is triaged (load, stale scenario, real bug); after a fix the
whole list runs twice again, not only the failed ones. Any client Lua or C++ change after the
gate run means a new bake and a new gate run.

**Scenarios (37).**

1. Journeys already in the suite (the 25 of the audit, DQ4):
   `s01 s03 s45 s53 s55 s100 s109 s118 s120 s121 s131 s134 s150 s155 s161 s178 s181 s183 s197 s198 s202 s203 s208 s209 s913`
2. Day one and the per-character world (OT3-428, OT3-278, the day-one lane):
   `s200 s206 s207 s242 s340 s400 s401 s405 s406 s407`
3. Standalone, each through `ci/jenkins/run-fresh-install.sh` (own gateway, empty data dir):
   `s170` (the operator's first evening) and `FRESH_SCENARIO=s241` (a new player from Discord
   sign-in, ESM upload and real chargen to standing beside a friend, OT3-427).

Command (the suite part):

    HARNESS_RETRY=0 SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
      SCENARIOS="s01 s03 s45 s53 s55 s100 s109 s118 s120 s121 s131 s134 s150 s155 s161 s178 s181 s183 s197 s198 s202 s203 s208 s209 s913 s200 s206 s207 s242 s340 s400 s401 s405 s406 s407" \
      LOG=wasm-build/harness-out/gate-1.log bash ci/jenkins/run-harness.sh
    HARNESS_RETRY=0 SRC=$PWD HOST_SRC=$PWD bash ci/jenkins/run-fresh-install.sh
    HARNESS_RETRY=0 FRESH_SCENARIO=s241 SRC=$PWD HOST_SRC=$PWD bash ci/jenkins/run-fresh-install.sh

The ot3-scen-b lane is merged (all five files are present on `OpenTES3` as of 2026-11-15), so its
restart and relog journeys `s425 s426 s427 s428 s432` are part of item 2. Add them to `SCENARIOS`.

**Besides the scenarios** (the 2026-11-12 decision, kept): the dry-run upgrade on a copy of the
production data (`server/scripts/restore-drill.sh` plus the migration rehearsal), one capacity soak
(OT3-308) and one isolation soak (OT3-306), and a manual two-account day-one dry run on two home
connections, timed per step (OT3-427 phase 0). The full sweep (OT3-158) is evidence for the module
gates above, not a precondition of the playtest.

**Not the gate.** A green unit suite, a scenario that passed only on its retry (FLAKY), a run on a
loaded machine, or a run on an older bake.

## How to close a gate

1. Build the images from the commit under test and run the full sweep (commands in CLAUDE.md,
   "Build and sweep commands"). The machine must be otherwise idle: the harness has 4-5 s timing
   assertions and a load of 60+ makes them fail for reasons unrelated to the code.
2. Triage each failure as: stale scenario (see `wasm-build/mp-scenarios/RETIRED.md` for how the
   retired ones were handled), load flake (re-run alone), or real bug (fix, then re-run the failures).
3. Move a ticket from Awaiting Bake/Sweep to Merged only when the scenario that covers it passes on
   the final head, and paste the verdict line on the module.

## Run plan for the per-character world (OT3-278, 2026-11-12)

Scenarios written for OT3-263..294 (s206-s220) and the existing ones the new rules touch (s51,
s118, s119, s120, s128, s157, s200), not run yet. Use the sweep command in CLAUDE.md with these
`SCENARIOS` strings, in this order, on one bake of the branch head. The engine MUST be baked with
`TEST_HOOKS=1` (and the tier2 peer rebuilt): s206 / s211 use the `setenabled:` / `activate:` hooks,
s209 the `mwscript:` hook, whose engine half is the new test-build-only Lua binding
`mp.testRunResult` (mwmp/luabindings.cpp, under `#ifdef OMW_TEST_HOOKS`, with
`DialogueManager::testRunResult` in mwdialogue/dialoguemanagerimp.hpp); s206/s207/s220 read the
probe's new `enabled` / `fight` fields and `actorProbeOff` (test builds); s211 reads the peer's new
`[mp] script activate consumed` line (peer C++, so the tier2 rebuild is required).

1. **Smoke, ~15 min** (boot, join, move, see each other, chat, a shared death under the new rules):
   `SCENARIOS="s01 s03 s10 s22 s51"`
2. **Targeted, ~2.5 h** (the new work; s210-s215 switch `[sharing] scriptClasses` on themselves and
   generate the scanner tables from play/mwdata):
   `SCENARIOS="s157 s200 s206 s207 s208 s220 s118 s119 s120 s128 s209 s210 s211 s212 s213 s214 s215 s216 s217 s218 s219 s204 s205 s300"`
3. **scriptClasses second pass, ~1.5 h** (existing quest scenarios with the switch on and the real
   tables, for every scenario of the run; `mp-harness.mjs` HARNESS_EXTRA_CONFIG / HARNESS_PHASE_TABLES):
   `HARNESS_DOCKER_ARGS='-e HARNESS_EXTRA_CONFIG=[sharing]\nscriptClasses=true -e HARNESS_PHASE_TABLES=auto' SCENARIOS="s62 s114 s123 s124 s184 s197 s200 s201 s202 s203 s206 s207"`
   (no spaces inside the value: run-harness.sh word-splits HARNESS_DOCKER_ARGS.)

s209 (quest items and locks: `mwscript:` hook, real phase tables from play/mwdata) and s216 (crowd
batching: reads `omwmp_move_crowd_deferred_total` / `omwmp_move_relay_now_total` /
`omwmp_move_batch_frames_total` from /metrics, 20 soak bots) are in the targeted run. s209 passes
on its gift half alone, and says so, if the tables list no Seyda Neen container/door with a lock op.
