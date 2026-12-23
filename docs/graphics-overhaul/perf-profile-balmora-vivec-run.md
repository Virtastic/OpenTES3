# The run that profiles Balmora and Vivec on low, mid and high (pass 332)

OT3-1065, notes only, 2026-12-23. For an idle hour after the release. **Not run yet; read from the scenarios and `run-harness.sh`.**

**Why.** The rebuild's plan (`docs/webgpu-engine/PLAN.md` on `ot3-fan-wgen`, line 9) speaks of a "Balmora-like street". That view is Seyda Neen, on high. **No CPU profile of Balmora or Vivec exists on any tier**, and step 1 is judged in Balmora on low and mid.

## Before

- A build with findings 1320 to 1322 and 1422 (`5d7a666c6` on `ot3-fan-hf15scen`), or the kept draws are not what players get.
- An idle machine, one lane, no retry, and a worktree pinned to the build (`SRC=HOST_SRC=<worktree>`).

## Run B, the one that answers the question: which function takes the time

One run for each tier, about 15 minutes each (guess; its own limit is longer). **Three runs, about an hour with the copying.**

```
MEASURE_ON=1 DRAWUP_TIER=low DRAWUP_HOURS=noon \
DRAWUP_PLACES=balmora-street,vivec-canton,seyda-street \
DRAWUP_QUERY='&perfstats=1' \
HARNESS_WG_PROFILE=balmora-street-noon,vivec-canton-noon,seyda-street-noon HARNESS_WG_PROFILE_S=15 \
HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 \
SRC=<worktree> HOST_SRC=<worktree> ENGINE_TAG=<engine> PEER_TAG=<peer> \
SCENARIOS=s1280 LOG=<file> bash ci/jenkins/run-harness.sh
```

Then the same with `DRAWUP_TIER=mid` and `high`. Seyda Neen is in it to tie the new figures to the old ones.

**After each tier, before the next:** copy `harness-out/drawup/webgpu-*` **and** `play/openmw.js.symbols` away. The next run deletes the first, and without the second a profile has no function names; that is what happened to the profiles of 1 December.

**Read:**
- `PROFILE balmora-street-noon [webgpu]: main thread per frame …` in the log, and the `VIEW …` line with the draws.
- `python3 ~/opentes3-work/gfx-diffs-combined/tools-pass332/main-parts.py <copy>/webgpu-balmora-street-noon <copy>/openmw.js.symbols`: the frame by part, with Lua and its collector apart. "NOT FOUND" beside a name means the build has no such symbol: do not read that row as 0.

**Traps:**
- `HARNESS_WG_PROFILE_S=15` matters: the recording then starts 20 s or more after arrival, when the draws are settled.
- "walk: the frames did not move" may fail the scenario. The profile is still good.
- Ignore `phase.lua` (OT3-2653).
- The frame cap is off and the HUD hidden: compare these runs with each other, not with a player's frame rate.
- The view distance stands at the tier's upper limit, so low is a little dearer here than for most players.

## Run A, for the numbers: draws and time by part at ten places

s2581 (only on `ot3-fan-wgen`) stands in Balmora (four views), Seyda Neen, Vivec and the Guild of Mages. About 15 minutes for each tier (its author's guess).

```
MEASURE_ON=1 MEASURE_TIER=low S2581_SIDES=off SCENARIOS=s2581   # the rest as above
```

**Read:** `S2581 off Balmora_street cullDraw=… phases=lua:…,rend:…,mech:…`. Use `S2581_SIDES=off,off` once first: the difference between two equal sides is the noise.

## If there is only half an hour

Run B on **low** and on **mid** with `balmora-street` alone. High has the old profiles as a rough guide; low and mid have nothing, and they judge step 1.

## What the answer decides

- Cull and draw under half of the frame in Balmora on low: step 1 gives less than the plan promises, and Lua ([`perf-lua-frame-by-part.md`](perf-lua-frame-by-part.md)) and the browser's own work come first.
- The picture under the water above 1 ms on mid: add it to step 1.
- Vivec on high mostly in merged pieces: step 2 before anything else for high.
