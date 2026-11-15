# OpenTES3 (v2): module gate evidence

Status as of commit `7539ea3d` on `OpenTES3` (nothing pushed). Gates are the pass/fail tests written
in each Plane module description (project OT3). **No module gate is signed off yet**: the full harness
sweep on the final head has not run (see "How to close a gate"). This file separates what has been
measured from what is still open, so nobody reads a green unit suite as a passed gate.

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
