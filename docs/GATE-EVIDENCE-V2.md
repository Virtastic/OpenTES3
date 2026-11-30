# OpenTES3 (v2): module gate evidence

Status as of 2026-11-30, `OpenTES3` head `4c5e81c6`. The newest evidence is "Evidence 2026-11-28 to 2026-11-30" below,
which is the draft of OT3-998's release evidence. Gates are the pass/fail tests written in each Plane module description
(project OT3). **No module gate is signed off**: signing one is the maintainer's call, and every module but 04 still has
an open line (the "Still open" column). This file separates what has been measured from what is still open, so nobody
reads a green unit suite as a passed gate.

**The newest proven head is `1d7e11cf`, not the branch head.** The gate pair, the fixed set and s994 ran on the
`h1d7e11c` images. The 11 commits from `9dc163ef` to `4c5e81c6` change engine C++ (OT3-925 sun glare on by default,
OT3-958, OT3-983), client Lua (OT3-1004, the s1030 fixes), the page and the server (OT3-1011 `serveToAll`), so
`4c5e81c6` is proven by no run in this file. It needs its own bake, sweep and gate ("Still open for the release").

Legend: **full 0ed264dd** = the 2-lane full sweep of 2026-11-30 (below); **fixed 1d7e11cf** = that sweep's FLAKY set
again on `h1d7e11c`, no retry; **gate 1d7e11cf** = the OT3-407 40-list pair of 2026-11-30; **gate 17eabffd** = the
40-list pair of 2026-11-27 that went live on 2026-11-28; **wg b7c67860** / **wg 1d7e11cf** = the WebGPU set on the
WebGPU bakes of those heads; **full c2ab0bde**, **gate 11-27** and **triage 8fcd3763** = the 2026-11-27 runs (further
down); **local** = Lua runner and server suite; **human** = needs people; **owner** = the owner's decision or the frozen
dashboard. Logs are under `~/opentes3-work/logs/`; `file:N` is a line number in that file.

| Module | Gate (short) | Proven (scenario, run) | Still open |
|---|---|---|---|
| 00 Prod hotfix | release strips test hooks and debug exports; tampered snapshot refused; the usual sweep passes | `deploy/build-prod.sh` printed `ok   no omw_debug_* exports, no testHooks flag in the baked Lua` for `8fcd3763` (engine 17d15d5cecd6) and `17eabffd` (engine 25bf46200948, `build-prod-17eabffd.out`), both with all 16 phase tables and `tables stamp: schema 3`; full 0ed264dd: 344 of 345 scenarios green (338 first try, 6 FLAKY, all since fixed and 20/20 in fixed 1d7e11cf), 1 FAIL (s994, a 2-lane capacity verdict; PASS alone on `h1d7e11c`), 11 SKIP | no production build of `1d7e11cf` or `4c5e81c6`; P7 (dashboard) is **owner** |
| 01 Security | no verified ESM = no `/mwdata` and no join; bans end sessions; placed objects protected | full 0ed264dd: s104, s432, s201; gate 1d7e11cf: s432 2 of 2, s241 (Discord sign-in, ESM upload, real chargen) 2 of 2 | "session ends within a minute" and "cannot delete or relock a placed object" by server tests only; `/admin` TOTP is a follow-up ticket; the open-beta path (OT3-1011 `serveToAll`, scenario s243) has not run |
| 02 Death expiry | only levelled spawns and respawn-flagged actors expire | full 0ed264dd: s157, s22, s77 | the gate's run on a fresh peer after 80 game hours: no scenario for it |
| 03 Quest/phase generator | 20 cells + 20 quests spot-checked; production peer has non-empty phase tables | build-prod `ok   phase tables: ...` (16 files) and `ok   tables stamp: schema 3` on `8fcd3763` and `17eabffd`; every 2026-11-30 run had `phase tables: auto` | **human** spot-check; the quest matrix (OT3-645) has not run since `8fcd3763` |
| 04 Progress attribution | peer writes A's stage, B's doc unchanged; non-admin joins | Plane: completed 2026-11-12; full 0ed264dd and gate 1d7e11cf: s197 | none |
| 05 Server-owned character | cheat bot gains nothing; no false flags over 4 h | full 0ed264dd: s431 (honest player never punished), s782, s463 (`sweep-0ed264dd.out:7507`, OT3-990: a trade no longer repairs a worn item) | the 4 h honest run; s1030 (the OT3-965/968/969/972-975/991/992 item-state fixes on real engines) has not run; enforce for the observe checks is the maintainer's (DECISIONS OT3-421) |
| 06 One world | 20 bots on distinct characters in one world; old characters resume | full 0ed264dd: s216 (`sweep-0ed264dd.out:3004`, crowd batching), s178, s427; OT3-305 migration rehearsal PASS (2026-11-17/18) | no run named as this gate |
| 07 Per-character progression | two players on one quest at different stages both finish | full 0ed264dd: s197, s62, s203; gate 1d7e11cf: s197, s203 2 of 2; full 0ed264dd: main quest s445, s446 and the nine first contracts s480-s488 | a pass with `[sharing] scriptClasses` on (s965 runs one path with it on: PASS in full 0ed264dd) |
| 08 Interest index | 500 bots/50 cells; 3x3 only; loop p99 < 20 ms | 2026-11-16 gate bot: 0 full-roster scans, 0 deliveries outside the 3x3 | loop p99 at 500 bots failed on 2026-11-16 (OT3-525); nothing measured since |
| 09 Roster delta | idle bytes/s/player flat 50 to 500 | 2026-11-16 gate bot PASS (89.0 and 98.8 B/s) | nothing new |
| 10 Batched persistence | 1,000-doc flush < 50 ms on the loop; kill writes no `world_global`; restore drill | restore drills OT3-657 and OT3-305 PASS (2026-11-17/18); OT3-954 `persiststall.test.ts`; full 0ed264dd (after OT3-953/954): s178, s425, s426, s427, s428; gate 1d7e11cf: the same five 2 of 2 | the flush timing as a live run; OT3-954's power-cut recovery by unit tests only |
| 11 Cell queues | race test; RSS flat over a 2 h, 2,000-cell tour | `cellqueue.test.ts` | the 2 h tour |
| 12 Parties | party of 4 runs 10 quests; 3 bots on a mudcrab all get credit | full 0ed264dd: s198, s199, s136, s406, s407, s435, s437, s465; gate 1d7e11cf: s198, s208, s406, s407 2 of 2 (s198 failed once in g40b-4a2a73a7, fixed by OT3-997); s995 (agent-run party playtest) PASS on `01d9ab99` and `f04bb9d2` | s996 (two parties of four on the main quest and the Mages Guild, the maintainer's 2026-11-30 decision) has not run; a scripted party of 4 through 10 quests |
| 13 Clock and crime | 50 resting bots do not move the world clock | 2026-11-16 gate bot PASS; full 0ed264dd: s150, s135, s453, s182, s652; gate 1d7e11cf: s150 2 of 2 | a 50-bot engine-side run |
| 14 Grief locks | griefer bot fails every row; 20 bots talk to Fargoth | 2026-11-16 gate bot PASS; full 0ed264dd: s200, s201, s202; gate 1d7e11cf: s200, s202 2 of 2; s340 FLAKY in full 0ed264dd, fixed by OT3-1002, PASS in fixed 1d7e11cf and 2 of 2 in gate 1d7e11cf | a browser griefer-bot run |
| 15 Death, trade, storage | 1,000 trades, no dup or loss; a bound item cannot leave | full 0ed264dd (head after OT3-952/953/954 and OT3-990-992): s461 `PASS: 1000 trades (0 aborted cleanly) between two players; every item total is unchanged in the packs and in the server's record` (`sweep-0ed264dd.out:7415`, 6165.4 s, first try); s463, s466, s108, s845, s160, s163, s631 | the bound-item line by the server suite only; s1030 (item states, honest paths) has not run |
| 16 Staff tools | admin restores one character to an hour ago while 20 bots play; audit row | full 0ed264dd: s220, s101, s93 | the 20-bot restore run; dashboard pages are **owner** |
| 17 Region peers | capacity number with the peer; region kill isolated | OT3-308 closed by the maintainer 2026-11-17 | capacity number with a peer; the two-peer kill test |
| 18 Server phases | per-character world, gate lines (1)-(6) | full 0ed264dd, one scenario per line: (1) s200, s207, s242, s428; (2) s206; (3) s208; escorts s340 (FLAKY there, PASS in fixed 1d7e11cf); items and locks s209, s201; staff clear s220; gate 1d7e11cf: s200, s206, s207, s208, s209, s242, s340, s428 2 of 2; OT3-306 isolation soak PASS 2026-11-17 | (4) Raven Rock at 3 colony stages **deferred past 2.0**; (5) 100 players across 20 phased cells (OT3-209) not measured; (6) full sweep green: 0ed264dd had 6 FLAKY and s994, all fixed and passed on `h1d7e11c`, but no full sweep has run on a head with those fixes |
| 19 Engine variant refs | 100 players across 20 phased cells | none | **deferred past 2.0** |
| 20 opentes3.com launch | new accounts reach chargen; deploy reconnect < 20 s; a stopped world pages someone | `17eabffd` deployed 2026-11-28 01:34 UTC (below); full 0ed264dd and gate 1d7e11cf: s426 (deploy TERM and crash KILL under two partied players); s170 PASS in gate 1d7e11cf run 2 | alerting and the real-account sign-ins are **owner**; the open-beta deploy (`serveToAll`) waits on the final head |
| 21 Open | full sweep, human playtest, capped beta | full 0ed264dd (below); s995 agent-run playtest PASS (`playtest3-01d9ab99.out`, `playtest6-f04bb9d2.out`) | the playtest is now Claude-simulated (s996, not run); the open beta (OT3-161, uncapped by the 2026-11-30 decision) is **owner** to launch |
| 22-25 | built-in performance, cleanup, WebGPU | 25: the WebGPU acceptance table below (s1002, s1013, s1020, look918 PASS; s992 PASS on WebGPU) | 25: s989 parity, s1000, s1001, s1010-s1012 and OT3-983's frame cost still open; WebGL2 stays the default (OT3-258) until WebGPU matches or beats it; 22 unmeasured |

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

**Still pending for WebGPU** (nothing here changes the default renderer, which stays WebGL2 by OT3-258's server switch):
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
  = true` (DECISIONS-V2 "OT3-161 / OT3-1011"; code `19480449`, scenario s243).
- **WebGPU must match or beat WebGL2 before a default flip**; until then WebGL2 is the default (OT3-258's switch).
- **Fog reference 24576** on every tier (OT3-958, DECISIONS-V2; `83a7b96c`).
- **Sun glare on** for WebGL2 by default (OT3-925, `2a66582d`).
- **Flora alpha test**: the 27 flora meshes draw alpha-tested (OT3-964, `e88c2d30`).
- **Mesh hand-fixes** from the ranked list in docs/MESH-HANDFIX.md (OT3-214, In Progress).
- **Claude-simulated playtest**: the human playtest (OT3-159) is run by Claude with bots (s995, s996 `4c5e81c6`).
- **`/mwdata` stays on the origin** (OT3-44).

### Still open for the release (OT3-998)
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
