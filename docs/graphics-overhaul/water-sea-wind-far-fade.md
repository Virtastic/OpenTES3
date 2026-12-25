# Sea follows the weather's wind + far-sea tiling fade (round 6, rows 60-61; pass 318)

Draft of items 1 and 3 of [`looks-gap-vs-modded.md`](looks-gap-vs-modded.md), as one ready-to-apply diff:
`~/opentes3-work/gfx-diffs-combined/r6-sea-wind.diff` (11 files, +89/-15). Notes only: nothing is applied in the repo.

**Apply order:** `hf16-stack-r2.diff` -> `r5-50-lampamb.diff` -> `r5-51-lightquad-fix.diff` -> `r5-52-actorshadow-lamps.diff`
-> `r6-sea-wind.diff` (each `git apply --check` clean in that order on `d7deb66c1`).

## What we have now

- `water.frag` (both `openmw/files/shaders/compatibility/` and `fsroot/resources/shaders/compatibility/`): `BIG_WAVES`,
  `MID_WAVES`, `WAVE_CHOPPYNESS 0.05`, `WIND_SPEED 0.2`, `WIND_DIR (0.5,-0.8)` are constants. Only `rainIntensity` raises
  the mid/small waves, so a Thunderstorm, Ashstorm or Blight sea is as calm as a Clear one.
- The weather's eased wind already reaches the GPU: `SharedUniformStateUpdater::setWindSpeed(mSky->getBaseWindSpeed())`
  (renderingmanager.cpp), uniform `windSpeed`, which `groundcover.vert` reads. In WebGPU it is a **frame-block** member
  (`wasm-build/webgpu/wgsl-prep.mjs` FRAME_BLOCK `['windSpeed','float']`), so any stage that declares it gets it with no
  layout change. Fallback values: Clear 0.1, Cloudy 0.2, Foggy 0, Rain 0.3, Thunderstorm 0.5, Ashstorm 0.8, Blight 0.9,
  Snow 0.5, Blizzard 0.9 (openmw.cfg `Weather_*_Wind_Speed`). It is interpolated across weather transitions.
- The normal map repeats at `WAVE_SCALE 75` to the horizon; at high's 24576 view distance it reads as a grid on calm days.

## The diff

1. **Sea state (row 60).** `water.frag` declares `uniform float windSpeed;` (the existing frame uniform) and a new
   `uniform float waterSea;` (1 on, 0 = the old sea). At the top of `main()`:
   `seaState = waterSea * clamp((windSpeed - 0.2) / 0.6, 0, 1)` (0 for Clear/Cloudy/Foggy, 0.17 Rain, 0.5 Thunderstorm,
   1 for Ashstorm/Blight/Blizzard). Then `BIG_WAVES x (1 + 1.5 s)`, mid waves `x (1 + s)`, scroll speed `0.2 -> 0.6`,
   choppiness `0.05 -> 0.12`. `normalCoords` reads two private globals (`seaWindSpeed`, `seaChop`) instead of the
   constants, so all six octaves and the two shore-ripple fetches follow. Specular glint and r3-41 shore tint follow the
   same normal. Wind direction stays `WIND_DIR`: r3-40's sway has a clock and a strength but no direction uniform, so a
   direction is a follow-up (needs a weather wind angle; vanilla has none).
2. **Far fade (row 61).** `seaFar = waterSea * smoothstep(6000, 16000, eye distance)` (true distance, as the OT3-1042
   shadow fade, so turning in place does not move it). One more `normalMap` fetch at 1/4 of the biggest octave's scale
   and slower; the final normal is mixed toward `normalize(vec3(-far.xy * bump * 0.35, 1))` by `seaFar x 0.85`, so far
   out the reflection carries the horizon. The fetch is **unconditional**: inside a distance branch it would be
   non-uniform control flow, which WGSL rejects for implicit-derivative samples.
3. **Plumbing (the r3/r5 pattern).** `water.cpp` RainSettingsUpdater adds `waterSea` (default 0) and sets it each frame
   from `[Water] web sea state`; `settings/categories/water.hpp` + `settings-default.cfg` (default false = engine off);
   `play/index.html` writes `web sea state = true` on **every tier** (`?seastate=0|1` for one boot), `seastate` in
   `OMW_FX_EFFECTS`, `omwFxFromSettings` and the telemetry comment; `server/src/config.ts` `FX_EFFECTS`, `configcheck.ts`,
   `deploy/config.playtest.example.toml` (`[fx] off seastate` kills it for everyone, no rebake);
   `server/test/fx-killlist.test.ts` (the `?seastate=` switch) and `fx-telemetry.test.ts` (reads only its own key).

## Cost and risk

- GPU: about 6 MADs + 1 texture fetch per water pixel (every tier; < 0.05 ms est. at 1080p on mid). CPU 0. Memory 0.
- **WebGPU: 0 new pipeline keys** (uniforms only). `waterSea` joins water.frag's loose-uniform block (bytes change, not keys);
  `windSpeed` is already in the frame block.
- Risk: storm waves may look too busy at `1 + 1.5 s`; tune with `?seastate=0/1` in an Ashstorm (s-scenario weather force).
  Far fade could look too glassy at sunset glare; the 0.85 cap keeps some texture. Needs an **engine rebake**.
- Licence: none (code only, vanilla normal map).

## Checks (scratch copies only, pass 318)

- `git apply --check` + apply in order (stack above) on a `git archive d7deb66c1`: all five ok.
- syn-hooks on `water.cpp` with `SYN_CLANG=1 SYN_EXTRA_MODES="-D__EMSCRIPTEN__"`: 6/6 ok (g++ and clang; plain, test hooks, emscripten).
- `r3-perm-check.mjs` (r5 top vs r6 top): **scene key list identical, 211 keys**, 876 = 876 sources, 840 scene, 36 omwfx keys,
  0 failed. 64 new water.frag source hashes (changed bytes); the 6 picked go through the bake's own translate: all ok.
- Server: `fx-killlist`, `fx-telemetry`, `configcheck*` via `ci/capped.sh`: 58/58 pass; `tsc --noEmit` ok.

## Proof when applied

One harness scenario after the rebake: force Clear then Ashstorm at Seyda Neen's shore (WebGL2 and WebGPU), compare the
water normal variance in screenshots (storm higher), and a 24576 view-distance frame toward the open sea (no grid);
`fx=` telemetry shows `seastate`. Priority: **P1 look** (row 60), P2 (row 61, ships with 60).
