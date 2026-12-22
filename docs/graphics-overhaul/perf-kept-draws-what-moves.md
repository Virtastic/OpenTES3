# WebGPU's kept draws: what counts as "moved" when nothing moves (pass 329)

> **Rebuild (pass 329): easier from step 1, obsolete after step 3.** Step 1 takes the still solids, which are mostly kept already; step 3 takes the bodies, which never are.

OT3-1065, notes only, 2026-12-22. A *kept* draw is one WebGPU draws again from last frame's record instead of building it anew.
Pass 328 found that keeping draws does not seem to pay ([`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md) section 6). This note says why.

## In short

1. **The rehearsal could not show it.** `fa9f1157` does not contain findings 1320, 1321 and 1322 (`0988f038a`, `939579782`, `a418f1227`); they were committed 50 minutes later. Nor does `e737b718`. The next build is the first with them.
2. **In a still room, what "moves" is people.** Everybody who stands there breathes, so their meshes get new corner points in every frame.
3. **For 10 to 15 seconds after a load, still things are refused too**, and that is the expensive part. Finding 1321 should end it.
4. **Outdoors on high there are about 340 more draws nobody can name yet** (OT3-2635).

## What was read

`wasm-build/webgpu/wg_keep.hpp`, `osg/osg_wgpu_bridge.cpp` (`keepDraw`, `geometryStamp`), `wgpu_scene.cpp` (`drawKept`), `riggeometry.cpp`, and every `[gpu] perf` line of
`~/opentes3-work/logs/rc-fa9f1157/` (77 windows of 5 s) and of the two `ask*` runs of `rc-e737b718/`. The machine was loaded: counts are good, times are not.

**"moved" in the log is the last reason, not a new refusal.** A draw that is refused again and again is tried less and less often, at last every 64th frame, and counts as "moved" in all the frames between.
So `moved=112` beside `keepMiss=4` means 112 draws that wait, not 112 checks that failed.

## Which draws, and how many

| group | how many a frame | how sure |
|---|---|---|
| **Re-skinned bodies**, once for each camera that sees them | indoors on high 95 to 142 (42 to 57 meshes, 2.2 to 2.7 cameras); small room on low 13 (13 meshes, one camera) | counted: `moved` follows `geometryUploads` in 37 calm windows, r = 0.98, slope 2.3, nothing left over. None of these windows is outdoors on high |
| **Still things after a load** | 120 to 230 more, for 10 to 15 s | counted; the cause is inferred, see below |
| **Still things that wait after being refused several times** | 150 to 170 in one tavern window | computed: moved, less bodies, less new records |
| **Unknown, outdoors on high** | about 340 of 1,584 (`e737b718`, a swamp, still for 15 s, 9 meshes re-skinned) | counted; that build prints no reason. About 10 new records a frame fit draws that are refused every time, so not still solids with constant state (the rebuild lead's reading) |

Always drawn in full, by design: particles and the interface (`kind`, 5 on low, 25 to 29 on high) and, on low, 4 draws that read a value their state does not set (`value`).

**Which state it is.** For a body: the change count of its corner points (`geometryStamp`), nothing else. Two copies of each body also take turns by frame, for the drawing thread a desktop has and the web has not.
That does no harm by itself, because each copy has its own record, and both change.

**After a load.** In the canton, 125 to 213 draws a frame were refused and recorded again, although no texture, bind group or pipeline was made. It dies away as the place one left is freed. That is what 1321
describes: one object freed, and every record of the frame is refused. The log does not print the verdict, so this is an inference. In `scenekeep.test.ts` (host) the same event kept 0 of 120 draws before 1321 and 120 after.
**It also explains pass 328's frames of 155 to 216 ms "with moonlight and contact shadows on".** All four of those night views were measured 4.5 to 7 s after the journey; the same views without the looks were measured after 12 to 19.5 s. Their number of uniform
look-ups is two to three times as high, as when records are refused. So the looks are not shown to be at fault, nor cleared.

## Does keeping pay?

Yes, about half of a draw. Best fit over 14 calm windows, few different rooms, loaded machine: 16 µs for a kept draw, 34 for another. A rough reading; do not carry it into sums. The bench says the same: 3.3 to 3.7 µs against 6.1
(`docs/WEBGPU.md`, round 13). A draw that is refused and recorded again costs far more than either: about 100 µs by the same kind of fit.
In calm rooms on high 83 to 85% of the scene's draws were kept. Outdoors on `fa9f1157` the share was not printed; from the look-ups it is about 75 to 97% (computed).

## Repairs, the cheapest first

Times are for an idle machine, computed with 4.3 µs saved a draw (bench difference times 1.66, the round 10 factor for the browser).

| | what | effort | gives | the line that proves it |
|---|---|---|---|---|
| 1 | **Nothing to build: findings 1320 to 1322**, in the release branch | - | 1321: in the canton, for 10 to 15 s after a load, 11 to 18 ms a frame less (measured difference, loaded machine; perhaps half when idle). 1320: at most 2.1 to 2.7 ms in a street (from its note). 1322: small | s2097: `graphMade` near 0; `held` above 0 and `refused` near 0 right after a journey. Perf line: `keepMiss` and `keepRecords` under 20 in the first window after the load |
| 2 | **Name the outdoor draws** (OT3-2635): s2005 and s2009 print what `__omwWgpuPerf` already holds | an hour, harness only | nothing itself; the 340 draws are worth 1.5 ms | `unkept` and `keepGeometry`, `keepTexture`, `keepUniform`, `keepScene` in the VIEW line |
| 3 | Keep a body's draw when only its corner points changed: write them, use the record | days, engine, delicate | 0.4 to 0.6 ms in a full room on high, under 0.1 ms on low | `moved` near 0 with `geometryUploads` unchanged |
| 4 | Wait longer and longer only for draws whose geometry changes, not for ones refused by the scene | small, engine | up to 0.7 ms for some seconds after a load, and only without 1321 | `moved` equal to 2.3 times `geometryUploads` in the second window after a load |

**Do 1 and 2. Leave 3 to the rebuild's step 3** (skinning on the GPU, OT3-1112), which removes the work instead of hiding it. **4 is not worth it once 1321 is proven.**

## For the rebuild

- **No baseline from `fa9f1157` or `e737b718`.** Measure on the next build, 20 s or more after a load.
- **Corrected by pass 330 ([`webgpu-step1-low-mid.md`](webgpu-step1-low-mid.md)): high about 21%, not 27 to 29; low about 34, mid about 24.** The sum below divides by a frame of 1,762 draws, and today's high tier draws over 2,000 outdoors.
- **Step 1 takes mostly cheap draws.** Pass 329's sum, for Balmora on high, idle: 431 draws, about 6 µs of recording and 4.2 µs of cull each, 4.4 ms of the 15 to 16.5 ms the plan expects: 27 to 29%, where the gate asks for 25%. The cull figure is older
  than 1320 and may be too high. The gate judges low and mid, not high.
- A review for correctness by another agent (OT3-2628) found no refusal that has to be added, so these costs stand. `[fx] off = ["wgkeep"]` turns keeping off for everybody.
