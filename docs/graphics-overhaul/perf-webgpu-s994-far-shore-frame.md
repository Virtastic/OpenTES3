# s994 far shore on WebGPU: the frame is fixed per-frame CPU, not distance (OT3-986, pass 141)

> **Rebuild (pass 328): cheaper, step 1.** Part of the fixed cost of a frame is the walk over solid things that did not change. Scripts and the rest are not.

Priority: **P1** for the verdict (it decides which lever OT3-986 needs); no new patch. WebGPU only. Notes only: nothing
was run for this note (the hotfix 9 proof run held the box). Sources: every s994 log in `~/opentes3-work/logs`
(`s994-644b6c49`, `s994-f04bb9d2`, `s994alone-1d7e11cf`, `s994alone-88b3e8a1`, `sweep-bada13b8{,-webgpu,-webgpu-lane2}`),
`wasm-build/mp-scenarios/s994-far-shore.mjs`, `openmw/files/data/scripts/mp/viewdistctl.lua`, and the profile notes
`perf-webgpu-bindresources-same-graph.md`, `perf-webgpu-draw-timers-in-production.md`, `perf-osg-stategraph-light-churn.md`.

## What the logs say

| run | renderer | lanes | tier | view distance at verdict | controller (frame ms) |
|---|---|---|---|---|---|
| 1d7e11cf, 88b3e8a1 (alone) | WebGL2 | 1 | high | 16384 (ceiling) | 19.9-21.7 |
| 644b6c49, f04bb9d2 | WebGL2 | 1 | high | 15360 | 18.4-20.3 (stepped on 20.6/22.5) |
| 1d7e11cf, 88b3e8a1, f04bb9d2 | WebGL2 | 1 | mid | 12288 | 17.9-18.7 |
| sweeps (several heads) | WebGL2 | 2 | high | 16384 or one step down | 20.1-21.3 at the ceiling |
| sweeps | WebGL2 | 2 | mid | 12288 | 17.6-21.3 |
| **bada13b8 webgpu, try 1/2** | **WebGPU** | 2 | high | 14336 | **25.1-25.8, "futile-paid"** |
| **bada13b8 webgpu, try 1** | WebGPU | 2 | mid | 10240 | 22.5-24.0, "futile" |
| **bada13b8 webgpu, try 2** | WebGPU | 2 | mid | **8192** | **22.4-23.4, still 22.6 at 8192** |

There is no WebGPU s994 run on one lane yet. Load at the WebGPU verdicts: 3.7-5.7 (one-minute), lane capped at 16 of 32 CPUs.

## What dominates

- **Not distance.** viewdistctl's "futile" verdict means a step down did not buy `GAIN`: high stepped 16384 -> 14336 and
  stayed at 25+ ms; mid went 12288 -> 8192 (half the terrain area, 84 chunks either way, far fewer paged objects) and
  frames moved from ~23.4 to 22.6, under 1 ms. So distant land, the water plane's far extent, the far object paging and
  the shadow far cascade (fixed 0-1024-4096 units, independent of view distance) together are worth **at most ~1 ms** of
  this frame. Water and shadows are paid at every distance; they are not what pushes the far shore over the line.
- **Fixed per-frame CPU on the WebGPU path.** At the same spot WebGL2 runs 20-21 ms (high, 2 lanes), WebGPU 25-26:
  the ~4 ms gap matches the WebGPU-only CPU rows measured on Dec 1 (street/east-up): `bindResources` 3.4-4.6 ms incl.,
  per-draw clock reads 0.6-0.8 ms, plus the cull's StateGraph/light churn shared with WebGL2 (2.1-2.7 ms of cull).
  The A750 is not the limit at this view (a GPU-bound frame would shrink with the distance).
- **Load.** WebGL2 high at the ceiling is 19.9-21.7 on one lane and 20.1-21.3 on two: the second lane costs ~0-1.5 ms
  here. The far-shore WebGPU frame on one idle lane is therefore estimated at **~24-25 ms** (high) and **~22-23** (mid),
  still over the 22 ms DOWN_LINE without patches.

## Which ready patches move it

| patch | item | WebGPU saving (Dec 1 profile) | at s994 (estimate) | why |
|---|---|---|---|---|
| rank1 | BR1 (OT3-1514) bindResources fast path | 1.5-2.5 | 1.2-2.0 | scales with draws on a shared StateGraph; the bay view has fewer near draws than the street, so the low half |
| rank1 | WT1 (OT3-1503) draw timers off | 0.5-0.7 | 0.5-0.7 | per draw timed, view-independent in practice |
| rank1 | SG1 (OT3-1513) stable light StateSets | 1.0-1.4 | 0.8-1.2 | cull churn; Seyda Neen's lamps and the village are in view behind/around |
| rank1 | AU1 (OT3-1502) OpenAL listener | 0.4-0.9 | 0.2-0.5 | standing still, few playing sources (waves, ambient) |
| rank1 | UA1, GG1/GG2 | 0 on WebGPU | 0 | WebGL2 only |
| rank6 | parity clamps, fog, self-lit | ~0 | 0-0.2 | `?pclamp` trims a little particle overdraw; nothing CPU-side |
| rank10 | LM1+LM4 local map | 0 between crossings | 0 | s994 stands still; it only helps cell-crossing frames |
| | **sum** | | **~2.7-4.4 ms** | |

## Prediction

| case | today | after rank1 (+6, +10) |
|---|---|---|
| WebGPU high, 2 lanes, loaded | 25.1-25.8 | **~21-23** (edge of the line) |
| WebGPU high, 1 lane, idle gate | ~24-25 (est.) | **~20-22**, central ~21 |
| WebGPU mid, 1 lane, idle | ~22-23 (est.) | **~18.5-20**, holds the ceiling |

**Verdict: OT3-986's 22 ms line is reachable on the 1-lane idle gate with rank1 alone**, likely for mid and probably for
high (central estimate ~21 ms against a 22 ms DOWN_LINE, so high stays marginal: one stray 22+ ms window still steps it
down). On the 2-lane triage box it stays an edge case; keep `S994_CAPACITY_OK=1` there. Shortening the distance, terrain
LOD or water work will not get there: they are worth under 1 ms in this view. Rank6 and rank10 are neutral for s994.

If high still misses after rank1: the next WebGPU CPU levers are SG2 (+0.3-0.5, OSG patch), FL1 (0.4, OSG), the
refcount RC2 guard (0.7-1.0, builder done) and the WebGPU kept-draw path's coverage; none is distance work.

## How to check (when the box is free, no new bake beyond the approved stack)

1. Today's images: `HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s994` with the WebGPU renderer, idle box. Expect high
   24-25 ms "futile". This gives the missing 1-lane baseline.
2. Same with `S994_TIERS=mid` and a forced `?vd` A/B if wanted: confirms the <1 ms distance share.
3. After the rank1 bake: the same run. Pass line: high at the ceiling with the controller's estimate under 22 ms.
   `?wgfastbind=0` / `?wgperf=1` / `?lightsets=0` page flags attribute the saving per item with no rebuild.

Risks: none new (each item's risks are in its own note). Browser/multiplayer: render-side CPU only. Assets: none.
Licence: none.
