# One outdoor frame on the main thread: what is left to save (pass 331)

> **Rebuild (pass 331): about half of this list goes with it.** Each row says which. Lua, mechanics and sound stay whatever happens.

OT3-1065, notes only, 2026-12-22. Code read: `ot3-fan-hf15scen` at `4910c538c`. The question: after everything already merged, what is worth doing next for **low** and **mid**?

## In short

1. **One small fix is built and waits for a bake** (finding 1422, `66acd1393`): merged pieces of town shared one table of kept draws and were drawn in full every frame (OT3-2645). About 1.5 ms on high (computed). They could also show a wrong shape for as long as the view stayed the same (host test; never seen in the game).
2. **On low, Lua is probably the largest single thing left,** and the rebuild does not touch it. Several savings are merged and none has been measured. The next build prints the answer.
3. **Everything else is under 1 ms each.** None of it is worth a risk before Christmas.

## Where the numbers come from, and what they are not

- **Measured:** four CPU profiles of 2026-12-01 (`~/opentes3-work/logs/wg10-2-webgpu-sky/`), idle laptop, **high** tier, two views. Function names were matched to a neighbouring build's symbol file and checked by call structure, because the exact file is gone.
- **Both views are Seyda Neen** (cell -2,-9), not Balmora. The rebuild's plan and older notes call the one with 1,762 draws "Balmora street" or "Balmora-like". No profile of Balmora or Vivec exists, on any tier.
- **Low and mid were never profiled.** Their figures below are computed from draw counts, or guesses, and marked so.
- The profiles are older than most savings. "Before" means then.

## The frame, before the savings (measured, high, Seyda Neen, ms)

| part | street, 1,762 draws | facing east, 2,296 draws |
|---|---|---|
| whole main thread | 31.8 | 39 |
| drawing (recording every draw) | 14.4 | 19.1 |
| cull (deciding what to draw), of that: | 7.5 | 9.9 |
| - main view, terrain and merged pieces included | 3.1 | 4.0 |
| - two sun maps | 1.55 | 2.1 |
| - the two water pictures | 0.93 | 1.27 |
| - bookkeeping | 1.9 | 2.5 |
| Lua (all scripts) | 5.2 | not split |
| browser's own work | 2.6 | not split |
| mechanics (people, fights, AI) | 0.95 | not split |
| sound | 0.85 | not split |
| update of animations and nodes | 0.70 | 0.90 |
| old GL buffers, walked to free nothing | 0.38 to 0.41 | same range |

**Merged since then** (so do not propose them again): stable scene state (finding 1320), clock reads, cheaper locks, the sound listener, kept draws for sun maps and see-through things (714 to 716), records refused only for their own objects (1321), less copying (1322); in Lua findings 671, 710, 712, 713 and OT3-2536.

## What is left, ranked

Costs in ms of main thread a frame on an idle laptop. A small laptop takes two to three times as long (guess).

| # | what, and where in the code | low | mid | how sure | smallest change | risk for multiplayer | rebuild |
|---|---|---|---|---|---|---|---|
| 1 | **Lua.** Four handlers for every person and creature near by, about 45 steps in `global.lua`, 17 in `player.lua` | about 3.3 (2.5 to 4) | the same | **computed in pass 332** ([`perf-lua-frame-by-part.md`](perf-lua-frame-by-part.md)): 5.2 measured before findings 710 to 713 | nothing both safe and worth 0.5 ms; the collector's stop of 10 ms once a second comes first (OT3-2651, after the release). Then OT3-2211 (one handle for one object), already written and taken out until after the release | real: these scripts carry the friends and the sync | **stays** |
| 2 | **Solid things: cull and draw** | 2.1 to 2.8 | 2.4 to 3.2 | computed, pass 330 | none: this is the rebuild's step 1 | none | **step 1** |
| 3 | **The picture under the water**, 119 parts drawn again on low and 132 on mid at Balmora's street (`water.cpp`, `Refraction`) | 0.8 to 1.2 | 0.8 to 1.3 | computed: parts from the cull model, times 6.4 to 10.2 µs; an upper bound | not to draw it when houses hide the water. Not designed, needs a test whether water is visible | none | step 2; cheap to add to step 1 |
| 4 | **Merged pieces that are never kept** (OT3-2645, `osg_wgpu_bridge.cpp`) | not known, perhaps 0 | 0.3 to 1 | high: counted and computed, 1.5. Mid: guess. Low has no far merged pieces | about 20 lines, landed for the next bake (`5d7a666c6`, finding 1422) | none | steps 1 and 2 |
| 5 | **Old GL buffers** (OT3-1505, `IncrementalCompileOperation.cpp`) | 0.4 | 0.4 | measured on high; grows with what is loaded, not with the tier | a few lines in OSG, draft ready; **OSG and the builder image must be rebuilt** | none | step 3 |
| 6 | **Bones that carry nothing** (OT3-2646, `Skeleton::traverse`), see below | 0.1 to 0.3 | 0.3 to 0.5 | computed for high (0.4 to 0.7), guess for the others | **written 24 December**, in no build yet, `?barebones=0` compares | none | step 3 |
| 7 | **Mechanics** | up to 1 | up to 1 | measured on high; depends on people, not on the tier | nothing known | high | **stays** |
| 8 | **Animations and nodes** | 0.4 to 0.7 | 0.7 | measured on high | nothing cheap | some | mostly step 3 |

**What I would do.** Row 4 has landed. After the release: measure row 1 first. Rows 5 and 6 only if step 3 of the rebuild is more than two months away; each is a day with its proof.

**Balmora and Vivec.** Balmora has the river, so row 3 counts there, but **not clearly more people than Seyda Neen** (pass 332 counted 22 near the street against 17). Vivec has the most merged stone: rows 2 and 4. Live, high tier on integrated graphics: Vivec 37 ms a frame, 36 of them on the main thread, Balmora 17, Seyda Neen 21 (hotfix 13).
**Nobody has a figure for low in Vivec.** Low as a whole: about 480 draws a frame around Balmora; low in Seyda Neen takes 24 to 33 ms.

## Row 6: bones that carry nothing

A body's skeleton is walked by every camera that sees it. OSG skips what is outside the view by its bounding ball, but **a node with nothing to draw below it has no ball and is never skipped**: each finger costs a matrix product and an inverse, per camera.

- Measured: skeletons take 1.65 to 2.67 ms of the cull on high. 1.33 to 2.06 of that is the bones themselves, only 0.15 to 0.35 what hangs on them.
- Counted in the retail files, nodes that carry nothing: a person 19 to 25 of about 60; beast folk 28 of 68; guar 69 of 69; nix-hound 70 of 70; cliff racer 55 of 55. The skin does not hang on the bones, so a creature's whole walk is for nothing.
- **Trap:** particle emitters and lamps work during this walk and have no ball either. They must not be skipped.

**Written 24 December 2026 (OT3-2646), in no build yet, gain not measured.** `NifOsg::MatrixTransform::accept`: a camera passes by a bone below which there is nothing but plain bones and plain groups. `?barebones=0` walks them as before, to compare. Why the picture is the same:

- **Things attached later** (weapon, shield, torch, light, arrow, spell glow, soul effect): the answer is found together with the ball, and OSG throws that away up to the root when anything is attached or taken off at any depth. So it is right in the frame in which the thing appears.
- **Things a script or an animation shows or hides:** what is hidden still counts as something, so its bones are walked as before.
- **Emitters, updaters, lamps, switches, and any node of a kind not known here** count as something.
- **Shadows and the water picture** use the same walk; the walk that measures the sun map's box looks for drawables only and leaves the same bones out.
- **The first-person arms** are walked like any body, by the same rule; their own angle of view hangs on the root above.
- **The mouse, searches by name, animation and the simulator** are other walks and see all bones as before. The skin takes its bones from their matrices, not from the camera.
- **The balls still move:** they are found as before; only the walk is left out.

## How to read the next build

It is the first that prints these, in the page's telemetry:

- `phases=`: the frame by part. `lua` answers row 1, `mech` row 7, `upd` row 8, `rend` rows 2 to 6 together.
- `long=`: the same for the longest frames. Finding 712 should show there, not in the median.
- Take a view 20 s or more after its load, and compare with the same view on a build of its own time. None of these lines is on the live site yet.

- Do not use `?perfstats=1`'s `phase.lua`: it is read too early (OT3-2653).
- The run that profiles Balmora and Vivec on every tier: [`perf-profile-balmora-vivec-run.md`](perf-profile-balmora-vivec-run.md).

**If `lua` is above 4 ms on this laptop, the count in [`perf-lua-frame-by-part.md`](perf-lua-frame-by-part.md) is wrong somewhere: take a capture first.**
