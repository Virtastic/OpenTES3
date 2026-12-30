# WebGPU's kept draws: what counts as "moved" when nothing moves (pass 329)

> **Rebuild (pass 329): easier from step 1, obsolete after step 3.** Step 1 takes the still solids, which are mostly kept already; step 3 takes the bodies, which never are.

OT3-1065, notes only, 2026-12-22. A *kept* draw is one WebGPU draws again from last frame's record instead of building it anew.
Pass 328 found that keeping draws does not seem to pay ([`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md) section 6). This note says why.

## In short

1. **The rehearsal could not show it.** `fa9f1157` does not contain findings 1320, 1321 and 1322 (`0988f038a`, `939579782`, `a418f1227`); they were committed 50 minutes later. Nor does `e737b718`. The next build is the first with them.
2. **In a still room, what "moves" is people.** Everybody who stands there breathes, so their meshes get new corner points in every frame.
3. **For 10 to 15 seconds after a load, still things are refused too**, and that is the expensive part. Finding 1321 should end it.
4. **Outdoors on high there are about 340 more. Pass 331 found the likely cause:** merged pieces of town that share one table of records (OT3-2645, next section).

## The 340 draws outdoors (OT3-2635, pass 331)

**The refusals were counted all along.** s2005 and s2009 save the engine's counters with each view (`webgpu.json`, `index.json`), also those the log leaves out. Settled views (`keepScene` under 2), high tier:

| view | build | draws | not kept | refusals a frame: mesh changed / refused by the scene / everything else |
|---|---|---|---|---|
| Hla Oad, clear and fog, four views | `e737b718` | 1,584 to 1,624 | 368 to 389 | 9.3 to 18.1 / 0 / 0 |
| Balmora, four views | `fa9f1157`, `e737b718` | 2,106 to 3,155 | 243 to 501 | 7.7 to 22.3 / up to 1.3 / 0 |
| Seyda Neen, morning | `fa9f1157` | 1,988 | 80 | 3.1 / 0 / 0 |

So it is always "the mesh changed" (`keepGeometry`). But at Hla Oad only about 9 meshes a frame did change, and the scene found the other meshes as they were (`records=345`).
The numbers fit draws that make a record, lose it at the next look and wait 64 frames: with the two scene states of that build, 340 such draws give 10.3 new records a frame; 10.5 were counted.

**The cause (read in the code).** The mesh's stamp is worked out once a pass and stored in the mesh's draw callback (`RecorderCallback::keepStamp`), next to its table of records.
A copy of a mesh takes the *pointer* to that callback with it (`osg::Drawable`'s copy constructor). Object paging builds its merged pieces from such copies (`objectpaging.cpp`, `CopyOp`). Once the original has been on the screen, all pieces that begin with a copy of it share one callback.
The first of them in a frame sets the stamp, and all others are compared with the wrong one. **That the 340 are these pieces is a conclusion**; no log names a draw. It would also explain why the count differs by place: it depends on what was seen before.

**It can show a wrong shape.** If the first piece leaves the view just after the second has made its record, the third can be kept with the second's record and is drawn with its shape. That lasts as long as the view stays the same, not for one frame: the wrong record fits again every time (host test of finding 1422: frames 6 to 9, until the first mesh was back).
A small host model (the real slot table and back-off, my model of the rest) did so in 0.7% of its frames, and never with a callback for each mesh. Nobody has seen it in the game. The code is live.

**The fix:** the callback remembers its mesh, and a copy gets its own. **Built: finding 1422, `66acd1393`** on `ot3-fan-b4-wgdevice` (23 December), with a host test (`scenekeep.test.ts`, third story) that shows the wrong shape before and the right picture after. It needs an engine bake and has not run in the game. Until then the gain and "the 340 are the merged pieces" are unmeasured. Worth about 1.5 ms on high at Hla Oad (340 x 4.3 µs, computed).

**Seen on the next build (OT3-2635, 24 December): the explanation holds.** `65b8c54f` has the fix, and its runs of 23 December saved the counters. Still views outdoors on high:

| view | leaves | not kept | reasons, a frame | re-skinned meshes | moved for each |
|---|---|---|---|---|---|
| s2009 edge-night, before | 1,543 | 91 | moved 47, value 36, kind 7, new 1 | 23 | 2.0 |
| s2009 edge-night, after | 1,649 | 126 | moved 82, value 36, kind 7, new 1 | 44 | 1.9 |
| s2005 Balmora, afternoon | 1,465 | 141 | moved 129, kind 5, value 4, new 2 | 77 | 1.7 |

- Every draw that is not kept has a reason, and `moved` goes with the re-skinned bodies. At Hla Oad on `e737b718`, which printed no reasons yet, about 40 draws were not kept for each of them.
- `keepTexture`, `keepUniform` and `keepChain` are 0.
- **Not shown:** no view was taken at the same place on both builds, and the 1.5 ms are still computed. Counts from loaded machines are good, times are not.
- `value` is 36 at night: draws that read a value their state does not set. Read on 24 December (OT3-3486): the sky's. All its parts share one
  shader, and each part's state gave only the names it uses itself. The picture was right; the draws were built anew every frame. The state above them
  gives them all on the next build, and the engine then names, once each, whatever is still missing (`[gpu] draws not kept: no value for`).
- From now on s2005 and s2009 print all this after each view, in a line that begins with `KEPT`.

**What was to confirm it on that build,** in a still outdoor view on high, 20 s or more after its load:

| look at | without the fix | with it |
|---|---|---|
| `[gpu] draws not kept a frame: moved=` | hundreds | about `geometryUploads` times 2 to 4 (bodies times cameras) |
| `keepGeometry` in the saved JSON | nearly all of `keepMiss` | small |
| `keepTexture`, `keepUniform`, `keepChain` | near 0 | near 0. **If one of them is large, this explanation is wrong** |

`keepMiss` and `keepRecords` should halve on the next build even without the fix, since finding 1320 leaves one scene state instead of two.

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
| **Merged pieces that share a callback, outdoors on high** | about 340 of 1,584 (`e737b718`, a swamp, still for 15 s, 9 meshes re-skinned) | counted; the cause is read in the code (pass 331, section above). They are still solids after all |

Always drawn in full, by design: particles and the interface (`kind`, 5 on low, 25 to 29 on high) and, on low, 4 draws that read a value their state does not set (`value`).

**Which state it is.** For a body: the change count of its corner points (`geometryStamp`), nothing else. Two copies of each body also take turns by frame, for the drawing thread a desktop has and the web has not.
That does no harm by itself, because each copy has its own record, and both change.

**After a load.** In the canton, 125 to 213 draws a frame were refused and recorded again, although no texture, bind group or pipeline was made. It dies away as the place one left is freed. That is what 1321
describes: one object freed, and every record of the frame is refused. The log does not print the verdict, but the saved counters do (pass 331): the unsettled views have 34 to 546 refusals a frame by the scene (`keepScene`), settled ones under 2. Where the waiting time is known, the unsettled ones came 4.5 to 7 s after a journey. In `scenekeep.test.ts` (host) the same event kept 0 of 120 draws before 1321 and 120 after.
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
| 2 | **A callback for each mesh** (OT3-2645, pass 331) | built, `66acd1393`, waits for a bake | about 1.5 ms outdoors on high (computed) | `moved` outdoors falls to bodies times cameras |
| 3 | Keep a body's draw when only its corner points changed: write them, use the record | days, engine, delicate | 0.4 to 0.6 ms in a full room on high, under 0.1 ms on low | `moved` near 0 with `geometryUploads` unchanged |
| 4 | Wait longer and longer only for draws whose geometry changes, not for ones refused by the scene | small, engine | up to 0.7 ms for some seconds after a load, and only without 1321 | `moved` equal to 2.3 times `geometryUploads` in the second window after a load |

**Do 1 and 2. Leave 3 to the rebuild's step 3** (skinning on the GPU, OT3-1112), which removes the work instead of hiding it. **4 is not worth it once 1321 is proven.**

## For the rebuild

- **No baseline from `fa9f1157` or `e737b718`.** Measure on the next build, 20 s or more after a load.
- **Corrected by pass 330 ([`webgpu-step1-low-mid.md`](webgpu-step1-low-mid.md)): high about 21%, not 27 to 29; low about 34, mid about 24.** The sum below divides by a frame of 1,762 draws, and today's high tier draws over 2,000 outdoors.
- **Step 1 takes mostly cheap draws.** Pass 329's sum, for Balmora on high, idle: 431 draws, about 6 µs of recording and 4.2 µs of cull each, 4.4 ms of the 15 to 16.5 ms the plan expects: 27 to 29%, where the gate asks for 25%. The cull figure is older
  than 1320 and may be too high. The gate judges low and mid, not high.
- A review for correctness by another agent (OT3-2628) found no refusal that has to be added. **Out of date (pass 331):** it missed the shared callback; finding 1422 adds that check, and a draw is no longer kept from another mesh's table. No other missing refusal is known. `[fx] off = ["wgkeep"]` turns keeping off for everybody.
