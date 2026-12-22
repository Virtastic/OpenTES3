# Can step 1 of the WebGPU rebuild pass its own gate on low and mid?

> **In short (computed, pass 330): low probably, mid is a coin toss.** Net saving at the Balmora street: **low about 34% (28 to 41), mid about 24% (19 to 30)**. The gate asks for 25% on both. Letting the new path also draw its solids **into the water's second picture** would bring mid to about 34%.

OT3-1065, notes only, 2026-12-22. The gate is `docs/webgpu-engine/GATE-STEP1.md` on `ot3-fan-wgen`: cull + draw of the main thread, Balmora street, low **and** mid, median at least 25% lower, no pair under 15%.
High is only reported. Pass 329 computed high alone, 27 to 29%. **That figure was too high:** it divided by a frame of 1,762 draws from 1 December, and that frame is Seyda Neen, not Balmora (pass 331: the position in the profile).

## What is known

| | low | mid | high | how known |
|---|---|---|---|---|
| solid merged parts in the main view, **street** | **320** | **369** | **535** | computed: part cull's model (`cullmodel.mjs`) stood at s992's street pose. Turned by 20 degrees either way: 300 to 304, 345 to 350, 512 to 529 |
| the same, median of 16 views from where people stand | 221 | 255 | 431 | computed, `cull.md` |
| merged parts drawn **again** for the picture under the water | 119 | 132 | 194 | computed, the same model; an upper bound (boxes) |
| merged parts near enough for the sun's maps | 0 (low casts none) | 154 in view, 217 all round, for each of two maps | 190, 254 | computed |
| draws of a whole frame | **480** median, 594 at the 90th percentile | nobody plays mid | 1,477 to 1,762 (1 December); **2,115 to 2,556** outdoors in one test of `fa9f1157` | low: live, hotfix 13, 93 windows of 5 s in and around Balmora. High: harness logs |

Low fits: 328 parts + 119 for the water + about 150 for people, ground, sky and interface is about 600, the live 90th percentile.

## The sum

Saved per claimed draw: 4 to 6 µs of recording (these are mostly *kept* draws, cheaper than the average) and 2.4 to 4.2 µs of cull (the lower end is after finding 1320). Every other draw: 6.5 to 10.5 µs.
Plus 0 to 1.2 ms that do not depend on draws. The new path itself is assumed to cost 0.2 to 0.6 ms; **nobody has measured that**. Then 200,000 random picks within these ranges:

| | other draws | cull + draw today | saved | **net share**, 10th / 50th / 90th percentile | picks at 25% or more |
|---|---|---|---|---|---|
| **low** | 280 to 430 | 5 to 7 ms | 2.1 to 2.8 ms | **28 / 34 / 41%** | 97% |
| **mid** | 560 to 1,040 | 8 to 12 ms | 2.4 to 3.2 ms | **19 / 24 / 30%** | 41% |
| high (reported only) | 1,230 to 1,900 | 15 to 21 ms | 3.5 to 4.7 ms | 17 / 21 / 26% | 13% |
| mid, the water's second picture claimed too | 440 to 910 | as mid | 3.3 to 4.3 ms | 27 / 34 / 42% | 96% |

**The last column is not a chance of passing.** It says how much of my own range lies above the line.

**How sure.** Low against mid: fairly sure, since mid has two sun maps full of buildings and low has none. The absolute numbers: weak. Weakest are mid's other draws (no mid frame was ever counted outdoors) and the new path's own cost.
From a middling view (221 and 255 parts) both fall: low 28%, mid 19%. So the choice of view helps the gate; say so when the result is read.

## The one measurement that settles it

**s2581 with `S2581_SIDES=off,off,ceiling,count`, at `MEASURE_TIER=mid` first, then `low`,** on an idle machine, about an hour each (a guess).
`count` gives the claimed share of the draws, `ceiling` the milliseconds. If mid's ceiling is under 30%, the new path's own cost eats the margin.

**It needs a build of `ot3-fan-wgen`.** The counting (`?wgcount=1`) and the hiding (`omw_debug_hide_mask`, both `edc5b8de2`, OT3-2583) are not in the Christmas build (checked in its tree). On that build only the looser ceiling runs
(`off,off,ceiling`, the whole world hidden): it can say no, not yes.
The engine counts the water's pass by itself, but `stepOneShare` in `wgen-bench.mjs` prints only the main view and the sun's maps; the water is in the total alone. A line for it is a few minutes' work and belongs in before the run.

## What I would do

1. Bake `ot3-fan-wgen` after the release and run mid's count **before** more of step 1 is written. The plan asks for it ("counted first").
2. If mid comes out under 30%: widen the scope, not the rule. **The water's second picture is the cheapest addition:** the same solids, the same view, only cut at the surface.
   The sun's maps would give more (mid about 44% with 250 of them claimed) but touch how the maps are fitted.
3. The plan's cost table should not use 1,762 draws for high any more: with 24,576 units of view it is more than 2,000 in the one outdoor log there is.
