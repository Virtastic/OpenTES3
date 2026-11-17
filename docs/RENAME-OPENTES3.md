# Renaming openmw-web to OpenTES3: phase 2 plan (functional identifiers)

Ticket: OT3-675. Written 2026-11-16 against `OpenTES3` at `39d301bd`. **This document renames
nothing.** It is the inventory of every functional identifier that still carries an old name
after phase 1, and the plan for each: rename or keep, how to stay compatible with a running
production, in what order, and which test proves the step.

- **Phase 1** (separate commits on OT3-675) renames the project in text: comments, licence
  headers (`part of openmw-web` → `part of opentes3`), docs, page copy, log messages, package
  metadata. It changes no identifier that code, a config, a browser or an operator depends on.
- **Phase 2** (this plan) is what phase 1 left alone on purpose.
- **Phase 2 is done for part of it (OT3-713, 2026-11-17)**, each rename with a compatibility alias
  so the old name keeps working. Section 9 lists what was aliased, how, and when each alias can
  go. The ticket asked for more than the recommendations below (window.omw and the storage keys
  were "never" here); section 9 says how those were made safe.

Three constraints shape every decision below:

1. **play.opentes3.com is live and has accounts.** A rename must never sign a player out for good,
   lose a single-player save, unpin the engine, or drop a secret.
2. **v1 lives on the same VPS and in the same GitHub repository** (`main`, `dev`, `ovhcloud`;
   morrowind.virtastic.app). It is frozen. Nothing in this plan touches a v1 container, image,
   directory or branch. Two v2 containers mount v1 directories read-only
   (`docs/RELEASE-2026-11-17.md` G9); those paths stay as they are.
3. **OpenMW is the engine, not the old project name.** `openmw.js`, `openmw.wasm`, `openmw.data`,
   `openmw.cfg`, `openmw/`, `require('openmw.core')`, `/usr/local/bin/openmw`, `.omwsave`,
   `.omwscripts`, `omwfx` and the engine's own `OMW_*` shader macros are upstream names. They are
   out of scope for both phases.

## 1. Recommendations in short

| # | What | Decision |
|---|---|---|
| 1 | GitHub repository `Virtastic/openmw-web` and the 22 lines that link to it | **Rename.** GitHub redirects the old URL. Checklist in section 6. |
| 2 | Local checkout directory `openmw-web` | **Rename**, on an idle machine, with the checklist in section 6. |
| 3 | Local and test image tags (`morrowind:test`, `openmw-mp:tier2`, `openmw-simpeer:local`, `openmw-harness-peer:local`, `openmw-builder64:1`) | **Rename by retagging.** Production tags are already `opentes3:prod` / `opentes3-mp:prod`. |
| 4 | Metric prefix `omwmp_` (about 160 families) and the scrape job `omwmp` | **Done (OT3-713): `opentes3_`, the old names still emitted (9.2).** Was: **Rename once, now, or never.** No Prometheus scrapes production yet, so today it is one mechanical commit with no compatibility cost. Once a dashboard keeps history, keep the old prefix for good. |
| 4a | The engine image's default gateway upstream, `openmw-mp:8080` (`deploy/Caddyfile:144`) | **Done (OT3-713).** Rename to `opentes3-mp:8080`. `openmw-mp` is v1's container name; the live compose overrides it, so the change is free. |
| 5 | Operator environment variables (12 names, `OMW_ENGINE_PIN` first) | **Done (OT3-713): `OPENTES3_*`, the old names still read (9.1).** Was: **Optional.** If done: `OPENTES3_*` aliases, both names read, removal gated by the deploy pre-flight. Low value: v2 has one operator. |
| 6 | Everything a browser stores, the wire protocol, cookies, the `window.omw` bridge, engine env contract, Lua paths, lock and slice names | **Never**, section 5 gives the reason for each. **Except (OT3-713):** the localStorage/sessionStorage keys are renamed behind a two-way alias (9.3), and `window.opentes3` is added beside `window.omw` (9.4). |

The short prefix `omw` stays for good. It is also upstream OpenMW's own abbreviation (36 of the
100 `OMW_*` tokens in the tree are engine-side: `OMW_REVERSE_Z`, `OMW_ADD_EXE`, shader include
guards), so it can never be fully removed, and 2,355 lines of harness code read `window.omw`.

## 2. How the counts were made

All counts are `git grep -I` over tracked files at `39d301bd`, as "lines / files". They include
comments and docs that mention an identifier, so phase 1 moves a few of them slightly; the
identifiers themselves are untouched by phase 1. Section 8 lists the commands.

Totals for the old names:

| Pattern | Lines / files | Mostly |
|---|---|---|
| `openmw-web` | 1,152 / 1,048 | 1,016 are the SPDX header line (phase 1) |
| `OpenMW-Web` | 168 / 163 | "Modified by … for the OpenMW-Web port" headers (phase 1) |
| `virtastic` | 1,216 / 1,164 | 1,017 are the copyright line (unchanged, see 3.14) |
| `openmw-mp` | 123 / 46 | image names, the npm package name |
| `omwmp` (any case) | 716 / 88 | metrics, storage keys, one cookie |
| `OMW_` | 725 / 297 | 100 distinct tokens: 64 project, 36 engine-side |
| `OPENMW_MP_` | 129 / 42 | 15 names, the engine's multiplayer environment |
| `\bomw\b` | 4,061 / 498 | `window.omw` (2,355 / 265) |
| `__omw` | 538 / 72 | 92 distinct page globals |
| `morrowind:test` | 13 / 8 | the local engine image tag |

## 3. Inventory

"Defines" is where the name is read or created. "Consumes" is everything that must change in the
same step, or keep working across the step.

### 3.1 Environment variables

**(a) Operator-facing: set, or settable, on the production host.** 12 names with the old prefix.

| Name | Defines (reads it) | Consumes (sets or documents it) |
|---|---|---|
| `OMW_ENGINE_PIN` (29 / 10) | `server/src/config.ts:1144` (wins over `[engine] pin`; blank falls through) | **the live peer compose** passes `OMW_ENGINE_PIN=${OMW_ENGINE_PIN:-}` and the release plan puts the value in that project's `.env` (`docs/RELEASE-2026-11-17.md` 2.2, 9.4); `deploy/lib/smoke-candidate.sh:105` (allowlist copied from the live container); both example configs; `wasm-build/version-engine.sh`; `server/test/enginepin.test.ts` |
| `OMW_CONFIG_PROFILE` (8 / 6) | `server/src/configcheck.ts:496` | smoke-candidate allowlist; example configs; `docs/PLAYTEST-DRYRUN.md`; `server/README.md` |
| `OMW_PHASE_TABLES` (122 / 56) | `server/src/core/tables.ts:114` | `deploy/build-prod.sh` (`PHASE_TABLES=host` mode); smoke-candidate allowlist; `ci/jenkins/run-harness.sh`; `wasm-build/mp-harness.mjs`; `server/bots/*`; 20 test files; 18 scenarios |
| `OMW_OIDC_GOOGLE_SECRET`, `OMW_OIDC_DISCORD_SECRET` (6 / 5) | `server/src/config.ts:871` (built as `` `OMW_OIDC_${ID}_SECRET` ``) | both example configs; `configcheck-production.test.ts`, `playtest-profile.test.ts` |
| `OMW_HEAP_MB` (7 / 6) | `server/docker-entrypoint.sh:110` | **baked default** `ENV OMW_HEAP_MB=512` in `server/Dockerfile.simpeer:210`; smoke-candidate allowlist; `server/bots/run-playtest-soak.sh`; `entrypoint.test.ts`, `deploy-smoke.test.ts` |
| `OMW_DATA`, `OMW_CLIENT`, `OMW_PORT`, `OMW_BASE_PORT` | `server/docker-entrypoint.sh:29,71,119`; `OMW_CLIENT` also `server/src/net/client-routes.ts:33` | `deploy/deploy-compose.sh`; `entrypoint.test.ts`; `client-routes.test.ts`; 2 scenarios |
| `OMW_RUN_AS` (4 / 3) | `server/docker-entrypoint.sh:51` | **baked** `ENV OMW_RUN_AS=node` / `=app` in `server/Dockerfile:84`, `server/Dockerfile.simpeer:201` |
| `OMW_SQLITE_CHECK` (3 / 2) | `server/src/persist/sqlite.ts:89` | `docs/PLAYTEST-DRYRUN.md` |

Per the repo's own record of the host (`docs/RELEASE-2026-11-17.md` 2.2), the live compose files
set exactly these: engine `MP_UPSTREAM=opentes3-mp:8080` (and, after the release edits,
`MP_STRIP_CDN_HEADER`, optionally `MP_TRUSTED_PROXIES`); peer `OMW_ENGINE_PIN`. Only
`OMW_ENGINE_PIN` carries an old prefix on the live host today.

**(b) No old name: keep.** `MP_UPSTREAM` (22 / 13), `MP_TRUSTED_PROXIES`, `MP_STRIP_CDN_HEADER`
(10 / 4) are read by `deploy/Caddyfile` in the engine image. `MP` is "multiplayer", not the old
project. `LOG_LEVEL`, `ENGINE_TAG`, `PEER_TAG`, `HARNESS_*`, `SCENARIOS`, `MWDATA_DIR` likewise.
**The variable's default is an old name, though:** `deploy/Caddyfile:144` is
`reverse_proxy @gateway {$MP_UPSTREAM:openmw-mp:8080}`, and `openmw-mp` is the name of v1's
gateway container (`docs/archive/AGENTS-v1.md`). See 4.1a and section 7, finding 1.

**(c) Test-only switches: never alias.** `OMW_ALLOW_TEST_BUILDS`, `OMW_ALLOW_HARNESS_AUTH`,
`OMW_NO_PROBATION`, `OMW_DEV_BOTS`, `OMW_TRIAGE_DIAG`. Read in `server/src/config.ts:1458-1470`,
`core/triage.ts`, `dev/testbots.ts`. They are **named in two guard lists**:
`TEST_ONLY_ENV` in `server/src/configcheck.ts:60` and in `deploy/deploy-compose.sh:209-215`, which
refuses to deploy when the host compose sets one. An alias would be a second spelling that both
guards must also know; a missed one is a production server with harness login on.
`OMWMP_NET_DELAY_MS` and `OMWMP_NET_STALL` (25 / 13; `server/src/net/netdelay.ts:60`) are harness
link shaping in the same family (see section 7, finding 3).

**(d) Internal process contract: keep.** `OMW_WORLD_ID` (16 / 6): the gateway sets it on the world
child (`server/src/gateway/worlds.ts:254`); `server.ts:276` and `net/http.ts:69` read it. Both
ends are one image.

**(e) Engine contract: keep.** `OPENMW_MP_*` (15 names, 129 / 42) and `OPENMW_HEADLESS` (28 / 21).
Read by C++ `getenv` in `openmw/apps/openmw` (`mwmp/luabindings.cpp`, `mwmp/puppets.cpp`,
`engine.cpp`, `mwmechanics/*`, `mwworld/scene.cpp`). Set by `play/index.html` (the browser
engine's `ENV`), by `server/src/core/simpeer.ts:382` (the native peer) and by
`wasm-build/mp-harness.mjs:473`. Each setter ships in the same image as its reader.
`OPENMW_MP_NAME` / `OPENMW_MP_PASS` would be operator-set only on a remote peer host
(`server/src/peers/remotepeer.ts`, `docs/PEER-CLUSTER-STAGE4.md`); the release layout has one peer
container and no such host.

**(f) Build-time and page constants: keep.** `OMW_WASM64`, `OMW_WEBGPU` (54 / 21: Dockerfile `ARG`,
a C++ macro and a harness switch), `OMW_TEST_HOOKS` (49 / 26: CMake `-D`, C++ macro),
`OMW_BULLET_MT`, `OMW_FORCE_INC`, `OMW_BUILD_DIR`, `OMW_MAX_MEMORY`, `OMW_PROFILING`,
`OMW_CLOSURE`, `OMW_RTT_NATIVE_Y`, `OMW_TABLES_BUILD_ID`; the page constants `OMW_GPU_FEATURES`,
`OMW_RENDERER_POLICY`; engine debug env `OMW_SHADOW_DEBUG`, `OMW_FORCE_NORMALS_RT`.

**(g) Harness, CI and dev only: keep.** `OMW_SIM_PEER_BIN` (118 / 114, of which 110 scenario files),
`OMW_SIM_PEER`, `OMW_PEER_BIN`, `OMW_ALLOW_SKIP`, `OMW_FRESH_DATA`, `OMW_HARNESS_WINDOW`,
`OMW_PERF_REBASELINE`, `OMW_S171_*`, `OMW_STEP_TIMEOUT_MS`, `OMW_CHAT_BUDGET_MS`,
`OMW_TEST_TABLES`, `OMW_TESTS_MAX` (`ci/capped.sh`), `OMW_SMOKE_POLL`, `OMW_SMOKE_MEMINFO`,
`OMW_SIMPEER_IMAGE`, `OMW_LOG_LEVEL`, `OMW_MWDATA`, `OMW_MWDATA_S3_*` (`play/server.py`, the v1 dev
server). `OMW_` appears in 124 files under `wasm-build/mp-scenarios`.

**(h) Engine-side tokens: out of scope.** 36 tokens: the omwfx macros (`OMW_REVERSE_Z`,
`OMW_NORMALS`, `OMW_HDR`, `OMW_API_VERSION`, …), the CMake helper `OMW_ADD_EXE*`, and the GLSL
include guards `OMW_GUARD_*` / `OMW_VGUARD_*` / `OMW_SUN_UNIFORMS` under `openmw/files/shaders`
and `fsroot/resources/shaders`. Player shader mods rely on the omwfx names.

### 3.2 Prometheus metrics

| Item | Count | Defines | Consumes |
|---|---|---|---|
| `omwmp_*` series | 655 / 80; 162 distinct tokens in `server/src` (one is the cookie `omwmp_oauth`, so about 160 metric families) | `server/src/metrics.ts` (161 lines) plus 18 other files under `server/src` that name a metric in a comment or log hint. Names are string literals; there is no prefix constant | see below |
| scrape job `omwmp` | 55 / 7 (`job="omwmp"`, `job_name: omwmp`) | `deploy/monitoring/agent/prometheus-agent.yml:22` | `alerts.yml`, `tickets.yml`, both `*.test.yml`, `README.md`, `RUNBOOK.md` |
| rule groups `omwmp-page`, `omwmp-probe-health`, `omwmp-ticket*` | 5 names | `deploy/monitoring/alerts.yml`, `tickets.yml` | Alertmanager shows them |

Consumers of the metric names:

- **Alert and ticket rules:** `deploy/monitoring/alerts.yml` (10 lines), `tickets.yml` (30),
  `alerts.test.yml` (2), `tickets.test.yml` (14), `RUNBOOK.md` (14). 25 distinct names in the two
  rule files. **No test in `server/test` reads `deploy/monitoring`;** the rule tests run only
  through `promtool` in a container (`deploy/monitoring/README.md:83`).
- **Soak and capacity tooling that parses `/metrics` text, live and from saved captures:**
  `server/bots/soak.ts` (17), `soak-verdict.ts` (21), `measure.ts` (11), `isolation.ts` (9),
  `run-playtest-soak.sh` (3); `server/tools/census-export.mjs` (`METRIC = 'omwmp_census_total'`).
  33 distinct names.
- **The admin dashboard:** `server/src/net/admin/ops.ts:56` groups series by the word after the
  prefix.
- **Tests:** 127 lines in 19 files, 72 distinct names (`metrics.test.ts` 24, `measure.test.ts` 17,
  `capacitymetrics.test.ts` 17, `soakverdict.test.ts` 13, `econstats.test.ts` 12,
  `gatewaymetrics.test.ts` 11).
- **Harness scenarios:** 28 lines in 8 files, 21 distinct names (`s431`, `s216`, `s42`, `s213`,
  `s212`, `s207`, `s93`, `s390`).
- **Operator docs:** `docs/PLAYTEST-OPS.md` (30), `server/PROTOCOL.md` (29), `server/README.md`
  (24), `docs/PLAYTEST-DRYRUN.md` (14), `server/config.default.toml` (33, comments).

State of production: **nothing scrapes it.** `docs/RELEASE-2026-11-17.md` G6 records no Prometheus
or Alertmanager on the host and `[metrics]` off. `deploy/monitoring/` still targets v1: container
`openmw-web:8080`, probes of `morrowind.virtastic.app`, external label `box: virtastic-ovh`,
container names `openmw-web-prom-agent` and `openmw-web-node-exporter`.

### 3.3 JS globals and the page bridge

| Item | Count | Defines | Consumes |
|---|---|---|---|
| `window.omw` (`state`, `send`, `queue`, `on`, `emit`) | 2,355 / 265 | `play/index.html:10`; filled from C++ by `openmw/apps/openmw/mwmp/luabindings.cpp:2253-2343` (`mp.set`, `mp.emit`, `mp.pollCommands`) | **2,281 lines in 247 files under `wasm-build/mp-scenarios`**: 232 of the 252 scenario files and 14 of the 17 shared helpers; `wasm-build/mp-harness.mjs` (7); 5 test files |
| state mirror keys (`window.omw.state.<key>`) | 167 distinct keys, 2,479 uses | client Lua `mp.set('<key>', …)` in `openmw/files/data/scripts/mp` | scenarios (`actorProbe` 140, `pose` 130, `puppetedActors` 102, `cell` 97, …), the page overlays |
| `__omw*` page and `Module` globals | 538 / 72, 92 distinct | `play/index.html` (316 lines) | 26 scenario files (70 lines), 10 test files (54), C++ `EM_ASM` in `openmw/apps` and `openmw/components` (49 lines in 18 files), `play/launcher.html`, `play/streamfs.js`, `wasm-build/patches`, `deploy/Caddyfile` (a comment) |
| `Omw*` script objects (`OmwSpMods`, `OmwSpSaves`, `OmwWgpu`, `OmwChooser`, `OmwModsUi`, `OmwWait`) | 93 / 20 | `play/*.js` | `play/index.html`, `play/launcher.html`, tests that load the scripts in a VM |
| exported C symbols `omw_*` (`_omw_pump_frame`, `_omw_set_resolution`, `_omw_save_settings`, `_omw_webgpu_start`, `omw_debug_*`, …) | about 25 names | C++ under `openmw/apps/openmw` and `wasm-build/webgpu` | `play/index.html`; **`deploy/lib/verify-images.sh:33` greps the production `openmw.js` for `omw_debug_`** to prove a build has no test hooks |
| DOM ids and CSS classes `omw-*` | 101 distinct, 489 uses in `play/` | `play/index.html`, `play/launcher.html` | 313 uses in 84 scenario and test files |

### 3.4 Browser storage, IndexedDB, OPFS, cookies

All storage is per origin (play.opentes3.com). A v1 browser profile on morrowind.virtastic.app
shares none of it.

| Store | Key or name | What is lost if the name changes without a migration |
|---|---|---|
| IndexedDB (IDBFS, one database per mount path) | `/omwsp/demo`, `/omwsp/mw` (`play/spsaves.js:36`; 52 / 11 for `omwsp`) | **every single-player save**, settings and key bindings. Each row is keyed by its absolute path, so the path is inside the data |
| IndexedDB (IDBFS) | `/userdata` | online client settings. No old name |
| IndexedDB | `omw-launcher` (store `handles`, `play/index.html:3941`) | the remembered local Data Files folder; the player picks it again |
| OPFS | directory `omw-sp-mods` (`play/spmods.js:24`); in-engine mount `/omwspmods` | every mod a single player installed (can be gigabytes) |
| OPFS / Cache API | `sfs-chunks-v1`, `mwdata-chunks-v1` (`play/streamfs.js`) | cached game data, refetched. No old name |
| localStorage | `omwmp:resume`, `omwmp:returning`; `omw.sp.*` (`boot`, `good.<src>`, `saveProfiles.<src>`, `modsChanged`, `modsGame`, `persistAsked`, `persistWarned`, `seeded.<src>`, `migrated.v1`; 26 / 6); `omw.renderer`, `omw.touch`, `omw.reviveMode`, `omw.plates`, `omw.chatHidden`, `omw.hudParty`, `omw.hudCompass`, `omw.chooser.last`, `omw_ss`, `omw_warm`, `omw-mp-tour`, `omw-mp-intro` | the resume ticket (one extra sign-in), the "safe mode" record of the last good mod set, which save belongs to which mod profile, the `migrated.v1` and `seeded.<src>` markers (losing them re-runs the one-time moves, which are written to be re-runnable), and UI preferences |
| sessionStorage (dies with the tab) | `omw-mp-session` (14 / 5: the launcher's sign-in, with the locker token), `omwmp:bootfrag`, `omwmp:switchAt`, `omwmp:chatlog`, `omwmp:stateRetry`, `omwmp:resume`, `omwmp:prov`, `omw.chooser.intent`, `omw.gpuLost`, retry counters `omw-mem-retries`, `omw-net-retry`, `omw-layer-redirects`, `omw-sso-rescues`, `omw-badcontent-reloaded` | a tab open across the deploy is signed out or loses its reload guard |
| Web Locks | `omw-sp-running-<source>` (`play/spsaves.js:298`) | two tabs running different builds would not see each other's lock, and a save import could run under a live game |
| Admin dashboard (`server/web/app.js`) | `omwmp_admin_token`, `omwmp_wizard`, `omwmp_setup_key` (session), `omwmp_checklist_hidden`, `omwmp_mods_seen` (local); 8 / 2 | an operator signs in to `/admin` again |
| Cookie | `omwmp_oauth` (`server/src/auth/routes.ts:34`; `Path=/auth`, 600 s; 7 / 3) | a sign-in in flight during the deploy fails once |
| Cookie | `omw_mw` (`server/src/data/locker-routes.ts:52`; `Path=/`, 24 h; 12 / 3) | `/mwdata` requests are refused until the page mints a new one |

`omwmp:resume` is also written from C++ (`openmw/apps/openmw/mwmp/luabindings.cpp:2314-2328`), so
that key is baked into `openmw.wasm` as well as the page.

### 3.5 Wire protocol

| Item | Count | Defines | Consumes |
|---|---|---|---|
| WebSocket subprotocol `omw-mp.2` (prose name "omw-mp/2", older "omw-mp/1") | 37 / 26 | `server/src/net/ws.ts:15` (`SUBPROTOCOL`; other values are rejected) | the browser engine and the native peer: `openmw/apps/openmw/mwmp/netmanager.cpp:188` (compiled in); `server/bots/healthcheck.mjs`, `fanout-bench.ts`; `server/test/helpers.ts` and 4 tests; `server/PROTOCOL.md` |
| Internal headers `X-Omw-Client-IP`, `x-omw-admin-actor`, `x-omw-admin-name`, `x-omw-admin-role` | 16 / 12 | `server/src/net/http.ts:66`, `server/src/net/admin/auth.ts:57` | stripped from client requests by `deploy/Caddyfile:161` (**engine image**), `server/src/net/admin/caddy-config.ts:61`, and by prefix in `server/src/gateway/admin.ts:319` (`k.startsWith('x-omw-')`); `ci/jenkins/verify-mp-hardening.sh` |
| Message types, binary frame ids, URL paths (`/w/*`, `/auth/*`, `/locker/*`, `/worlds`, `/ws`, `/mwdata`), query parameters (`?mp=`, `?nomw`, `mplocker`, `mpchar`, …) | none carries an old name | `server/src/proto/*`, `server/PROTOCOL.md` | (`?nomw` means "no Morrowind data", not the engine) |
| Lua global events `MP_*` | 211 distinct | `openmw/apps/openmw/mwlua/luamanagerimp.cpp:288`, `scripts/mp/*.lua` | `MP` = multiplayer. No old name |

### 3.6 Config keys and files on disk

- **Config keys:** no key in `server/config.default.toml` or the two example configs carries an old
  name. `[server] name = "OpenMW-Web server"` is a default *value* shown in `SessionHelloOk` and
  `/status`: phase 1.
- **Data directory:** all 55 file names in `server/src` (`players.db`, `accounts.db`,
  `world.db`, `identities.db`, `tables-stamp.json`, …) are clean. The export download is already
  `opentes3-export.json`.
- **Old-name leftovers:** backup download name `openmw-web-backup-<date>.tar.gz`
  (`server/src/net/admin/ops.ts:103`, `server/web/app.js:4680`); temp directory prefixes
  `omw-mod-stage`, `omw-mp-data-`, `omw-mpharness-`, `omw-mp-soak-`, `omw-peercheck-*`,
  `omw-oldtree-*`; the engine's debug file `omwmp_console.txt`; TOTP issuer default `'OpenMW-Web'`
  (`server/src/net/admin/totp.ts:63`: a label in the authenticator app; changing it does not
  invalidate an existing enrolment).
- **Off-box backups:** the docs' example remote is `offsite:openmw-backups/`
  (`docs/OPS-RECOVERY.md`, `deploy/ops/check-offbox-backup.sh`). G5 in the release doc records
  that no backup remote exists on the host yet.
- **Host paths (from `docs/RELEASE-2026-11-17.md` 2.2 and G9):** v2 project directories are
  already `/opt/opentes3` and `/opt/opentes3-mp`. The peer mounts `/opt/openmw-mp/gamedata` and the
  engine mounts `/opt/morrowind/data` read-only: **both are v1's directories.**

### 3.7 Lua module paths and the log prefix

- `scripts/mp/*` (41 modules; 1,315 / 82, of which 990 lines in `wasm-build/lua-tests`),
  `mp.omwscripts`, storage sections `mpStory` and `mpCombat`, interface `MPAvatar`. `mp` =
  multiplayer. `deploy/lib/verify-images.sh:34` greps the production `openmw.data` for
  `scripts.mp.buildflags`.
- The `[mp]` log prefix: 486 / 83 (309 lines in the client Lua, 52 in 30 scenarios that match on
  it, 24 in `play/index.html`).

Neither carries the old project name.

### 3.8 Docker images, containers, networks

| Name | Count | Defines | Consumes |
|---|---|---|---|
| `opentes3:prod`, `opentes3-mp:prod` (+ `:prev`) | 35 / 5, 32 / 5 | `deploy/build-prod.sh:49-50` | the live compose files; `deploy/deploy-compose.sh`; `deploy-smoke.test.ts`. **Already new** |
| containers `opentes3`, `opentes3-mp`; network `opentes3` (local), an external network on the host | | `docker-compose.yml`, host compose | **Already new** |
| `morrowind:test` | 13 / 8 | the bake command in `CLAUDE.md`; `ci/jenkins/build-engine.sh` | defaults in `ci/jenkins/run-harness.sh:27`, `docker-compose.yml:38`; `docs/MEASUREMENTS.md`, `GATE-EVIDENCE-V2.md`, `WEBGPU.md` |
| `openmw-mp:tier2` | 32 / 17 | the bake command in `CLAUDE.md`; `ci/jenkins/build-server.sh:13` | defaults in `run-harness.sh:28`, `docker-compose.yml:54`; `server/bots/run-playtest-soak.sh`, `measure-loss.sh`; a log hint in `server/src/net/connection.ts:2158`; docs |
| `openmw-simpeer:local` | 10 / 9 | `ci/jenkins/run-harness.sh:46` (`docker tag`) | `wasm-build/Dockerfile.harness-peer:24` (`FROM`), `make-navmesh-template.sh`, `dev-local.sh` |
| `openmw-harness-peer:local` | 3 / 1 | `ci/jenkins/run-harness.sh:55` | the same script |
| `openmw-builder64:1` | 11 / 8 | `Dockerfile.builder64` (built by hand) | `Dockerfile:17` (`FROM`), `wasm-build/link-openmw.sh`, `ci/jenkins/build-engine.sh`, `CLAUDE.md`, `AGENTS.md` |
| Dockerfile target `tier2` | | `server/Dockerfile.simpeer:172` | `deploy/build-prod.sh:94`, `ci/jenkins/build-server.sh:24`, `CLAUDE.md`. AGENTS.md already says not to use tier vocabulary |
| `openmw-web:prod`, `openmw-mp:prod`, `openmw-mp:prev`, `openmw-mp-test`, `morrowind-test`, `ghcr.io/virtastic/openmw-web-server` | | **v1.** Mentioned only as history or in `ci/jenkins/deploy-test.sh` (v1 recipe) and `docs/archive` | never touch: OT3-544 was a v2 deploy overwriting v1's `openmw-mp:prev` |
| monitoring containers `openmw-web-prom-agent`, `openmw-web-node-exporter`; scrape target `openmw-web:8080` | 3 lines | `deploy/monitoring/docker-compose.monitoring.yml`, `agent/prometheus-agent.yml:28` | not deployed for v2 |
| scratch names `omw-soak-<id>`, `omw-cap` | | `server/bots/run-playtest-soak.sh:312`, `server/bots/README.md` | local only |

### 3.9 Build directories and scripts

`build-wasm64/`, `configure-openmw.sh`, `wasm-build/link-openmw.sh`, `.openmw-base-commit.txt`:
engine names, out of scope. `wasm-build/webgpu/omw_webgpu.cpp` is the only tracked project file
with `omw` in its name. `deps/wasm64` carries `/build` paths, not the host path (checked: 10 cmake
and pkg-config files reference `/build/deps`, none the checkout directory), so the directory
rename does not invalidate it.

### 3.10 Local machine names

| Name | Count | Defines | Consumes |
|---|---|---|---|
| systemd slice `omw-tests.slice` | 3 / 2 | `ci/capped.sh:11-12` | `CLAUDE.md`; every agent's test run |
| build lock `/tmp/omw-build.lock` | 14 / 10 | by convention (`CLAUDE.md`) | `deploy/build-prod.sh`, `server/bots/run-playtest-soak.sh`, `wasm-build/webgpu/fetch-shader-tools.sh`, 5 docs, one test |

### 3.11 External resources

| Resource | Where it appears | Notes |
|---|---|---|
| GitHub repository `Virtastic/openmw-web` | 22 / 12: `README.md`, `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/config.yml`, `docs/BUILDING.md`, `play/index.html:216` (the "Source" link every player sees), `server/web/play.html:183`, `server/web/app.js` (5), `ci/jenkins/Jenkinsfile:52` | section 6 |
| GitHub releases API `api.github.com/repos/Virtastic/openmw-web/releases/latest`, asset `openmw-web-<tag>.zip`, user agents `openmw-web-dashboard`, `openmw-web-setup-check` | `server/src/net/admin/update-engine.ts:32,91,247`, `routes.ts:807`, `setup-check.ts:59` | v1's self-update. **Deployed v1 installs call this URL and expect this asset name** |
| `ghcr.io/virtastic/openmw-web-server` | `docs/archive` only | v1's published image. A repository rename does not rename a container package |
| Asset pack file `openmw-web-assets.bsa` | 23 / 12: `play/index.html:3169` (`ASSET_PACK_NAME`), `play/streamfs.js:931`, `wasm-build/build-assetpack.py`, 4 tests, `ci/jenkins/smoke-test.sh`, `THIRD-PARTY-LICENSES.md`, `docs/LEGAL.md` | a file name, not a bucket. It is written into the player's `openmw.cfg` as `fallback-archive=`, is part of the chunk cache key, and on the host it sits in v1's `/opt/morrowind/data` |
| `/.well-known/openmw-web-verify` | `server/src/net/admin/setup-check.ts:40`, one test | v1 setup wizard's domain check |
| Jenkins job `openmw-web-dev`, `build.dev.virtastic.app`, `morrowind.dev.virtastic.app`, `upload.virtastic.app`, `mp.virtastic.app` | docs and `ci/jenkins` | v1, retired |
| Domains `play.opentes3.com` (79 / 30), `opentes3.com`, `data.opentes3.com` | | **already new** |
| `morrowind.virtastic.app` | 33 / 16 | v1's live host. Stays |
| OAuth applications (Google, Discord) | not in the repo; only the redirect URIs `https://play.opentes3.com/auth/{google,discord}/callback` are | the app's display name on the consent screen is set in each provider's console. Check it there; changing a display name does not change the client id, the secret or the redirect URI |
| Company identity: `security@virtastic.app`, Patreon, Ko-fi, YouTube, Reddit, LinkedIn handles | `README.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `.github/FUNDING.yml` | Virtastic is the company, not the old project name. Keep |
| Plane project | `OT3`, "OpenTES3" | already new |

### 3.12 Package names

`server/package.json` and `server/package-lock.json`: `"name": "openmw-mp"`. Private, never
published. The `name` field is phase 1; the lockfile's two `name` lines must be regenerated with
it (`npm install --package-lock-only`), not edited by hand. `.claude/launch.json` names its three
launch configurations `openmw-web`, `openmw-mp`, `openmw-fresh`.

### 3.13 GitHub repository, local directory, CI

- Remote: `origin https://github.com/Virtastic/openmw-web.git`. Default branch `main` (= v1).
- Local directory: `~/openmw-web`, with a symlink to it from a second path. 219 git worktrees and
  399 local branches hang off it.
- CI: `.github/workflows/ci.yml`, workflow name `ci`, triggers on `OpenTES3`. No old name.
  `ci/jenkins/*` is a retired recipe directory whose scripts are still the local commands; the
  directory name is not an old *project* name.

### 3.14 Licence headers

1,017 files carry `Copyright (C) 2025-2026 Virtastic - https://virtastic.app`: **unchanged**, the
copyright holder does not change with the project name. 1,016 carry
`SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web`: the SPDX identifier
`GPL-3.0-or-later` is unchanged; phase 1 changes the trailing `part of openmw-web` to
`part of opentes3`. "Modified by Virtastic … for the OpenMW-Web port" notices on changed upstream
files keep the holder and the year; phase 1 changes the project name in them.

## 4. Plan per group

"Release" below means one production deploy of both images.

### 4.1 Operator environment variables (optional; 12 names)

**Decision:** rename to `OPENTES3_<SAME_SUFFIX>` only if the maintainer wants the operator surface
consistent. Otherwise keep; nothing breaks by keeping. Groups (b) to (h) of 3.1 are kept either
way.

**Compatibility:**

1. One helper in `server/src/config.ts`, used at every read in 3.1(a):
   new name if non-blank, else old name. **Blank counts as unset for both**, because compose
   passes `OMW_ENGINE_PIN=${OMW_ENGINE_PIN:-}`, an empty string, when the host has no value.
2. When the old name supplied the value: one `config.env_deprecated` WARN line per name per boot,
   with the name only. Never log a value: two of these are OAuth secrets.
3. When both are set and differ: `checkConfig` reports a **FAIL** finding (`env.alias_conflict`).
   The deploy runs the config check before it stops anything, so a half-edited host is refused
   while the old containers still serve.
4. The entrypoint reads `${OPENTES3_DATA:-${OMW_DATA:-/data}}` and likewise for the other five.
5. **Do not bake a default under the new name while the old name is still read.**
   `server/Dockerfile.simpeer` sets `ENV OMW_HEAP_MB=512`. If that line became
   `ENV OPENTES3_HEAP_MB=512`, an operator's `OMW_HEAP_MB=2048` in compose would lose to the image
   default, silently. Move the default into the entrypoint
   (`${OPENTES3_HEAP_MB:-${OMW_HEAP_MB:-512}}`) and delete the `ENV` line. Same for `OMW_RUN_AS`.
6. `deploy/lib/smoke-candidate.sh:105` copies an allowlist of variables from the live container to
   the candidate. It must list both spellings, or the candidate is smoke-tested with a different
   heap, tables directory, profile or pin than the one that will run.

**Order:**

1. Release N: server and entrypoint read both; smoke allowlist has both; docs and example configs
   show the new names. The host is not edited. Nothing changes for the running site.
2. Any later deploy, with the maintainer's go-ahead for the host edit: change the peer compose line
   and the `.env` key to `OPENTES3_ENGINE_PIN`. Verify as the release doc does today:
   `docker compose -f docker-compose.prod.yml config | grep -o "ENGINE_PIN.\{0,20\}"`, then
   `config.profile_check` after the start shows `[engine] pin … pinned to <hash>`.
3. Removal, no earlier than two releases after step 2: first make `deploy/lib/preflight-host.sh`
   fail when the host's effective compose config still sets an old name, ship that, and only then
   delete the old reads. A date alone must not gate the removal: an unread `OMW_ENGINE_PIN` means
   "the first client defines the standard", with no error anywhere.

**Blast radius:** `OMW_ENGINE_PIN` unread = unpinned engine. `OMW_OIDC_*_SECRET` unread = no
sign-in. `OMW_PHASE_TABLES` unread in host mode = the server refuses to boot (fail-closed).
`OMW_DATA` unread = the server starts on an empty `/data` default; the compose mount is at `/data`
today, so the default is right.

**Tests:** `enginepin.test.ts` (new name, old name, both equal, both different, blank new with a
set old); `configcheck.test.ts` and `configcheck-production.test.ts` (the conflict finding; the
secrets under each name); `entrypoint.test.ts` (each of the six, both spellings, and an old-name
override beating the default); `deploy-smoke.test.ts` (the allowlist copies both); a pre-flight
case for step 3.

### 4.1a The default upstream in the engine image

**Decision: rename, and soon.** Change `{$MP_UPSTREAM:openmw-mp:8080}` in `deploy/Caddyfile:144`
to `{$MP_UPSTREAM:opentes3-mp:8080}`, the name `docker-compose.yml` and the live compose already
use for the gateway container.

**Compatibility:** none needed. The live engine compose sets `MP_UPSTREAM=opentes3-mp:8080`
explicitly (`docs/RELEASE-2026-11-17.md` 2.2), so the default is not in use and the change alters
nothing on the running site. It only changes what happens when the variable is missing: today the
engine would proxy sign-in, `/w/*` and `/mwdata` to whatever answers to `openmw-mp` on its docker
network; after the change it proxies to v2's own gateway.

**Order:** with the next engine image. `deploy/Caddyfile` is copied into the engine image's
runtime stage, so it needs an engine image build (the compile stage is cached) and no peer
rebuild. **Blast radius:** the engine container only.

**Tests:** `server/test/update-wiring.test.ts:35` already asserts the compose value; add an
assertion on the Caddyfile default next to it. `deploy-smoke.test.ts:411` and `sp-gate.test.ts:147`
pass their own value and are unaffected. Worth adding to `deploy/lib/preflight-host.sh`: refuse
when the engine compose's effective config has no `MP_UPSTREAM`.

### 4.2 Metrics

**Decision:** rename `omwmp_` → `opentes3_` and the job `omwmp` → `opentes3` **now, while nothing
scrapes production**, or put it on the never list the day monitoring goes live. Do not plan a
rename for later: later it costs dual emission.

Reasons to do it: metric names are the identifier an operator reads every day, in every dashboard
and every alert text; the Prometheus convention is the application name as prefix; and
`deploy/monitoring/` must be rewritten for v2 anyway (it still points at v1's container and host).

**Compatibility in the free window (recommended):**

1. One commit: every `omwmp_` literal under `server/src`, the rules and rule tests under
   `deploy/monitoring`, the 8 scenarios, the tests, the operator docs. Add a prefix constant in
   `metrics.ts` so the next reader finds one place.
2. **Readers of saved captures accept both prefixes:** `server/bots/soak-verdict.ts`,
   `measure.ts`, `soak.ts`, `server/tools/census-export.mjs`. Soak and capacity evidence from
   before the rename (`docs/CAPACITY-2026-11-16.md`, the OT3-306 and OT3-308 captures) must stay
   readable. Docs that quote old output keep the old names: they are historical records.
3. `server/src/net/admin/ops.ts:56` strips the prefix by position; switch it to the constant.

**If the window is missed** (a production Prometheus has retained history): keep `omwmp_` for
good. If a rename is still wanted then: emit the new names only, and add recording rules in
Prometheus that write each alerted series under its old name for one retention period, so the 25
alerted names and the dashboards keep working without the server paying for 160 doubled families.
Change alerts to the new names first, drop the recording rules after one retention period.

**Order:** before the first production scrape (the monitoring work, OT3-133). Server-only: no
engine rebake; a peer image rebuild.

**Blast radius:** an alert whose expression names a series that no longer exists does not fire,
and `absent()` alerts fire for ever. Silent in both directions, which is why the rules need a test
that `npm test` runs.

**Tests:** `metrics.test.ts`, `gatewaymetrics.test.ts`, `capacitymetrics.test.ts`,
`econstats.test.ts`; `soakverdict.test.ts` and `measure.test.ts` with one old-prefix capture and
one new; `promtool test rules alerts.test.yml tickets.test.yml` (command in
`deploy/monitoring/README.md`). **New test, needed either way:** every metric name used in
`deploy/monitoring/alerts.yml` and `tickets.yml` is one the server registers. It must `skip` when
`deploy/` is absent (the peer image build sees `server/` alone).

### 4.3 JS globals, bridge, DOM ids

**Decision: never.** `window.omw`, `__omw*`, `Omw*`, exported `omw_*`, `omw-*` ids.

- Nobody outside the project sees them. A player would have to open DevTools.
- The harness is the consumer: 2,281 lines in 247 scenario files, plus 313 uses of the DOM ids in
  84 files. A rename is a rewrite of the evidence base for every gate, for no behavioural change,
  and each scenario must then be re-proven on a bake.
- The bridge spans three artefacts of the engine image: `openmw.wasm` (C++ `EM_ASM` writes
  `w.omw.state[...]`), `openmw.data` (the Lua that calls `mp.set`) and `index.html`. A rename must
  land in all three in one bake, and only a full sweep proves it.
- `deploy/lib/verify-images.sh` proves a production engine has no test hooks by
  `grep -q omw_debug_`. Renaming the hooks without the check makes it pass on a TEST_HOOKS build.

If a public page API is ever wanted, add `window.opentes3` as a documented façade over the same
object and leave `window.omw` in place.

### 4.4 Browser storage and cookies

**Decision: never.** No player can see a storage key, and each one is a way to lose something.

If one key must ever be renamed, the only safe pattern is the one `play/spsaves.js` already uses
for the `/userdata` → `/omwsp/<source>` move (OT3-293), and it is expensive for IndexedDB:

1. On first load, copy old → new, then set a marker (`…migrated.v2`). Never delete the old copy in
   the same release.
2. Read new first, old second, for at least two releases. Write new only.
3. Take the same Web Lock under **both** the old and the new name while migrating, so a tab still
   running the previous build is seen.
4. For an IDBFS database the mount path is the database name and the prefix of every row key, and
   `openmw.cfg` (`user-data=`, `data-local=`, `config=`) names it. All three move together or a
   save is unreadable.
5. A page rolled back to the previous image (`:prev`) must still find its data. This is the reason
   for step 1's "never delete".

Cookies, if ever renamed: the server reads both names and sets only the new one, for one cookie
lifetime plus a release (`omwmp_oauth` 10 minutes, `omw_mw` 24 hours). Tests: `auth.test.ts`,
`locker-esm.test.ts`, `singleplayer.test.ts`.

Tests that pin today's keys: `spsaves.test.ts`, `spscrub.test.ts`, `spmods.test.ts`,
`play-front-door.test.ts`, `onlinecfg-pin.test.ts`.

### 4.5 Wire protocol

**Decision: never** for the subprotocol name and the internal headers.

- `omw-mp.2` is compiled into the browser engine and the native peer. The number is what changes
  when the protocol does; the word is inert. If it ever must change: the server accepts both for
  as long as any pinned engine sends the old one (`SUBPROTOCOL` becomes a set in
  `server/src/net/ws.ts`), the engine switches in a later release, and the bots
  (`server/bots/healthcheck.mjs`, `fanout-bench.ts`) follow the engine. Tests: `session.test.ts`,
  `passwordauth.test.ts`, `systemclaim.test.ts`, `wsproxy.test.ts`.
- `X-Omw-Client-IP` and `x-omw-admin-*` are a trust boundary. The world believes the header from
  loopback because three places strip a client's copy, by exact name or by the `x-omw-` prefix,
  and one of them is the Caddy in the *engine* image. A new name is honoured by the server before
  every stripper knows it unless the order is exactly: strip both names everywhere, ship, and
  only then honour the new one. No user or operator benefit pays for that risk.

### 4.6 Config keys and disk names

**Decision:** nothing to rename in config keys or the data directory.

- `openmw-web-backup-<date>.tar.gz` → `opentes3-backup-<date>.tar.gz`: rename (two string
  literals; an operator-visible download name; nothing parses it, and no test pins it today: add
  one assertion on `content-disposition`).
- TOTP issuer default → `OpenTES3`: rename (new enrolments only; existing ones keep working).
- Temp directory prefixes (`omw-mp-data-`, `omw-mpharness-`, …): keep. Nobody sees them, and
  `wasm-build/mp-harness.mjs:1507` reaps the harness's own Chromes by the `omw-mpharness-`
  profile prefix (`pkill -f`), so the name is load-bearing in two places of one file.
- Off-box backup remote: when the real one is created (G5), name it `opentes3-backups` and write
  that name in `docs/OPS-RECOVERY.md`. Free today, because no remote exists yet.
- Host directories `/opt/openmw-mp/gamedata` and `/opt/morrowind/data`: **v1's; do not move, rename
  or symlink over them.** When v1 is migrated, give v2 its own copies under `/opt/opentes3*` and
  change the two mounts in a normal deploy (the peer needs `Morrowind.esm` at start; the deploy
  gate `simpeer.ready_to_spawn` proves the new path).

### 4.7 Lua paths and `[mp]`

**Decision: never.** They do not carry the old name, 30 scenarios match on `[mp]`, and
`verify-images.sh` looks for `scripts.mp.buildflags` in the production data file.

### 4.8 Docker image names

**Decision:** rename the local tags; production tags are done.

| Old | New |
|---|---|
| `morrowind:test` | `opentes3:test` |
| `openmw-mp:tier2` | `opentes3-mp:test` |
| `openmw-simpeer:local` | `opentes3-simpeer:local` |
| `openmw-harness-peer:local` | `opentes3-harness-peer:local` |
| `openmw-builder64:1` | `opentes3-builder64:1` |

**Compatibility:** tags are free to duplicate. `docker tag openmw-builder64:1 opentes3-builder64:1`
(and the same for the two test images) makes both names point at the same image, so no rebuild and
no rebake is needed and a script on an older branch still finds its image. The defaults change in
one commit: `ci/jenkins/run-harness.sh:27-28,46,55`, `docker-compose.yml:38,54`,
`ci/jenkins/build-engine.sh`, `build-server.sh:13`, `Dockerfile:17`,
`wasm-build/Dockerfile.harness-peer:24`, `make-navmesh-template.sh:45`, `dev-local.sh`,
`server/bots/*.sh`, the log hint in `server/src/net/connection.ts:2158`, `CLAUDE.md`, `AGENTS.md`.

The Dockerfile target `tier2` can gain a second name without breaking the first: add
`FROM tier2 AS server` as the last stage of `server/Dockerfile.simpeer`; `--target tier2` keeps
working, and commands move to `--target server` over time.

**Order:** after the release, between sweeps. A sweep worktree is pinned to the commit its images
were baked from, and that commit's scripts use the old defaults; keep the old tags until no pinned
worktree needs them, then `docker rmi` the old *tags* (the image stays under the new tag).

**Blast radius:** local only. Nothing with these names reaches the VPS: `deploy-compose.sh` has no
default tag and refuses a tag no compose file on the host runs. **Never retag, remove or push
anything named `openmw-mp:*`, `openmw-web:*` or `morrowind:*` on the VPS; those are v1's.**

**Tests:** `deploy-smoke.test.ts` (already pins the production names); a one-scenario harness run
(`SCENARIOS="s98"`) with no `ENGINE_TAG` / `PEER_TAG` set proves the new defaults resolve;
`server/test/update-wiring.test.ts` reads `docker-compose.yml`.

### 4.9 Local slice and lock

**Decision: never.** `omw-tests.slice` and `/tmp/omw-build.lock` protect the machine: the slice is
the 16 GB cap shared by every test run, the lock is "one bake at a time". During any transition
two names are two budgets and two locks, which is the 2026-11-12 crash again. No one but the
maintainer's agents ever sees these names.

### 4.10 External resources

- **GitHub repository:** rename (section 6).
- **v1's update URL and asset name:** leave the code as it is until the maintainer decides whether
  the self-update code belongs in v2 at all (AGENTS.md says the installer and updater are gone).
  GitHub's redirect keeps `api.github.com/repos/Virtastic/openmw-web/...` answering for v1
  installs. **Never publish a v1 release whose zip is not named `openmw-web-<tag>.zip`.**
- **`ghcr.io/virtastic/openmw-web-server`:** leave. Do not delete or rename the package.
- **Asset pack `openmw-web-assets.bsa`:** keep until v1 is migrated; the file is shared with v1 on
  the host. To rename later: serve the same bytes under both names (a hard link next to the
  original), ship a page whose `ASSET_PACK_NAME` is the new name, and remove the old name one
  release after v1 stops using it. Returning players download it once more, because the name is
  in the chunk cache key. Tests: `spmods.test.ts`, `onlinecfg-pin.test.ts`,
  `wasm-build/streamfs-retry.test.mjs`, `streamfs-warmplan.test.mjs`.
- **`/.well-known/openmw-web-verify`:** v1 wizard only. Leave.
- **OAuth consent screen names:** check in the Google and Discord consoles; change the display
  name there if it still says the old name. No code or config change.

### 4.11 Package name, launch.json

`server/package.json` `name` → `opentes3-server` belongs to phase 1; regenerate the lockfile in the
same commit. `.claude/launch.json` configuration names → `opentes3`, `opentes3-mp`,
`opentes3-fresh`: nothing reads them but the launcher UI.

## 5. Minimal phase 2, and the never list

### Worth doing

| Step | What | Cost | Needs |
|---|---|---|---|
| A1 | GitHub repository rename, and the 22 URL lines | minutes | the maintainer; section 6 |
| A2 | Local directory rename | 15 minutes, idle machine | the maintainer; section 6 |
| A3 | Local image tags and their defaults (4.8) | one commit, no rebake | a quiet moment between sweeps |
| A4 | Metrics prefix and job name, with the new alert-names test (4.2) | one commit, server-only, a peer image rebuild | **before** the first production scrape, or not at all |
| A5 | Backup download name, TOTP issuer, `launch.json` names (4.6, 4.11) | a few lines | nothing |
| A5a | Caddyfile default upstream `openmw-mp:8080` → `opentes3-mp:8080` (4.1a) | one line and one assertion | rides the next engine bake |
| A6 | Name the off-box backup remote `opentes3-backups` when it is first created | none | G5 |

### Optional

| Step | What | Why optional |
|---|---|---|
| B1 | `OPENTES3_*` aliases for the 12 operator variables (4.1) | one operator, three releases to finish, and a way to unpin the engine if done carelessly |
| B2 | Dockerfile target alias `server` for `tier2` (4.8) | vocabulary only |

### Never

| Identifier | Why |
|---|---|
| `omw` as a short prefix, anywhere | also the engine's own abbreviation; cannot be removed from the tree |
| `window.omw`, `__omw*`, `Omw*`, `omw-*` DOM ids, exported `omw_*` | 247 scenario files depend on them; invisible to players; `omw_debug_` is what the release check greps for |
| IndexedDB paths `/omwsp/*`, `omw-launcher`; OPFS `omw-sp-mods`; every `omw.*`, `omwmp:*`, `omw-*` storage key | single-player saves, installed mods, sign-in state; a missed migration is unrecoverable on the player's machine |
| Cookies `omwmp_oauth`, `omw_mw` | invisible; a rename can only break a sign-in |
| Subprotocol `omw-mp.2` | compiled into both engines; the version number is the meaningful part |
| Headers `X-Omw-Client-IP`, `x-omw-admin-*` | a trust boundary stripped in three places across two images |
| `OPENMW_MP_*`, `OPENMW_HEADLESS` | engine contract, read by C++ `getenv`; both ends ship together; renaming means an engine rebake and a peer rebuild for nothing |
| Test-only switches (`OMW_ALLOW_*`, `OMW_NO_PROBATION`, `OMW_DEV_BOTS`, `OMW_TRIAGE_DIAG`, `OMWMP_NET_*`) | the deploy refuses them **by name**; one spelling keeps the guard whole |
| Build, harness and dev `OMW_*` (3.1 f, g), `OMW_WORLD_ID` | internal; 124 scenario files |
| Engine-side `OMW_*` (3.1 h), `scripts/mp`, `[mp]`, `MP_*` events, `mp.omwscripts` | upstream API or no old name at all |
| `omw-tests.slice`, `/tmp/omw-build.lock`, temp prefixes | they protect the machine; two names are two locks |
| Anything of v1's: images `openmw-web:*`, `openmw-mp:*`, `morrowind:*` on the VPS, `/opt/openmw-mp`, `/opt/morrowind`, `morrowind.virtastic.app`, the ghcr package, the release asset name, branches `main` / `dev` / `ovhcloud` | v1 is frozen and shares the box |
| Copyright holder, `virtastic` company handles, `security@virtastic.app` | the company did not change its name |

### Order

1. **Not before the 2026-11-17 release is live and stable.** Nothing here helps the release.
2. A5 and A5a (trivial strings, the Caddyfile default) with the phase 1 merge; A5a takes effect
   with the next engine image.
3. A1, then A2 (section 6), on a day with no sweep and no agents.
4. A3 between sweeps.
5. A4 together with the v2 monitoring work, before `[metrics]` is scraped in production.
6. B1 only on request: release N reads both; a later deploy edits the host; removal after the
   pre-flight check exists.

## 6. Checklist: GitHub repository and local directory

For the maintainer. Agents do not rename a repository, push, or move the checkout.

### 6.1 Before

- [ ] The release is deployed and no sweep, bake or agent is running: `docker ps`, `tmux ls`,
      `systemctl --user status omw-tests.slice`. Running containers bind-mount the checkout by its
      absolute path.
- [ ] `git status` clean on `OpenTES3`. Decide the names: repository `OpenTES3` (GitHub URLs are
      case-insensitive and keep the case you type), directory `opentes3`.
- [ ] Prune worktrees that are no longer needed: `git worktree list | wc -l` is 219 today.
      `git worktree remove <path>` for each finished one, then `git worktree prune`. Each
      remaining worktree holds two absolute paths that step 6.3 must repair.
- [ ] Note what must keep working for v1: the self-update URL, the ghcr package, the Jenkinsfile
      checkout URL.

### 6.2 GitHub repository

- [ ] Settings → General → Repository name. The organisation (`Virtastic`) does not change.
- [ ] What GitHub carries over by itself: issues, pull requests, stars, watchers, releases and
      their assets, Actions secrets and variables, branch protection, webhooks, deploy keys.
- [ ] What GitHub redirects: web URLs, `git` over HTTPS and SSH, and REST API calls to the old
      path (a 301; v1's updater follows it). **The redirect ends the day anyone creates a new
      repository called `Virtastic/openmw-web`. Never reuse the old name**, not for a mirror, not
      for an archive of v1.
- [ ] What does not move: the container package `ghcr.io/virtastic/openmw-web-server` keeps its
      name and stays linked. Leave it.
- [ ] Do **not** change the default branch as part of this. It is `main` (v1); making `OpenTES3`
      the default is a separate decision that changes what a fresh clone and
      `isolation: "worktree"` give you.
- [ ] Local: `git remote set-url origin https://github.com/Virtastic/<new>.git`, then
      `git fetch` and `git remote show origin`. Nothing is pushed by this.
- [ ] CI: `.github/workflows/ci.yml` needs no edit (it names a branch, not the repository). Open
      the Actions tab after the next maintainer-approved push and see one green run.
- [ ] In the tree (one commit on `OpenTES3`, `CL (OT3-675): …`): the 22 lines that link to the
      repository (3.11), including the "Source" link in `play/index.html` and the links in
      `server/web/`. Leave `server/src/net/admin/update-engine.ts` and `routes.ts:807` alone
      (v1's updater; 4.10) and leave `docs/archive/*`. The page link change reaches players with
      the next engine image; until then the old link redirects.
- [ ] Outside the tree: the repository link on opentes3.com if any, the YouTube and Reddit
      descriptions, the Patreon and Ko-fi pages, the Plane project's repository link, any badge
      that embeds the path. The redirect covers them meanwhile.

### 6.3 Local directory

- [ ] `mv ~/openmw-web ~/opentes3`.
- [ ] `cd ~/opentes3 && git worktree repair` (fixes the main checkout's record of each worktree),
      then `git worktree repair <path>…` for worktrees whose own `.git` file still points at the
      old path, and `git worktree list` to confirm none is marked `prunable`.
- [ ] The symlink that points at the old path (under `~/Documents/Github/…`): recreate it to the
      new path or delete it.
- [ ] Pinned sweep worktrees and test snapshots: a `server/node_modules` symlink made with
      `ln -s <repo>/server/node_modules …` (CLAUDE.md, "pinned snapshot") is absolute and now
      dangles. Delete those snapshots; make new ones when needed. Hard-linked `play/mwdata` copies
      are unaffected.
- [ ] Gitignored build inputs move with the directory: `deps/wasm64`, `fsroot/icudt68l.dat`,
      `fsroot/gamedata/`, `play/mwdata/`. `deps/wasm64` holds `/build` paths only, so the
      `openmw-builder64:1` image and the dependency stack need no rebuild. BuildKit cache mounts
      (ccache) are keyed by id, not by path.
- [ ] Claude Code keeps per-project state under a key made from the absolute path:
      `~/.claude/projects/-home-<user>-openmw-web/`. It holds the **project memory**
      (`memory/MEMORY.md` and the files it indexes) and every session transcript. With no
      session running: `mv` that folder to `~/.claude/projects/-home-<user>-opentes3`. Then start
      a session in the new directory and check that `/memory` lists the same entries. If the
      second path (the symlink) is still used, it has its own project folder and its own empty
      memory.
- [ ] `~/.claude.json` has a `projects` entry keyed by the old absolute path (trust accepted,
      allowed tools). A new path asks for trust once more; that is expected. The MCP servers
      (Plane and the others) are configured at user level and are unaffected.
- [ ] Edit the memory entries that name the old directory, and `CLAUDE.md` / `AGENTS.md` where
      they show `~/openmw-web` (the release doc has `git -C ~/openmw-web status`, `cd ~/openmw-web`).
- [ ] Any cron line on the laptop that runs a script by its path: the release doc's outside probe
      is `…/openmw-web/deploy/ops/uptime-probe.sh`. `crontab -l | grep openmw-web`, edit, and
      watch one probe line arrive in its log.
- [ ] Shell history, aliases, editor workspaces, `tmux` session start directories.
- [ ] **Unaffected:** the ssh alias `ovh-vps` (it lives in `~/.ssh/config`), everything on the
      VPS, `/tmp/omw-build.lock`, `omw-tests.slice`, Docker images and their tags, the Plane
      project.

### 6.4 After

- [ ] `git status`, `git log -1`, `git worktree list` from the new path.
- [ ] `ci/capped.sh 4 -- npx tsx --test test/update-wiring.test.ts` in `server/`.
- [ ] `LUA=/usr/bin/lua5.1 ci/capped.sh 3 -- bash wasm-build/lua-tests/run.sh`.
- [ ] One harness scenario on the existing images:
      `SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=… PEER_TAG=… SCENARIOS="s98" … ci/jenkins/run-harness.sh`.
      This is the step that proves the bind mounts resolve under the new path.
- [ ] `deploy/build-prod.sh --dry-run` prints paths under the new directory.

## 7. Findings made while counting

1. **The engine image's fallback gateway is v1's container name.** `deploy/Caddyfile:144`
   defaults `MP_UPSTREAM` to `openmw-mp:8080`. The host is shared with v1, and the v2 containers
   are on a docker network that the edge proxy also joins (AGENTS.md, "Production layout"). If
   the v2 engine compose ever lost its `MP_UPSTREAM` line, and v1's gateway is reachable under
   that name on the same network, play.opentes3.com would send its sign-in and gameplay traffic
   to v1's server instead of failing. Not checked on the host (this plan uses the repo's docs
   only). The deploy pre-flight does not require the variable. Fix in 4.1a.
2. **No test ties the alert rules to the server's metric names.** `deploy/monitoring/*.yml` is
   checked only by `promtool` run by hand in a container. A metric renamed or removed in
   `server/src` leaves an alert that can never fire, with a green `npm test`. Section 4.2 asks for
   the test regardless of the rename.
3. **`OMWMP_NET_DELAY_MS` and `OMWMP_NET_STALL` are honoured by the production server and are in
   neither `TEST_ONLY_ENV` list.** They delay or stall every frame on every connection
   (`server/src/net/netdelay.ts`). The lists are described as switches that "weaken production
   checks", which these do not, so this may be deliberate; but a deploy would not refuse a compose
   file that sets one.
4. **`deploy/lib/verify-images.sh` fails open on a hook rename.** It reports "ok" when
   `grep -q omw_debug_` finds nothing in `openmw.js`. The Lua half of the same check fails closed
   (it first requires `scripts.mp.buildflags` to be present). Pinning the C++ half the same way,
   by requiring a known non-test export to be present, would make the check robust to any future
   rename.
5. **`deploy/monitoring/` in the v2 branch still describes v1** (container `openmw-web`, probes of
   `morrowind.virtastic.app`). It is not a rename problem, but the rename of the metric prefix and
   the v2 rewrite of these files are the same piece of work.
6. **The project was renamed once before** (`772da512`, 2026-07-16, openmw-wasm → openmw-web) and
   left no `openmw-wasm` string behind. That rename had no live accounts and no second version on
   the same host.

## 8. Recounting

```sh
# totals
for p in 'openmw-web' 'OpenMW-Web' 'virtastic' 'openmw-mp' 'omwmp' 'OMW_' 'OPENMW_MP_' '\bomw\b' '__omw' 'morrowind:test'; do
  echo "$p: $(git grep -I -E -e "$p" | wc -l) lines / $(git grep -I -l -E -e "$p" | wc -l) files"; done

# distinct environment-style tokens, and where each lives
git grep -I -o -h -E '\bOMW_[A-Z0-9_]+' | sort | uniq -c | sort -rn
git grep -I -o -h -E '\bOPENMW_MP_[A-Z0-9_]+' | sort | uniq -c | sort -rn
git grep -I -n -E 'process\.env|\benv\.[A-Z]' -- server/src

# metrics: distinct names by consumer
for d in server/src deploy/monitoring server/bots server/test wasm-build/mp-scenarios; do
  echo "$d: $(git grep -I -o -h -E '\bomwmp_[a-z0-9_]+' -- $d | sort -u | wc -l)"; done

# the harness's dependence on the bridge
git grep -I -l -E 'window\.omw\b' -- 'wasm-build/mp-scenarios/s*.mjs' | wc -l
git grep -I -o -h -E 'window\.omw\.state\??\.[A-Za-z_]+' | sort -u | wc -l

# browser storage keys
git grep -I -o -h -E "['\"]/?omw[A-Za-z0-9_:./-]*['\"]" -- play server/web | sort | uniq -c | sort -rn

# image names
for p in 'morrowind:test' 'openmw-mp:tier2' 'openmw-simpeer' 'openmw-harness-peer' 'openmw-builder64:1'; do
  echo "$p: $(git grep -I -e "$p" | wc -l) / $(git grep -I -l -e "$p" | wc -l)"; done
```

## 9. What was aliased (OT3-713), and when each alias can go

Commits on `OpenTES3` (branch `ot3-fan15-rename`), all `CL (OT3-713)`: env (9.1), metrics (9.2),
storage and bridge (9.3, 9.4), Caddyfile default and backup name (9.5). Every alias has a test
that the OLD name still works. None of them needs a change on the VPS: the live compose files,
the live `OMW_ENGINE_PIN`, players' browsers and the harness keep working as they are.

### 9.1 Operator environment variables: `OMW_<NAME>` → `OPENTES3_<NAME>`

| What | How the old name keeps working |
|---|---|
| `ENGINE_PIN`, `CONFIG_PROFILE`, `PHASE_TABLES`, `OIDC_<P>_SECRET`, `SQLITE_CHECK`, `CLIENT` (server) | `server/src/envnames.ts` `envValue`: the new name when non-blank, else the old one; blank is unset for both (compose's `${X:-}`). Used by `config.ts`, `configcheck.ts`, `core/tables.ts`, `net/client-routes.ts`, `persist/sqlite.ts`, `tools/check-config.ts`, `migrate-quest-facts.ts`, `repair-fact-keys.ts` |
| `DATA`, `CLIENT`, `RUN_AS`, `HEAP_MB`, `PORT`, `BASE_PORT` (entrypoint) | `server/docker-entrypoint.sh`: `${OPENTES3_X:-${OMW_X:-default}}`. The images still bake their defaults under the old names (`ENV OMW_RUN_AS`, `ENV OMW_HEAP_MB`), so an operator's new name always beats a baked default |
| both set, different values | `checkConfig` finding `env.alias_conflict` (ERROR; the new value wins); an old name in use is `env.alias_old` (INFO). Names only, never values |
| the deploy smoke | `deploy/lib/smoke-candidate.sh` copies both spellings from the live container |

Tests: `envnames.test.ts`, `entrypoint.test.ts`, `deploy-smoke.test.ts`; and the ~20 server tests
that set `process.env.OMW_PHASE_TABLES` still pass, through the old name.

Not aliased (one name on purpose): the test-only switches (`OMW_ALLOW_*`, `OMW_NO_PROBATION`,
`OMW_DEV_BOTS`, `OMW_TRIAGE_DIAG`, `OMWMP_NET_*`; the deploy refuses them by name),
`OMW_WORLD_ID`, `OPENMW_MP_*`, `OPENMW_HEADLESS`, and the build, harness and dev `OMW_*` (3.1 c to h).

**Removal of the old names**, in this order, each step its own release:
1. With the maintainer's go-ahead for the host edit: the peer compose line and `.env` key become
   `OPENTES3_ENGINE_PIN` (the only old name on the live host, 3.1). Check the boot line: no
   `env.alias_old`, and `[engine] pin … pinned to <hash>`.
2. The repo's own setters move: `ci/jenkins/run-harness.sh`, `wasm-build/mp-harness.mjs`,
   `server/bots/*` (soak, `run-playtest-soak.sh`), the tests and the 18 scenarios that set
   `OMW_PHASE_TABLES`, `deploy/build-prod.sh` (host mode), the docs.
3. `deploy/lib/preflight-host.sh` fails when the host's effective compose config still sets an old
   name. Ship that.
4. No earlier than two releases after step 1: delete `LEGACY_ENV_PREFIX` reads and the inner
   `${OMW_X:-…}` fallbacks, move the Dockerfile `ENV` lines to the new names **in the same
   commit** (and `smoke-candidate.sh`'s `OMW_RUN_AS` chown line), drop the old names from the
   smoke allowlist. A date alone must not gate this (4.1: an unread pin unpins the engine
   silently).

### 9.2 Metrics: `omwmp_*` → `opentes3_*`

The registry (`server/src/metrics.ts`, 166 names) is `opentes3_*` (`METRIC_PREFIX`).
`renderMetrics()` appends every family again under `omwmp_` (`LEGACY_METRIC_PREFIX`), HELP, TYPE and
samples identical, as one block after the new names. So the alert and ticket rules in
`deploy/monitoring`, the soak/measure/isolation/census tools, the scenarios that read `/metrics`,
and saved captures keep working unchanged. The gateway's folded `/metrics` carries both. The admin
dashboard summary reads the new names only. The scrape job name `omwmp` is unchanged (nothing is
deployed). Tests: `metrics.test.ts` (every sample has its old twin), `gatewaymetrics`,
`capacitymetrics`, `econstats`.

**Removal of the old names** (stop the legacy block): after `deploy/monitoring/*.yml` and their
rule tests, `server/bots/*` (accepting both prefixes for old captures), `server/tools/census-export.mjs`,
the scenarios (s42, s93, s207, s212, s213, s216, s390, s431), the server tests and the operator
docs read `opentes3_*`. If a production Prometheus has started scraping by then, also wait one
retention period with the alerts on the new names. The cost of keeping it meanwhile is a /metrics
body twice the size.

### 9.3 Browser storage keys (localStorage, sessionStorage)

| Old | New |
|---|---|
| `omwmp:<x>` (resume, returning, bootfrag, switchAt, chatlog, stateRetry, prov, invite) | `opentes3:<x>` |
| `omwmp_<x>` (admin_token, wizard, setup_key, checklist_hidden, mods_seen) | `opentes3_<x>` |
| `omw.<x>` (`omw.sp.*`, renderer, touch, reviveMode, plates, chatHidden, hud*, chooser.*, gpuLost) | `opentes3.<x>` |
| `omw-<x>` (mp-session, mp-tour*, mp-intro*, mem-retries, net-retry, layer-redirects, sso-rescues, badcontent-reloaded) | `opentes3-<x>` |
| `omw_ss`, `omw_warm` | `opentes3_ss`, `opentes3_warm` |

The pages' code uses the new names. `play/storagealias.js` (and its identical copy
`server/web/storagealias.js`), the first script of every page that touches storage, wraps
`Storage.prototype` for a key in either spelling: **read** the new key, else the old one;
**write** the new key and mirror the old one; **delete** both. So a returning player keeps the
launcher sign-in, the single-player safe-mode record, save profiles and every preference; a tab of
the previous build, a rollback to `:prev`, the engine (`openmw.wasm` still reads and writes
`'omwmp:resume'`) and the scenarios that read `omw-mp-session`, `omwmp:bootfrag`, `omwmp:invite`
(s170, s176) or seed `omwmp_admin_token` (s93) all see the same values. Nothing is moved in bulk and
nothing old is deleted on load. Tests: `storagealias.test.ts`, `spscrub.test.ts` (old keys are
scrubbed too).

**Not renamed, and still never:** IndexedDB (`/omwsp/*` single-player saves, `omw-launcher`), OPFS
`omw-sp-mods`, Web Locks `omw-sp-running-*`, cookies `omwmp_oauth`, `omw_mw` (4.4: moving them
moves saves and mods; no alias makes that safe).

**Removal**, two separate steps:
1. Stop mirroring writes to the old keys (keep reading them, keep deleting both) once (a) the
   engine's `setResumeToken`/`getResumeToken` (`openmw/apps/openmw/mwmp/luabindings.cpp`) use
   `'opentes3:resume'` (an engine rebake), and (b) one release has shipped since the rename's
   release, so a rollback to `:prev` lands on a page that has the alias.
2. Stop reading the old keys: not recommended. It costs one extra `getItem` on a miss, and a player
   who comes back after months would otherwise lose their saved choices and their single-player
   safe-mode record. If it is ever done, wait at least six months after step 1.

### 9.4 The page bridge: `window.opentes3`

`window.opentes3` is an accessor onto `window.omw` (`play/index.html`, first script), so it is the
same object whatever `window.omw` is. `window.omw` is unchanged and stays: the engine's EM_ASM
writes `w.omw.state`, 2,281 scenario lines read it, and 4.3 still holds for `__omw*`, `Omw*`,
`omw_*` exports and `omw-*` DOM ids. New page code may use either name. Test:
`bridgealias.test.ts`. **Removal:** the alias costs nothing; `window.omw` is not planned to go.

### 9.5 Renamed with no alias needed

- `deploy/Caddyfile` fallback upstream `openmw-mp:8080` → `opentes3-mp:8080` (4.1a; the live
  compose and `docker-compose.yml` set `MP_UPSTREAM`). Test: `update-wiring.test.ts`.
- Backup download `openmw-web-backup-<date>.tar.gz` → `opentes3-backup-<date>.tar.gz`. Test:
  `backupname.test.ts`. (The TOTP issuer was already `OpenTES3`.)

### 9.6 Left open

- **GitHub repository** `Virtastic/openmw-web` → `Virtastic/OpenTES3`: the maintainer's call
  (section 6). GitHub redirects the old URL.
- **Local image tags** (4.8, `morrowind:test` → `opentes3:test`, …): needs `docker tag` on the
  laptop between sweeps and the defaults in `ci/jenkins/run-harness.sh` and `CLAUDE.md` changed in
  the same step. Production tags are already `opentes3:prod` / `opentes3-mp:prod`; nothing on the
  VPS is renamed.
- Proof on a bake: an engine image rebuild (the runtime stage: `index.html`, `launcher.html`,
  `mods.html`, `storagealias.js`, the Caddyfile; no C++ or Lua change) and a peer rebuild (server,
  dashboard pages), then a sweep in which s170, s176, s93, s80 and the `/metrics` scenarios pass
  unchanged.
