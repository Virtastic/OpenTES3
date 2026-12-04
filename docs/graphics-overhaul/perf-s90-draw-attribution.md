# s90's +64 draws: attribute by category before a bisect bake (OT3-1065, pass 42)

**Priority: P2** (DA1, DA2). Measurement, follows OT3-1450 (s90 Balmora: `glDraw` 253 at `88b3e8a1`, 317-318 since
`0b1ef2a7`..`2cdbf4ea`, deterministic on one idle lane). Notes only, from the ticket and its comment of 2026-12-02;
no run.

## What is known

- No `[Models]` switch explains it (atlas, merge, repair, fix alpha, cleanup: 317-318 each). `?postaa=0` 317,
  `?pp=0` 315: the post chain is about 3 of the 318, so the +64 is scene geometry.
- s992's interior black holes did not reproduce on an idle lane: likely streaming under load, not a draw bug.
- Suspects without a switch: `1b7203220` (Bitter Coast cards), `3b4c07aea` (fixes list), OT3-1063 releases 6-8 that
  add actors or objects (findings 048/049), `432c23bb8` (edge-AA parses).

## Proposals

- **DA1 (P2): a per-category draw counter** in the GL stats hook (OT3-1074's `draws=`), split by the drawable's
  node mask or the nearest named parent: terrain, statics (paged/active), actors, effects/particles, water, sky,
  shadow pass, post. One s90 run on the old and new image then says which category grew by 64, without a bisect
  bake. It is OT3-1105/OT3-1108's hook generalised; test hooks only (`TEST_HOOKS=1`), engine rebake.
- **DA2 (P2): until DA1 exists, the cheapest split is the shadow pass.** `?shadowmaps=1` against the default 2 on both
  images (check first that the switch reaches settings.cfg, as the ticket's comment did for `[Models]`): shadow casters are drawn once per cascade, so +32 visible objects show up as +64
  draws with 2 cascades. If the difference shrinks by about half with one cascade, the cause is new casters (cards, refiled
  actors), not new visible meshes. Harness only, no rebake.

Cost of +64 draws on low-end machines: about 0.3-0.6 ms of CPU per frame on WebGL2 at today's measured cost per
draw (archived `perf-cpu-draw-calls.md`); small, but it is 25% and it compounds with OT3-1114/OT3-1125.

## Pass 122 (2026-12-04): the commit is b342a04af (OT3-1048), from the logs, no run

**s90 history** (`~/opentes3-work/logs/*.log`, line `s90-perf-budget.mjs] measured (gated)`, WebGL2, Arc A750, `?nomw&start=Village`):
243-251 draws / glTotal 1830-1893 from 2026-11-18 to 2026-11-28, **253 / 1898 on 0ed264dd and 88b3e8a1** (11-30), then
**317 / 2080 on 2cdbf4ea**, 318 / 2083 on 91d737a5, 317 / 2080 on bada13b8. The ticket puts 0b1ef2a7 on the high side too,
so the step is inside **88b3e8a1..0b1ef2a7**, not 0b1ef2a7..2cdbf4ea: that clears the ticket's later suspects
(0c9b9989c atlas, 1f7676196 repair, 1b7203220 BC trees, 32744b399, 2167297cd, 6ee20c692; also 432c23bb8, which is not
in 0b1ef2a7). It agrees with `?atlas`/`?meshmerge`/`?meshalpha` all leaving 317-318.

**Engine/page commits in 88b3e8a1..0b1ef2a7 that can add draws:**
- **b342a04af (OT3-1048): two shadow cascades on mid and high**, and the far shadow distance from 1024 to 4096 on high
  (768 to 3072 on mid; `play/index.html` TIER). Before it, one map covered casters to 1024 units; now cascade 0 covers
  0-1024 and cascade 1 1024-4096, so every caster within 1024 is drawn twice and casters out to 4096 are drawn once
  more. In a village street that is tens of draws: the +64 (+340 GL calls, about 5 per draw: bind, uniforms, draw)
  fits the shadow pass, not new visible meshes, and matches DA2's guess and `?pp=0` (scene geometry, not post).
- 04a6549b1 (edge AA): a post pass, a handful of draws, inside the `?postaa=0` 1-3.
- a2309b688 (terrain layers four to a pass): removes draws, not adds.
- 424ce71c9/ddefbcb03/359b6f5a1/980a6a6b0/9058ab79b (atlas sampling, mips, remaps, light cut, 32 lights): no draw count.
- The rest of the range is gameplay/Lua/peer.

**Decision proposed (DA3): the new baseline is correct; this is the intended cost of OT3-1048's shadow reach** (14.6 m
-> ~58 m on high), which the maintainer wanted and which removed the 2026-07 cascade swim. It is not a bug.
- Confirm with one harness A/B on today's images, no rebake: s90 with `?shadowmaps=1&shadowdist=1024` (the old high
  setting; both page overrides exist since b342a04af). Expect ~253 draws / ~1900 glTotal. If it stays at ~317, this
  attribution is wrong and DA1 is next.
- Then rebaseline s90 (`OMW_PERF_REBASELINE=1`, commit saying "OT3-1048 two cascades, +64 shadow-pass draws, intended").
  The checked-in baseline (232/1742) is older still than 253 and fails anyway.
- Cost: ~0.3-0.6 ms CPU per frame on WebGL2 at the measured cost per draw. If it hurts on low-end machines, the lever
  is caster culling in cascade 1 (skip small casters past 1024: `minimum shadow caster size` per cascade, or no
  actors/flora in the far cascade), a separate P3 note, not a revert. Low tier (1 map, 512) is unaffected.

## Pass 123 (2026-12-04): DA3 ready to run (batch item 41) and the rebaseline drafted, no run

**The confirmation run is batch item 41** (`~/opentes3-work/gfx-batch.sh`, reader `gfx-batch-read.mjs 41`). Two s90 runs
on the same, newest images (after the hotfix 9 proof), one lane, no retry:
- `41base`: s90 as is. Expect ~317 draws / ~2080 glTotal. It FAILs against the checked-in 232/1742; that is expected.
- `41`: s90 with `S90_QUERY=&shadowmaps=1&shadowdist=1024` (the pre-b342a04af high setting). Expect ~253 / ~1900.

```
git -C <pinned wt> apply <repo>/docs/graphics-overhaul/drafts/s90-query-knob.diff     # harness only, no rebake
GFX_SWEEP_WT=<pinned wt> GFX_ENGINE_TAG=<newest engine> GFX_PEER_TAG=<newest peer> \
  bash ~/opentes3-work/gfx-batch.sh 41base 41                                         # ~2 x 6 min
node ~/opentes3-work/gfx-batch-read.mjs 41
```

**Why a knob is needed:** s90 launches its client with a fixed query (`&perfstats=1&glcount=1&resetcfg=1`), so no page
switch can reach it today. `drafts/s90-query-knob.diff` adds `S90_QUERY` (run-harness.sh already forwards every
`S<id>_*` since OT3-978), logs `S90_QUERY: ...`, and never writes the baseline while it is set (a variant run must not
become the baseline even with `OMW_PERF_REBASELINE`). The batch refuses item 41 on a worktree without it. It is a
harness change and can be committed to OpenTES3 as is (`CL (OT3-1450): ...`) once the run has used it.

**Reader verdicts** (fixture-checked in pass 123): **CONFIRMED** when the switch run is <= 270 draws and at least 48 below
the base; **REJECTED** when the switch moves it by < 16 (then DA1); **PARTIAL** otherwise (then DA1, no rebaseline);
**INVALID** when the switch run did not log the query (knob not applied).

**Found on the way: `OMW_PERF_REBASELINE` never reaches the container.** run-harness.sh forwards a fixed list plus
`MEASURE_*`, `PLAYTEST_*`, `DRAWUP_*`, `PERF_MACHINE` and `S<id>_*`; `OMW_PERF_REBASELINE` matches none, so the
procedure the scenario prints ("re-run with OMW_PERF_REBASELINE=1") silently compares and fails again. Use
`HARNESS_DOCKER_ARGS="-e OMW_PERF_REBASELINE=1"`, or apply the baseline by hand (below). (A follow-up could rename it
`S90_REBASELINE`; not worth a ticket alone.)

**The rebaseline, only after CONFIRMED** (`drafts/s90-rebaseline-ot3-1048.diff`, apply-checked on 027f01799). It uses the
numbers logged on three heads (2cdbf4ea 317/2080, 91d737a5 318/2083, bada13b8 317/2080); if 41base differs, put 41base's
numbers in instead. `bootPostRuntimeShare` is ungated and left as it is.

```diff
--- a/wasm-build/mp-scenarios/perf-baseline.json
+++ b/wasm-build/mp-scenarios/perf-baseline.json
@@ -1,5 +1,5 @@
 {
-  "glTotal": 1742,
-  "glDraw": 232,
+  "glTotal": 2080,
+  "glDraw": 317,
   "bootPostRuntimeShare": 0.607
 }
```

Commit: `CL (OT3-1450): s90 rebaseline 232/1742 -> 317/2080 -- OT3-1048 (b342a04af) two shadow cascades and 4096 reach
draw casters twice and farther: +64 shadow-pass draws, intended. Proof: gfx-batch item 41 (one cascade at 1024 = <n>).`
With 1.10 tolerance the gate then fails above 348 draws / 2288 GL calls. Alternative by run: on the pinned worktree,
`HARNESS_DOCKER_ARGS="-e OMW_PERF_REBASELINE=1" SCENARIOS=s90 ...` rewrites the file there; copy it back (it adds a
`context` block, which is fine).
