# OpenTES3 — working notes for Claude

**We work on v2 only.** v2 is **OpenTES3**: branch `OpenTES3`, Plane project `OT3`, hosted at
play.opentes3.com. v1 is `main`/`dev`/`ovhcloud` (virtastic.app); it is frozen and will be
migrated onto v2 later. Commit only to `OpenTES3`, never to a v1 branch. Plane is the task source
of truth, and the loop goal is `docs/GOAL-V2.md`. The shared agent notes below (v1 vs v2, the v2
architecture, Plane workflow, the production VPS, deploy, testing, the loop) are imported from
AGENTS.md:

@AGENTS.md

## Where builds run

**Everything builds locally on the laptop, in Docker.** Jenkins is retired and nothing is built
remotely. The laptop has **32 cores and 60 GB of RAM. Use them: go as fast as the memory allows.**

**This branch is OpenTES3 (v2).** Production is play.opentes3.com, on the shared VPS `ssh ovh-vps`
(layout and procedure: AGENTS.md "Where things run"). Deploy, restart or change anything there
only with the maintainer's explicit go-ahead for that deploy; the default work loop builds and
tests locally and never deploys. `ci/jenkins/*` is kept only as the recipe the local commands
below come from.

### Throughput rules (32 cores / 60 GB)

Builds are memory-bound, not core-bound. Budget by RAM, and keep about 8 GB of headroom.

**Memory guard.** Check `free -g` (the "available" column) before starting anything heavy.

**Every local test run goes through `ci/capped.sh`.** That covers `npm test`, single test files,
tools, and the Lua runner: `ci/capped.sh 4 -- npx tsx --test test/x.test.ts`, or
`ci/capped.sh 8 -- npm test`.
- It puts the command in a systemd scope with a hard cap. All test runs share one 16 GB budget
  (`omw-tests.slice`), so a runaway is killed alone.
- **Never run a bare `npm test` or `node --test`.** On 2026-11-15 one failing test built a 60 GB
  assertion diff. The kernel OOM killed it, and systemd tore down the whole tmux scope, which
  took the Claude session and all ten of its agents with it.
- **The coordinator runs the full suite on a pinned snapshot,** never on the checkout it is
  cherry-picking into:
  ```
  git archive HEAD server | tar -x -C <dir>
  ln -s <repo>/server/node_modules <dir>/server/node_modules
  ```
  Mid-run edits, such as a conflict marker left during a cherry-pick, fail dozens of files at
  import and make the run worthless. A copy of `server/` alone is also exactly what the peer
  image's built-in `npm test` sees, and BuildKit clips that log at 2 MB.
- Tests must fail small: never `assert.deepEqual` whole data dirs or doc sets. Compare per item,
  or use a first-difference helper (`sameBig` in `server/test/upgraderehearsal.test.ts`).

**Agent worktrees must come from `OpenTES3`.** `isolation: "worktree"` branches from the repo's
default branch (`origin/HEAD` = v1 `main`). Create them yourself with
`git worktree add -b ot3-fan-<name> .claude/worktrees/<name> OpenTES3` and give the agent the
path.

| job | about | rule |
|---|---|---|
| engine bake | 1.5 GB per job | `--build-arg BUILD_JOBS=16` |
| peer (tier2) bake | 1 GB per job | `--build-arg BUILD_JOBS=12` |
| full `npm test` | 3-4 GB | any number while more than 15 GB is available |
| harness lane | about 3 GB; renders on the Arc GPU by default (`HARNESS_GPU=auto`), CPU-bound only in software (`HARNESS_GPU=0`) | 2 lanes at most until the first GPU sweep measures more |

- **Bake the engine and the peer in parallel.** They are independent images. A ready-made script
  holds the lock for both: `flock /tmp/omw-build.lock bash <bake script>`. A single build also
  takes the lock: `flock /tmp/omw-build.lock docker build ...`.
- **The lock means one bake at a time,** not one process at a time. Agents keep coding and running
  tests while a bake runs, as long as the memory guard holds.
- **Fan out work to agents.** Give each agent its own git worktree, created from `OpenTES3`
  (see above). Each agent edits code, runs single test files, and runs the Lua runner.
- **Merge back with `git cherry-pick`** onto `OpenTES3` from the coordinating session. The
  coordinator is the only one who bakes and sweeps.
- **Sweeps run from a worktree pinned to the commit the images were baked from:**
  ```
  git worktree add --detach .claude/worktrees/sweep-<sha> <sha>
  cp -al <repo>/play/mwdata <worktree>/play/mwdata   # hard links: no symlinks, the container mounts only the worktree
  ```
  Then run with `SRC=HOST_SRC=<that worktree>`, Do not symlink `node_modules`: the harness container
  mounts only the worktree, and its own fallback `npm ci` leaves out esbuild. Run
  `npm ci --include=dev` in `<worktree>/server` on the host first.
  - The harness refuses to start when the peer image's mp scripts differ from the checkout. So
    cherry-picking into the main checkout after a bake fails every scenario in under a second
    (2026-11-16).
  - The pinned worktree lets integration continue while the sweep runs.
- **Sweeps.** Triage sweeps run with `HARNESS_LANES=2` at most, and each lane is CPU-capped (`--cpus`,
  `HARNESS_CPUS`). On 2026-11-16, 5 lanes plus agents gave a load of 118 on 32 cores and clients
  at 1-2 fps, so the game ran slower than real time and timing scenarios failed for load, not code. The OT3-407 *gate* run is the
  exception: it stays at `HARNESS_LANES=1 HARNESS_RETRY=0` on an otherwise idle machine, because
  timing assertions are load-sensitive. GPU proof and gate runs use `HARNESS_LANES=1` (hotfix 13
  finding, 2026-12-04: two lanes on the Arc hung a client at boot for 9+ min), or 2 lanes only with
  `HARNESS_BOOT_STAGGER` on (one client boot at a time across lanes; unmeasured until the first such run).
- **The harness renders on the laptop's Intel Arc A750** (OT3-639). `HARNESS_GPU` defaults to
  `auto`: with no NVIDIA runtime and a `/dev/dri/renderD128`, each lane container gets
  `--device /dev/dri`, the host's `render` and `video` groups, and `SMOKE_GL=angle-gpu` (ANGLE
  `gl-egl` on Mesa iris). The run prints `==> GPU: ... DRI GPU through Mesa`, and the WebGL
  renderer is `ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)`.
  `HARNESS_GPU=intel` insists on it and stops the run if there is no render node; `HARNESS_GPU=0`
  goes back to SwiftShader. `--use-angle=vulkan` gives no GL context on this box, so do not use it.
  The number of lanes the GPU sustains is not measured yet: keep 2 until the first GPU sweep's
  client fps says otherwise.

On 2026-11-12 the machine, which then had 31 GB, crashed: an engine bake ran beside several full
`npm test` runs with no memory check. The guard above exists to prevent that, not to serialize
the work.

### Gitignored build inputs (not in git; see docs/DEMO-DATA-PROVENANCE.md)

| path | what | where it comes from |
|---|---|---|
| `deps/wasm64` | the cross-compiled dependency stack | `wasm-build/fetch-deps.sh`, then `OMW_WASM64=1 wasm-build/build-deps.sh em_ports lz4 lua boost bullet recast mygui ffmpeg osg` inside `emscripten/emsdk:6.0.1` (mount the repo at `/build`, `-e ROOT=/build -e EM_LIBEXEC=/emsdk/upstream/emscripten -e OMW_WASM64=1 -e JOBS=10`) |
| `openmw-builder64:1` | toolchain image | `docker build -t openmw-builder64:1 -f Dockerfile.builder64 --build-arg HOST_REPO_DIR=$PWD .` |
| `fsroot/icudt68l.dat` | ICU 68 data | `icu4c-68.2-data-bin-l.zip` from the unicode-org/icu release-68-2 assets |
| `fsroot/gamedata/` | the FREE `?nomw` demo, baked into `openmw.data` | the `/gamedata/` entries of the public `openmw.data` (manifest in `openmw.js`). **Never retail Morrowind files here.** |
| `play/mwdata/` | retail Morrowind/Tribunal/Bloodmoon, read by the harness peer | your own install |

### Build and sweep commands

- engine image: `DOCKER_BUILDKIT=1 docker build --network=host --build-arg CCACHE=1 --build-arg TEST_HOOKS=1 -t morrowind:test -f Dockerfile .`
- peer image (runs the server suite inside): `DOCKER_BUILDKIT=1 docker build --network=host --build-arg CCACHE=1 -f server/Dockerfile.simpeer --target tier2 -t openmw-mp:tier2 .`
  A test that reads files outside `server/` (play/, openmw/, deploy/, wasm-build/) must `skip` when they are absent, or this build fails. BuildKit clips its log at 2 MB, so reproduce a failure by running the suite against a copy of `server/` alone.
- **production build** (a real deploy, not the harness): `MWDATA_DIR=<Data Files> deploy/build-prod.sh`
  (`--dry-run` prints the commands). It takes the build lock, checks memory, builds the engine with
  `TEST_HOOKS=0` and the peer with `BUILD_JOBS=2` and the phase tables, and fails unless the engine has
  no test hooks and the peer has non-empty phase tables. The two commands above are TEST builds.
- sweep: `SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 SCENARIOS="s98 s99" LOG=<file> bash ci/jenkins/run-harness.sh` (empty `SCENARIOS` = the full suite; `HARNESS_LANES=n` for parallel lanes; phase tables are on by default, built from `play/mwdata`, `HARNESS_PHASE_TABLES=off` to drop them). Browsers render on the Arc GPU (`HARNESS_GPU=auto`, see Sweeps above); the engine, the sim peer and the browsers still simulate on the CPU, so keep the machine quiet during a gate run.

### Fix everything first, then test ONCE

A bake plus a full sweep costs **hours** (engine ~15-35 min, tier2 ~25 min, harness ~4 h). Do not
spend them on a branch that still has known open issues. For an objective with several problems:

1. Find and fix **every** known issue for the objective; commit each fix (push only when the maintainer asks). Use the cheap
   checks while fixing — Lua unit runner, `npm test`, reading code and existing logs (the harness
   prints the server log tail after every FAIL; read that before asking for a new run).
2. Only when nothing known is left open: **one** bake + sweep. Prefer `SCENARIOS="…"` for the
   scenarios that cover the objective; the full suite is the final evidence before a merge/deploy.
3. From that run, fix everything it shows, commit all of it, then one more run. Never a run per fix.

Do not start ad-hoc harness containers or image builds mid-fix "to see", and do not leave a
sweep running on a head you already know is broken (stop it and fix instead).

### Cheap checks while fixing

- Lua unit runner: `bash wasm-build/lua-tests/run.sh`
- server suite: `cd server && npm test` (tsc + ~1650 tests)
- a single scenario against the images already built (the sweep command above with one id).

## Standing order: an agent on OT3-1063 at all times

The single-player game must be playable end to end, alone or with friends, with nothing broken by
multiplayer or the browser (AGENTS.md "Standing goal"). **If no agent is working Plane OT3-1063,
start one** (own worktree from `OpenTES3`; hunt, log on OT3-1063, fix with tests, keep
`docs/sp-with-friends/` (one file per finding plus `INDEX.md`) current). When it finishes, merge and start the next.

## Standing order: an agent on OT3-1065 at all times (graphics notes)

An agent always researches the graphics overhaul (lighting, textures, meshes, shadows, water, sky,
effects, performance) and keeps `docs/graphics-overhaul/` current (one file per note plus `INDEX.md`). It writes notes only,
never code (AGENTS.md "Standing research"). If no agent is working Plane OT3-1065, start one. When
it finishes, merge its notes and start the next.

## Standing agents: respawn FIRST, before anything else

When a standing agent (OT3-1063 or OT3-1065) reports finished, the **very first tool calls of
the coordinator's next response** create its successor's worktree and spawn the successor, before
reading its result in detail, before merging, and before any bake, sweep, deploy or triage. No
other work comes first, however urgent. At every check-in, also confirm that exactly one agent
is running per standing ticket. (2026-12-01: a graphics agent finished while the coordinator
was triaging a proof run, and the ticket sat unstaffed for about 20 minutes. The maintainer
noticed.)

## Ship what is ready: never hold work back (maintainer, 2026-12-01)

Ready, proven work ships on its own, on top of what is live. It never waits for unrelated work
or for the next bundle. A release is held ONLY for a real regression against what is live, or a
bug that would hurt players or their data. A new scenario that fails on its first run is a
ticket, not a reason to hold. When the maintainer changes a gate (for example WebGPU's speed bar,
replaced by visual parity at 19:20 on 2026-12-01), act on the new gate at once. On 2026-12-01
WebGPU sat about 12 hours behind a bundling habit; that must not happen again.

## Process

All v2 work commits to `OpenTES3` (one commit per ticket, `CL (OT3-nnn): …`), and each commit is
recorded on its Plane ticket (AGENTS.md "Plane"). It never goes to `main` (v1), `dev` or
`ovhcloud`, and OpenTES3 is pushed only when the maintainer asks.
Client-Lua or C++ edits need an engine rebake
(browser Lua is baked into openmw.data); peer C++ edits need a tier2 rebuild; both before trusting
a harness verdict.

Commits carry no `Co-Authored-By` line; PR bodies end
`🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

Never commit or paste private keys or tokens; they live outside the repo.
