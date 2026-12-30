# AGENTS.md — OpenTES3 (v2)

Working notes for AI agents and humans on this repo. Read the whole file before starting work.
Claude Code also loads `CLAUDE.md`, which imports this file and adds the build and machine rules.

**This repo is public.** Never put addresses, keys, tokens, OAuth secrets or `config.toml` contents
in a tracked file. Hosts are named by ssh alias only.

---

## v1 and v2

| | **v1** | **v2: OpenTES3** |
|---|---|---|
| Branches | `main`, `dev` (integration), `ovhcloud` (prod), `release/*` | **`OpenTES3`** (+ short-lived `ot3-*` topic branches) |
| What it is | OpenMW in the browser, plus Solo/Party multiplayer worlds | **One shared Morrowind world in the browser** (an MMO), plus a browser-only single-player game |
| Hosted at | morrowind.virtastic.app | **play.opentes3.com** (the game); **opentes3.com** and www: the landing page (Cloudflare Pages project `opentes3`, repo `Virtastic/opentes3-site`) |
| Tickets | (none) | Plane project **OpenTES3**, identifier `OT3` |
| Status | maintenance only, frozen for agents | **all current work** |

- **Work on v2 only.** v1 will be migrated onto v2 at some point; until then nobody touches it.
- **Commit only to `OpenTES3`**, or to an `ot3-*` topic branch that merges into it. Never commit,
  merge or push to `main`, `dev`, `ovhcloud` or `release/*`.
- **Push `OpenTES3` only when the maintainer asks.** The local branch is far ahead of
  `origin/OpenTES3`, and that is intentional.
- The v1 runbook (Jenkins, proxmox, test-vm, `deploy-test.sh`) is archived at
  `docs/archive/AGENTS-v1.md`. Do not follow it for v2.

v2 forked from v1 at `c532b0e3` (2026-10-27). Since then it has 845+ commits, covering
OT3-3 to OT3-505, and roughly +118k/−46k lines. Most of the changes are in `server/` (tests and
`src/core`, `src/phase`), `wasm-build/mp-scenarios/`, the engine C++ (`openmw/apps/openmw`), and
the client Lua (`openmw/files/data/scripts/mp`).

---

## What v2 is (the decisions that matter)

The source docs are `docs/DECISIONS-V2.md` (why), `docs/KNOWN-LIMITS-V2.md` (accepted limits),
`docs/GATE-EVIDENCE-V2.md` (module gates) and `server/README.md`.

- **One world.** The gateway (`server/src/gateway/*`, `dist/gateway.mjs`) starts one public world,
  `vvardenfell`, at boot and restarts it if it crashes. v1 had private, party and solo worlds, world
  modes, world switching and a world browser; all of these are **removed**.
  - On a healthy v2 stack, `/worlds` lists `vvardenfell`. (In v1 an empty list was healthy.)
- **The sim peer is the authority.** The sim peer is a headless native OpenMW and is mandatory: the
  server refuses to boot without it.
  - It owns NPCs, AI, combat against NPCs, loot, containers, locks and world scripts. There is one
    peer for the whole world; it is given anchors (exterior positions plus interior cell names).
  - A cell simulated by a client is a bug, never a fallback.
  - The client still declares its own position (checked against a speed envelope) and its sheet
    and inventory (bounded checks).
- **A per-character world ("phases", module 18, the core of 2.0).** Each quest effect becomes a
  fact owned by the character who caused it.
  - Journal, globals, topics, factions, disposition, bounty, loot and the rest clock are all per
    character.
  - Characters with the same facts share a phase. The peer runs every active phase side by side.
  - The phase tables are generated from the retail ESMs at image build (`server/tools/scan-quests.mjs`).
- **Accounts.** Google or Discord sign-in only.
  - A player proves ownership by uploading the retail Morrowind, Tribunal and Bloodmoon `.esm`
    files; after that the server streams the game data from `/mwdata`.
  - The minimum age is 13.
- **Persistence.** SQLite under `server/src/persist/*`, with batched write-behind. Backups ship off
  box every hour and have a restore drill (`docs/OPS-RECOVERY.md`).
- **Trust.** Most outcome checks run in **observe** mode for the first playtest. A few stay
  **enforce** (merchantGold, refuseUnownedPuts, containTrade).
  - A check moves to enforce only after a playtest shows zero false refusals (DECISIONS OT3-421;
    the table is in `docs/PLAYTEST-OPS.md`).
- **Single player still ships.** `/` is a chooser: Morrowind single player (the `?nomw` demo,
  local Data Files, or the hosted copy) or Morrowind Online at `/play`.
- **Hosted only.** v1's self-host installer and updater, setup wizard, serve/verify delivery
  models, Solo/Party worlds, Jenkins and "tiers" are all gone.
  - The Dockerfile target is still named `tier2`, but it just builds the server. Do not use tier
    vocabulary.

### Architecture that is still true from v1 (do not break)

- **One origin.** The page and the gateway share one origin. The engine container's Caddy
  (`deploy/Caddyfile`) proxies exactly `/w/*` (the gameplay WebSocket), `/auth/*`, `/locker/*`,
  `/worlds` and `/worlds/*`, and `/ws` (502 by design) to `MP_UPSTREAM`.
  - `/admin` **is** proxied, on purpose: the operator runs the box remotely, and the dashboard
    enforces its own owner sign-in and rate limits (DECISIONS-V2, OT3-535 decision 1; a TOTP
    second factor is a follow-up ticket). `/metrics`, `/healthz` and `/status` are **never**
    proxied publicly.
  - `index.html` refuses to hand its ticket to a gateway on another hostname, so there is no
    `mp.` subdomain. The launcher derives everything from `location`, so never bake a hostname in.
- **Serving contract.** HTTPS, `COOP: same-origin`, `COEP: require-corp`, `CORP: cross-origin`,
  `application/wasm`, precompressed `.br` siblings, and Range on `openmw.data` and the asset pack
  (206). The engine image's Caddy sets all of these.
- **wasm64 (MEMORY64) is the only target.** It uses `deps/wasm64`, `build-wasm64/`,
  `openmw-builder64:1` and emscripten 6.0.1, and needs Chrome/Edge 133+ or Firefox 134+.
- **Client Lua is baked into `openmw.data`.** That covers `openmw/files/data/scripts/mp/*.lua`. A
  client-Lua or C++ edit needs an engine rebake before any harness verdict means anything.
  - Peer C++ edits need a peer (tier2) rebuild.
  - Cheap check: `grep -c <new-symbol> play/openmw.data` (0 means the harness cannot see your change).
- **Game data: two consumers, never mix them.** The browser gets `/mwdata` (ESM/BSA plus the `.br`
  siblings). The peer gets `/data/gamedata`, a full Data Files tree.
  - Never put retail files in `fsroot/gamedata/` (that is the free `?nomw` demo).
- **Curl traps.** HTTP/2 cannot carry a WebSocket upgrade, so use `--http1.1`. Under
  `pipefail`, `curl | grep -q` fails on a match, so capture the output to a variable first.

---

## Plane: the source of truth for tasks

Plane workspace project **OpenTES3** (`OT3`, project id `6444049f-9a0f-49f4-abdb-80329fdd190f`).
Agents use the `mcp__plane__*` tools. Plane holds task status; git holds code; docs hold durable
decisions. Do not keep a parallel TODO list anywhere else.

**States**, in order:

| State | Meaning |
|---|---|
| Backlog | Not scoped yet. |
| Ready | Scoped with acceptance criteria; can be picked up. |
| In Progress | An agent or human holds it. Say who in a comment. |
| In Review | Committed; awaiting review. |
| Awaiting Bake/Sweep | The code is done and committed on `OpenTES3`, waiting for the next engine bake + peer build + harness sweep. **Not done:** it is unproven until a sweep passes. |
| Merged | Proven on `OpenTES3` (by its scenario or a sweep), not yet live. |
| Shipped | Live on play.opentes3.com. |
| Cancelled | Dropped or a duplicate; say why in a comment. |

**Modules** are the roadmap. `00`–`25` are the numbered feature modules; each description carries
a status and a **Gate**, which is the evidence that closes it. Two more modules hold the current
plan:
- **"Playtest 2026-11-16 readiness"** holds the ordered path to the first human playtest.
- **"Full-game audit 2026-11-12: Morrowind as an MMO"** holds the root causes and the Phase 0–4
  roadmap, from the playtest to the MMO features.

**Rules:**
- **One commit per ticket.** The subject is `CL (OT3-nnn): <what changed and why>`. A commit that
  covers several tickets lists them all: `CL (OT3-a, OT3-b): …`.
- **When you start a ticket,** move it to In Progress. **When you commit,** add a comment with the
  commit hash and move the ticket to Awaiting Bake/Sweep. The ticket can only reach Merged with
  evidence: a passing scenario or a sweep log line.
- **When you find a new problem,** create a ticket for it rather than burying it in a commit
  message. Put it in the right module and give it a priority.
- **When a sweep verdict lands,** update every ticket it proves or disproves, and update the status
  paragraph and gate evidence of each module it touches (`docs/GATE-EVIDENCE-V2.md` too).
- **Decisions** that are the maintainer's go in DECISIONS-V2 or the ticket. Do not make them
  silently. The open decisions are tracked in OT3-313 and OT3-405 to OT3-409.

---

## Where things run

| What | Where |
|---|---|
| All builds and test runs | The developer laptop, in Docker. See `CLAUDE.md` for the memory and lock rules. |
| Production | `ssh ovh-vps` (alias in your `~/.ssh/config`). This is a **shared** OVH VPS, also hosting v1 and unrelated services. |
| CI | `.github/workflows/ci.yml` runs `npm ci && npm test` (server) on OpenTES3 pushes and PRs. Nothing deploys from CI. |

Jenkins, proxmox, `test-vm` and `jenkins-vm` are **retired**. `ci/jenkins/*.sh` is kept only because
the local commands (`run-harness.sh`, `host-gate.sh`, `sp-gate.sh`) live there.

### Production layout on the VPS (play.opentes3.com)

```
CDN (proxied DNS) → edge Caddy (/opt/edge, vhost sites/opentes3.caddy, CDN origin cert, :443)
   → container opentes3     (engine + statics, Caddy :8080)   compose: /opt/opentes3/
   → container opentes3-mp  (gateway + world + sim peer)       compose: /opt/opentes3-mp/
                             data: /opt/opentes3-mp/data   (players.db, config.toml, … PRIVATE)
                             gamedata: retail Data Files, mounted read-only
```

- Both containers are on the shared docker network named in the compose files. Neither publishes
  a host port.
- The deploy keeps `:prod` and `:prev` image tags.
- Find out what is live by its engine hash:
  `curl -s https://play.opentes3.com/index.html | grep -oE '__ENGINE_VER = "\w+"'`.
- **The box is shared.** Never stop, prune or restart anything that is not `opentes3*`. Never run
  `docker system prune` or `docker image prune -a`. Mind the disk and RAM.
- **Never build on the VPS.** Images are built on the laptop and shipped.

### Deploying v2: only with the maintainer's explicit go-ahead

A deploy changes a live site with real accounts on it. Get a "yes, deploy" from the maintainer
for **each** deploy.

1. **Build:** `MWDATA_DIR=<Data Files> deploy/build-prod.sh` (`--dry-run` first).
   - It builds the engine with `TEST_HOOKS=0` and the peer with phase tables, as
     `opentes3:prod` / `opentes3-mp:prod` (the names the VPS compose files run).
   - The engine carries WebGPU (every browser's default) without asking since OT3-2124: the script
     bakes the shaders first, and the image check refuses an engine without them. The build
     worktree needs `wasm-build/webgpu/.tools` or network access for `fetch-shader-tools.sh`.
   - `deploy/lib/verify-images.sh` must pass: no `omw_debug_*`, no test hooks, and non-empty phase
     tables plus `tables-stamp.json`.
2. **Ship:**
   ```
   deploy/deploy-compose.sh --host ovh-vps --engine-dir /opt/opentes3 --peer-dir /opt/opentes3-mp \
     --engine-tag opentes3:prod --peer-tag opentes3-mp:prod \
     --public-host play.opentes3.com \
     --config-path /opt/opentes3-mp/data/config.toml --config-profile playtest|production --set-pin
   ```
   - **`--engine-tag` and `--peer-tag` are required** (OT3-544; there are no defaults). The
     pre-flight refuses a tag that no compose file in `--engine-dir`/`--peer-dir` runs, and the
     rollback tag is the same repository's `:prev`. The old defaults (`openmw-web`/`openmw-mp`)
     would have overwritten **v1's `openmw-mp:prev`** on the shared box. `--engine-image`/
     `--peer-image` ship a local image built under another name.
   - Every compose call (and the pre-flight's tag check) uses each project's
     `docker-compose.prod.yml` when present (the VPS layout), or `--compose-file NAME` (OT3-302).
   - **The ssh user (`ubuntu`) needs passwordless `sudo -n`** (OT3-544). The config and the
     secrets in the data dir are owner-only (uid 1001), so the config check, the smoke's config
     copy, the backup dir creation (`install -d -m 700`, owned by the data owner) and the backup
     run through `sudo -n`. Never loosen the file modes instead.
   - Always run it with `--dry-run` first and read the output. The dry run also runs the
     read-only host pre-flight over ssh (sudo, compose images, config readable, disk free, which
     `:prev` tags get overwritten) and stops on any mismatch.
   - **Engine pin (OT3-942):** every bake has a new engine hash. The config check judges
     `[engine] pin` (or the compose env's `OPENTES3_ENGINE_PIN`/`OMW_ENGINE_PIN`, which wins)
     against the engine image being shipped: a mismatch is an ERROR that refuses the deploy under
     `enforce = "refuse"` (every player would get BAD_ENGINE), a WARN under `"warn"`. **Add
     `--set-pin` (OT3-2126) and leave the file alone:** the script writes the pin itself while the
     server is stopped, keeps `config.toml.pre-<stamp>`, and puts the old file back on a rollback.
     A pin edited by hand before the deploy leaves nobody able to join after a rollback, or after a
     crash restart in between. It also warns when the config's own `[sharing] peerClientScripts`
     drops `dagothdoordetector`, `endgame` or `ashvampire` (OT3-900/901 moved them into the default).
   - The script tags `:prev`, ships with `docker save | ssh docker load`, **smoke-tests the new
     images beside the live site** (OT3-117, `deploy/lib/smoke-candidate.sh`: internal network,
     scratch copy of the config, live mounts read-only, memory-capped; a failure aborts with the
     live containers untouched; `--skip-smoke` only when the box is too tight on memory), stops the
     containers, **backs up the data dir**, starts the new containers, then runs the gates
     (`ci/jenkins/host-gate.sh`, `deploy/mp-health.py --probe`). It rolls back the images on
     failure.
   - **CDN purge (OT3-694), step 7b:** once the new containers are healthy it purges the
     stable-named page URLs at the CDN, with a Cloudflare token (Zone > Cache Purge) from
     `CLOUDFLARE_API_TOKEN` / `CF_API_TOKEN` or `~/.config/opentes3/cf-purge-token` (mode 600,
     never the repo; zone id from `CLOUDFLARE_ZONE_ID`, else looked up by name, which needs
     Zone > Read). No token: it prints the URLs to purge by hand and goes on. A failed purge is a
     WARN, never a rollback. The dry run prints the exact API request, token hidden.
   - **Displaced NPCs (OT3-876), step 5b, off by default:** the NPCs OT3-874 pushed through
     floors before 757a1bc9 stay where the saved cell snapshot put them. With the maintainer's
     go-ahead for that deploy, add `--displaced-npcs report` (a dry run on a copy of the world
     databases from the step-5 tarball; summary in the log, JSON kept in the backup dir; nothing
     changes). Once the maintainer has approved what it lists, a later deploy adds
     `--displaced-npcs apply --displaced-refs <refKeys>|all`. There is no default list, a failure
     is a WARN and never stops the deploy (`docs/OPS-RECOVERY.md` section 6).
   - **Rollback is images only.** Restoring data is manual (`docs/OPS-RECOVERY.md`).
3. **Confirm by what changed, not by exit codes:** the engine hash must differ and the container
   ages must reset. Run it so it outlives your shell (foreground it); a killed ssh can leave the
   site half deployed.
4. Update Plane: tickets go to Shipped, and the deploy hash goes in the launch module.

The edge setup (origin cert, `trusted_proxies`, `CF-Connecting-IP`, `[limits] trustedProxies`,
OAuth redirect URIs `https://play.opentes3.com/auth/{google,discord}/callback`) is described in
`deploy/edge/README.md`. The config template is `deploy/config.playtest.example.toml`.

Stale docs that still describe other layouts are listed under "Doc debt" below. If they
contradict this section, this section wins.

---

## Testing

| Check | Command | Cost |
|---|---|---|
| Lua unit runner (client mp Lua, engine stubbed) | `bash wasm-build/lua-tests/run.sh` | seconds |
| Server suite (tsc + node:test, ~355 files) | `cd server && npm test`, or a single file with `npx tsx --test test/<f>.test.ts` | minutes; parallel runs are fine (memory guard in CLAUDE.md) |
| One or a few harness scenarios on already-built images | `SCENARIOS="s98 s99" … ci/jenkins/run-harness.sh` (full command in CLAUDE.md) | minutes |
| Full sweep (~209 scenarios in `wasm-build/mp-scenarios/s*.mjs`) | `SCENARIOS=` (empty) | `HARNESS_LANES=2` at most for triage; the gate run uses 1 lane on an idle machine. Clients render on the laptop's Arc GPU by default (`HARNESS_GPU=auto`/`intel`, OT3-639; `0` = SwiftShader) |
| First-run scenarios | `ci/jenkins/run-fresh-install.sh` (s170, `FRESH_SCENARIO=s241`) | minutes |

- Each scenario is one file, and its id is the filename up to the first dash. Duplicate ids are
  fatal.
- `JOURNEY.md`, `QUESTBOT.md` and `RETIRED.md` in `wasm-build/mp-scenarios/` document the
  scenarios.
- The harness retries a failure once; a pass on the retry is reported as **FLAKY**, and a FLAKY
  pass is not evidence for a gate.
- After every FAIL the harness prints the tail of the server log. Read it before asking for
  another run.

**The playtest gate** (OT3-407, it blocks the go/no-go in OT3-159):
- The listed journey scenarios on one RC head must pass **twice in a row**, with
  `HARNESS_RETRY=0 HARNESS_LANES=1`, plus s170 and s241.
- Phase tables are **on** in triage sweeps and in the gate (DECISIONS-V2 OT3-535 decision 12):
  `run-harness.sh` defaults `HARNESS_PHASE_TABLES=auto` when `play/mwdata/Morrowind.esm` exists,
  so each lane builds the scanner's tables from it and hands them to every scenario that boots
  retail (the `?nomw` demo scenarios run without: they are tables for another game). A scenario's own `OMW_PHASE_TABLES` still wins;
  `HARNESS_PHASE_TABLES=off` runs without them (not valid gate evidence).
- Also required: a restore drill with a migration rehearsal on a copy of real data (OT3-305), a
  capacity soak (OT3-308), an isolation soak (OT3-306), and a manual two-account day-one dry run.
- These do **not** count: unit suites, FLAKY passes, runs on a loaded machine, and stale bakes.

---

## Standing goal: the single-player game, with friends (OT3-1063, always staffed)

The maintainer's standing order (2026-12-01): people must be able to play Morrowind **end to end as
the single-player game**, and do it **with friends**, without any problem caused by multiplayer or
by the browser. Morrowind was made for one player on a desktop, not for multiplayer and not for a
browser, so every place the original game assumes "one player" is a place to check.

- **Plane OT3-1063** is the living defect log for this: every issue found (performance, gameplay,
  mechanics, quests, per-character against shared world state, persistence, UI, graphics, browser
  adaptations, anti-cheat checks that misfire on honest players) is logged there or as a child
  ticket, with where, what, how to reproduce, severity, the fix commit and the proof. Findings live
  in `docs/sp-with-friends/`: one file per finding (`<nnn>-<slug>.md`: where, what, how to reproduce,
  who is affected, severity, root cause, the fix and its proof), indexed by `docs/sp-with-friends/INDEX.md`
  (one line per finding with its status).
- **OT3-1063 always has an agent on it.** At every loop iteration or check-in the coordinator
  checks; if no agent is working it, the coordinator starts one, in its own worktree from
  `OpenTES3`, with the standing brief: hunt, log on OT3-1063, fix at the root with tests, update
  the doc, then report. When one finishes, merge its commits and start the next at once. Feed it
  every new sweep, quest-matrix, draw-up (s1280) and playtest result.
- **The bar is perfect gameplay** for a player playing the single-player game with friends. Keep
  the HUD vanilla: do not add on-screen hints, meters or chat notices (the maintainer removed them).

---

## Standing research: the graphics overhaul (OT3-1065, notes only, always staffed)

The maintainer's standing order (2026-12-01): an agent always researches how to overhaul the
graphics and writes down what it finds. It is **notes only**: no code changes come from this
ticket. Implementing a note is a separate decision for the maintainer.

- **Scope:** everything. That means lighting (light limits and pops, sun, interiors, HDR and tone
  mapping, fog), shadows, textures (resolution, web compression such as KTX2/Basis, mipmaps,
  normal and specular maps, replacer packs and their licences), meshes (vanilla fixes, LOD,
  distant land and objects, groundcover), water, sky, weather, particles, post-processing, both
  renderers (WebGL2 and WebGPU), performance (draw calls, batching, culling, streaming, memory,
  GPU time per tier) and loading. It also covers what OpenMW upstream and the Morrowind modding
  community already do.
- **Every note** gives: what we have now (code paths, settings, evidence), the improvement and how
  to do it, its cost (effort, frame time, memory, download size), the risk for the browser and for
  multiplayer, whether it needs a rebake or new assets, any licensing concern, and a priority.
- **Notes live in `docs/graphics-overhaul/`:** one file per topic or finding (`<area>-<slug>.md`,
  for example `lighting-light-limits.md`), indexed by `docs/graphics-overhaul/INDEX.md` with the ranked
  top 10 and one line per note. Concrete candidates may be filed
  as Backlog tickets that link back to OT3-1065. The look stays Morrowind, with no added HUD.
- **OT3-1065 always has an agent on it.** Like OT3-1063, the coordinator checks at every iteration
  or check-in, starts one if none is working, and starts the next when one finishes. Feed it every
  new draw-up (s1280), WebGPU measurement and screenshot set.

---

## The work loop (for autonomous / `/loop` sessions): parallel by default

The machine is 32 cores and 60 GB. A loop iteration is a **coordinator plus a fan-out of
agents**, never one ticket at a time.

1. **Sync.** Run `git status` and `git log -5` on `OpenTES3`. Check `docker ps` and `free -g`. Read
   the Plane state of the current plan: the readiness module first, then the audit module's
   current phase.
2. **Fan out.** Group the open tickets on the current path into independent clusters, split by
   subsystem or by files touched. Spawn **one agent per cluster**, each in its own worktree
   created from `OpenTES3` with `git worktree add -b ot3-fan-<name> .claude/worktrees/<name> OpenTES3`.
   Do not use `isolation: "worktree"`: it branches from v1 `main`. About 6 to 10 at once is
   normal, and every test goes through `ci/capped.sh`.
   - **Each agent:** moves its tickets to In Progress, fixes the root cause, adds a test, runs the
     single test files it touched and the Lua runner, and commits one ticket per commit
     (`CL (OT3-nnn): …`) on its worktree branch. It reports back the commit hashes.
   - **Agents never** bake, sweep, push, deploy, or touch v1.
3. **Coordinate meanwhile.** While the agents work, the coordinator keeps the expensive pipeline
   busy: bake the current head (engine and peer in parallel), then run triage sweeps with
   `HARNESS_LANES=2` (lanes are CPU-bound).
   - Every FAIL becomes a ticket, or a comment on its ticket, and goes to the next fan-out.
4. **Integrate.** Cherry-pick the agents' commits onto `OpenTES3`. Run the full `npm test` and the
   Lua runner once on the merged head. Move the tickets to Awaiting Bake/Sweep with the hashes.
5. **Rebake and resweep the merged head.** Repeat until the gate's scenarios pass, then run the
   formal OT3-407 gate: twice, 1 lane, no retry, on an idle machine.
6. **Stop and ask the maintainer** about any of the following. Never do them unasked:
   - deploying or restarting anything on the VPS;
   - pushing;
   - a product decision (OT3-313, OT3-405 to OT3-409);
   - a destructive data operation;
   - anything that touches v1.

"Fix everything first, then test ONCE" (CLAUDE.md) still applies to the **formal gate**. Triage
sweeps are cheap enough to run as often as the pipeline allows.

The standing goal for these loops is in `docs/GOAL-V2.md`.

---

## Doc debt (known stale, fix when touched)

- `docs/GATE-EVIDENCE-V2.md` is current as of 2026-11-30 21:50 UTC (branch head `80ec59a4`; newest proven head RC
  `88b3e8a1`, gate passed twice): per-module evidence, chain16's runs on `88b3e8a1` (gate pair, s994, s243, s995/s996,
  s493, the early WebGPU runs, the sweep in progress and OT3-1022), the full sweep of `0ed264dd`, the earlier gate
  pairs, the WebGPU acceptance table, the open-beta settings, the chain17 release plan and what is still open (OT3-998). No module gate is signed off. Refresh its table and the Plane module
  status paragraphs after each full sweep or gate run.

## Gotchas

- `build-*` directories are build output. The scripts are in `wasm-build/` (`link-openmw.sh`,
  `make_br.sh`, `version-engine.sh`).
  - `link-openmw.sh` must rebuild `openmw-lib`, or new bindings silently go missing.
- The server uses Node 22 and npm (`npm ci`).
- `[server].password` must be set; if it is empty the gateway refuses to start. The
  `openmw-mp:tier2` / prod peer image runs as uid **1001**, so mounted secrets must be readable by
  that uid.
- The peer needs real retail data at `/data/gamedata`. Without `Morrowind.esm` it does not
  start; the deploy gates check for `"event":"simpeer.ready"` (`simpeer.ready_to_spawn` is written before the start and proves nothing).
- A test that reads files outside `server/` must `skip` when they are absent, or the peer image
  build fails.
- Engine C++: before committing, run `~/opentes3-work/bin/syn-hooks.sh <tree> <changed .cpp/.hpp>`. It
  syntax-checks each file with and without `-DOMW_TEST_HOOKS`; every line must say `ok`. Test-hook
  bodies go in the `.cpp`, never inline in a header (48cfd86a1 broke every test bake that way).
  - Run it as `SYN_CLANG=1 SYN_EXTRA_MODES="-D__EMSCRIPTEN__" ~/opentes3-work/bin/syn-hooks.sh …`. Host g++
    accepts some code that clang (the emscripten engine bake) rejects; on 2026-12-10 an explicit template
    instantiation outside its anonymous namespace (fast_uniforms.cpp, fixed cfa497a37) passed g++ and broke
    the hotfix 15 engine bake. The clang mode uses host clang 21 from `~/opentes3-work/clang-host`, so it
    catches language-rule errors, not libc++ or wasm64 gaps (docs/graphics-overhaul/syntax-gate-clang.md).
