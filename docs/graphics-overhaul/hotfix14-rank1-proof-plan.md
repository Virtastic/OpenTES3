# Hotfix 14: rank 1 (per-frame CPU bundle) proof plan

OT3-1065 pass 246, notes only. Bake artifact: `~/opentes3-work/gfx-diffs-combined/rank1-all.diff` (sha256
`fb4978c9dfe0`, applies clean on `c370389b5`, pass 245). Scenario list:
**`~/opentes3-work/hotfix14-graphics-proof.txt`** (ids one per line). Background: `perf-osg-patch-bundle-fl1-sg2-ua1b.md`,
`perf-webgl2-uniform-apply-walk.md`, `perf-osg-stategraph-light-churn.md`, `perf-webgpu-bindresources-same-graph.md`,
`perf-webaudio-listener-fanout.md`.

## What is in the diff and the switch that turns each part off

Every part has a runtime query (one boot) and a build-time or settings rollback. All are on by default after the bake.

| part | ticket | what it saves | runtime off (one boot) | permanent rollback |
|---|---|---|---|---|
| SG1 stable light-list StateSets | OT3-1513 | state graph rebuilt/freed every frame (~1 ms in towns) | `?lightsets=0` | `[Shaders] web stable light sets = false` (settings-default.cfg) |
| UA1 WebGL2 fast uniform leaf | OT3-1510 | OSG's per-draw uniform apply walk | `?glleaf=0` or `window.__omwGlLeaf = false` (page logs `[gl] fast uniform leaf: off`) | revert the index.html hunk (`omwGlLeafStart`) |
| BR1 WebGPU same-state bind fast path | OT3-1514 | bindResources asking every uniform/texture per draw | `?wgfastbind=0` or `globalThis.__omwWgpuFastBind = false` | revert `wgpu_scene.cpp`/`osg_wgpu_bridge.cpp` hunks |
| GG1/GG2 GL glue (VAO/IBO tracking, heap view hoist; mislabelled "FL1" before pass 247) | OT3-1506 | getParameter after every VAO bind | `?glglue=0` (`?glglue=check` = parity mode, logs `[gl] glue ibo mismatch`) | `OMW_GL_GLUE=0` in `link-openmw.sh` |
| AU1 Web Audio listener walks playing sources only | OT3-1502 | 3x256 PannerNode updates a frame (0.4-0.9 ms) | `?alglue=0` | `OMW_AL_GLUE=0` in `link-openmw.sh` |
| WT1 WebGPU draw timers off in production | OT3-1503 | timer calls per draw | `__omwWgpuPerfTimers` = 1 forces them on | revert the `wg_perf.hpp` hunk |

Not in the diff: FL1 (OT3-1505, ICO `flushDeletedGLObjects` early return). It is an OSG patch needing a builder rebuild, and no diff for it exists yet, so hotfix 14 does not carry or measure it.

All-off query (the "before" on the same bake): `&lightsets=0&glleaf=0&wgfastbind=0&glglue=0&alglue=0`.

## Prerequisites (coordinator)

1. `git apply` rank1-all.diff on the hotfix-14 head, commit `CL (OT3-1502, OT3-1503, OT3-1506, OT3-1510, OT3-1513, OT3-1514): ...`,
   full `npm test` (via `ci/capped.sh`) and the Lua runner on a pinned snapshot.
2. Engine bake (`morrowind:test`, `TEST_HOOKS=1`, `BUILD_JOBS=16`, OMW_WEBGPU in the image) + peer tier2 (peer is not
   touched by the diff, but the harness checks mp scripts against the checkout). Check the bake carries it:
   `grep -c omw_gl_fastleaf_start play/openmw.js` and `grep -c 'web stable light sets' play/openmw.data` both > 0.
3. Pinned sweep worktree at the baked sha (`git worktree add --detach .claude/worktrees/sweep-<sha> <sha>`,
   `cp -al play/mwdata`, `npm ci --include=dev` in its `server/`). Idle machine: no bake, no other lane.

## Runs (all `HARNESS_LANES=1 HARNESS_RETRY=0`, GPU auto)

Common prefix (`WT` = the pinned sweep worktree):
```
P="HARNESS_LANES=1 HARNESS_RETRY=0 MEASURE_ON=1 SRC=$WT HOST_SRC=$WT ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2"
OFF="&lightsets=0&glleaf=0&wgfastbind=0&glglue=0&alglue=0"
```

1. s989 walking/standing profile, bundle OFF (before), both renderers:
   `env $P HARNESS_RENDERER=webgpu MEASURE_SCENES="Seyda Neen;Balmora;Vivec" MEASURE_AB_QUERY="$OFF" SCENARIOS="s989" LOG=~/opentes3-work/logs/hf14-s989-off.log bash ci/jenkins/run-harness.sh`
2. s989, bundle ON (after), same scenes:
   `env $P HARNESS_RENDERER=webgpu MEASURE_SCENES="Seyda Neen;Balmora;Vivec" SCENARIOS="s989" LOG=~/opentes3-work/logs/hf14-s989-on.log bash ci/jenkins/run-harness.sh`
3. s1280 draw-up OFF: `env $P HARNESS_RENDERER=both DRAWUP_QUERY="$OFF" SCENARIOS="s1280" LOG=~/opentes3-work/logs/hf14-s1280-off.log bash ci/jenkins/run-harness.sh`
4. s1280 draw-up ON: `env $P HARNESS_RENDERER=both SCENARIOS="s1280" LOG=~/opentes3-work/logs/hf14-s1280-on.log bash ci/jenkins/run-harness.sh`
5. Per-part isolation, only if run 2 or 4 is worse than its OFF run anywhere: repeat run 2 with
   `MEASURE_AB_QUERY` = one switch at a time (`&lightsets=0`, `&glleaf=0`, `&wgfastbind=0`, `&glglue=0`, `&alglue=0`);
   the part whose removal brings the number back is the culprit.
6. `?glglue=check` parity: run 2 once more with `MEASURE_AB_QUERY="&glglue=check"`; the client logs must have zero
   `[gl] glue ibo mismatch` lines.
7. Cross-bake sanity: compare run 2's numbers with the hotfix 13 s989 report (same scenes) if one exists in
   `~/opentes3-work/logs`; same-bake OFF/ON (runs 1-4) is the authority, because it removes bake-to-bake noise.

## Numbers to compare (from existing telemetry, no new hooks)

| source | field | expected direction |
|---|---|---|
| s989 report, per view and run | rAF frame ms p50/p95/p99, engine `window.__frameMs` 1 s mean | ON <= OFF; target ~2-3 ms less on WebGL2 in Balmora/Vivec (estimate, floor) |
| s989 cpu table (OT3-960) | CrRendererMain CPU s per wall s | ON lower (the main thread is where all five parts save) |
| s989 WebGPU | `__omwWgpuPerf` perf line: draws, uniform applies, texture groups bound by the memo | draws equal; full binds fall with BR1 on |
| s1280 draw-up | `draws`, `__omwLightStats` (light lists), `__omwShadowStats`, frame ms per place | draws and light counts EQUAL (the bundle changes no scene content); frame ms ON <= OFF |
| page log | `[gl] fast uniform leaf: on`, no `[audio] AL glue not applied` | present / absent |
| s989 memory | wasm heap, `uniformKiB`/`arenaMiB`, GPU memory | flat (within 5%) ON vs OFF |

## Pass / fail bar

- **Pass:** every s989 and s1280 scenario PASSes (not FLAKY); frame ms p50 and p95 ON not worse than OFF by more than
  5% at any view on either renderer; draw and light counts identical ON vs OFF; renderer parity stays within the existing
  s989 bar (`MEASURE_PARITY_MIN_SSIM` 0.80, `MEASURE_PARITY_MAX_DIFF` 0.10) and the same-renderer ON vs OFF shots of
  each view are visually identical (SSIM >= 0.999 with `wasm-build/image-diff.mjs`; the bundle changes no pixels);
  zero glue-mismatch lines; memory flat.
- **Fail (ship without that part):** any part whose isolation run shows a pixel diff, a draw-count change, or worse
  frame ms. Turn it off by its permanent rollback above (settings line or `OMW_*_GLUE=0`), rebake, rerun runs 2 and 4 only.
- A regression against what is live holds only the failing part; the rest ships (CLAUDE.md "Ship what is ready").

## After the verdict

Record the ON/OFF p50/p95 table per view in `perf-osg-patch-bundle-fl1-sg2-ua1b.md` and the tickets
(OT3-1502/1503/1506/1510/1513/1514), move them to Merged with the log lines, and update INDEX rank 1.
