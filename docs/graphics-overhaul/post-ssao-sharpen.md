# Post-processing: ambient occlusion and sharpening

Area: post-processing. Tickets: OT3-962 (opaque depth on WebGL2), OT3-252 (WG10). Priority:
**P2** (depth-only SSAO at half resolution, high tier), **P2** (CAS sharpening, cheap, pairs with
AA and render scale).

## Current state

- **No AO.** Upstream OpenMW ships no SSAO technique; community packs (zesterer's, MOMW's
  post-processing pack) provide one, and MGE XE's SSAO is a large part of the "modded Morrowind"
  look players remember (see `upstream-openmw-community.md`).
- **No pass normals on the web.** `PostProcessor` nulls `glDisablei` on WebGL2 (the indexed-blend
  "black square smoke" bug), so `mNormalsSupported` stays false and every scene shader is built with
  `disableNormals=1`; WebGPU follows (`docs/WEBGPU.md` WG10 "Normals: not available, and why").
  Community SSAO shaders that read `omw_GetNormals` would see a neutral normal.
- **Depth is available:** the opaque-depth copy runs on the web since OT3-962
  (`WASM_ADAPTATIONS.md` "Odds and ends"), and post's `omw_SamplerDepth` is the scene's
  `Tex_Depth` on both renderers. Depth samples `NEAREST` on the web (GLES 3.0 leaves a LINEAR depth
  texture incomplete).
- **No sharpening.** Textures are 256 px and the land one cell out is a 512-texel composite map
  (OT3-955), so the image is soft; `internal render scale` < 1 (the Options resolution tiers) makes
  it softer.

## Improvement 1 (P2): depth-only SSAO

A GTAO- or HBAO-style pass that reconstructs view-space normals from the depth buffer
(cross product of depth derivatives, or the 3-tap "best of left/right" reconstruction to avoid
edge halos), at **half resolution**, 8-12 samples, with a depth-aware 2-pass blur and an upsample:
- Applied only to the ambient term ideally; in a pure post chain it multiplies the final colour, so
  keep it weak (strength 0.3-0.5) and fade it out with distance (fog) and in the sky.
- Interiors gain the most (corners, furniture on floors, Dwemer ruins); exteriors gain contact
  shadows under rocks and at wall bases beyond the 15 m shadow reach.
- Write it as `ssao.omwfx` in the chain before `adjustments`, GLSL ES 3.00 and WG5-bakeable.

**Cost:** 4-6 days (shader, half-res targets in the omwfx framework (it supports render targets
with a size ratio), blur, s990 look A/B, s1013/s1012 for the depth paths on both renderers).
Frame time: GPU ~1.5-3 ms at 1080p half-res on an iGPU, ~0.5 ms on a dGPU; high tier only.
Memory: two half-res `r16f` targets (~2 MB at 1080p; corrected 2026-12-01: omwfx has no `r8` format,
`components/fx/parseconstants.hpp:51-68`, and an unsized `red` is not a WebGL2 render format). **Risk:** browser: GPU-bound clients (high-DPI
laptops) lose frames; halos at depth edges if done badly. Look: AO darkens; keep it subtle to stay
Morrowind. Multiplayer: none. **Needs:** engine rebake (omwfx baked into `openmw.data`), WG5 bake.
**Licence:** write our own, or port a permissively licensed one (check each community shader's
licence first; see `upstream-openmw-community.md`).

## Improvement 2 (P2): contrast-adaptive sharpening

AMD FidelityFX CAS (MIT licence) as the last pass, after AA: one full-screen pass, 5-9 taps, ~0.2 ms
at 1080p. It counters the FXAA/SMAA softening (`post-antialiasing.md`) and makes an
`internal render scale` of 0.75-0.85 look close to native, which is a frame-time lever for
GPU-bound clients. Strength 0.3-0.5. **Cost:** 1 day + A/B. **Needs:** engine rebake.

## Improvement 3 (P3): pass normals on WebGL2

Re-enabling the normals MRT would let community SSAO/screen-space effects run unmodified. It needs
the transparent bin's `ColorMaski(1, ...)`/`Disablei(GL_BLEND, 1)` decorations to be emitted only
when a technique really attaches the normals target (`shadervisitor.cpp`, `scenemanager.cpp`), and a
second WG5 corpus with `disableNormals=0` for WebGPU. 1-2 weeks; only if a normals-based effect is
wanted that depth reconstruction cannot do.

## How-to

Both techniques are new `.omwfx` files. Each must exist **twice**, byte-identical except for the
header:
- `openmw/files/data/shaders/<name>.omwfx`
- `fsroot/resources/vfs/shaders/<name>.omwfx`

`server/test/webgpu-wgsl.test.ts` "OT3-248 ... match openmw/files" checks this. The A/B switch
already exists (`?ppchain=<csv>`, `play/index.html:3268-3280`), so neither technique needs a new
page key until it ships.

### H1 (P2) `ssao.omwfx`, high tier

1. **Render targets.** Copy `bloomlinear.omwfx`'s pattern (`:98-129`): `RT_AO` and `RT_AOBlur`,
   with `width_ratio = 0.5; height_ratio = 0.5; internal_format = r16f; source_type = half_float; source_format = red; mipmaps = false; min_filter = linear; mag_filter = linear;`.
   `r16f` is renderable because the page enables `EXT_color_buffer_float` (`index.html:476`), and
   WebGPU maps it to R16Float (`scene_logic.cpp:953`).
2. **Passes**, in the order `ao, blurh, blurv, final`:
   - `ao(target=RT_AO)`:
     - view position from `omw_GetLinearDepth` and `omw.invProjectionMatrix` (`components/fx/pass.cpp:144-230`);
     - the normal from depth (best of left/right, best of up/down);
     - 8 hemisphere taps within `uRadius`, with a range check.
   - `blurh(target=RT_AOBlur)` and `blurv(target=RT_AO)`: 5 taps, weighted by depth difference.
   - `final(rt1=RT_AO)`: `omw_GetLastShader * mix(1.0, ao, uStrength * (1.0 - smoothstep(uFadeStart, uFadeEnd, linDepth)))`,
     with the sky skipped (`linDepth > omw.far*0.999`, as bloomlinear does at `:139`).
   - Depth is sampled `NEAREST` on the web (GLES 3.0), so reconstruct from texel centres.
3. **Uniforms.** `uniform_float uStrength { default = 0.4; min = 0.0; max = 1.0; }`, `uRadius` (64
   units), `uFadeStart` (2048) and `uFadeEnd` (6144), all `static = false` so the Options post
   panel can tune them.
4. **Names.** No GLSL ES 3.00 reserved word as an identifier (`sample`, `input`, `output`,
   `filter`, ...). `server/test/omwfxreserved.test.ts` fails the build on one (this was OT3-918).
5. **Default per tier.** In `play/index.html:3279`, replace the default `'adjustments'` with
   `(__tier === 'high' ? 'ssao,adjustments' : 'adjustments')`. `?ppchain=` still overrides, and a
   player's saved chain wins.
6. **WebGPU mirror.**
   - Run `bash wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs`.
     `permutations.mjs:462` picks up every `.omwfx` in `fsroot/resources/vfs/shaders`, and the
     bake's coverage step fails if a shipped pass is not compiled.
   - Then run `ci/capped.sh 4 -- npx tsx --test test/webgpu-wgsl.test.ts test/omwfxreserved.test.ts`.
     The relevant tests are "omwfxPasses: every pass each shipped technique lists is found" (`:103`)
     and "the omwfx passes re-assembled ... cover every shipped pass" (`:426`).
7. **Harness**, after an engine rebake (and `OMW_WEBGPU=1` for the WebGPU half):
   - s990: add a `TICKETS` entry with views `street`, `ground`, `shore` and `hill-coast`, variants
     `high-base` and `high-ssao` (`{ ppchain: 'ssao,adjustments' }`, `asserts: ['shaders']`).
     `SWITCH_FORM` already accepts a technique list.
   - s1280 interiors: `DRAWUP_PLACES=balmora-mages,arkngthand,vivec-waistworks DRAWUP_QUERY=&ppchain=ssao,adjustments`
     against base (needs `DRAWUP_QUERY` from `lighting-dark-to-light-s1280.md` H1). Half-res AO
     must not add `flip` or `pop` findings on the turns.
   - s989 `MEASURE_TIER=high MEASURE_AB_QUERY="&ppchain=ssao,adjustments"`, both renderers, for
     frame p50/p95 and the GPU busy share.
   - s1012 (depth) and s1013 (soft particles) on WebGPU, so the depth path still holds.
8. **Pass:**
   - no shader or technique error on either renderer;
   - frame p50 up by 1 ms or less on the Arc at 1280x720 high, and WebGPU parity ssim >= 0.80;
   - no light or dark halo at depth edges in the `-diff.png` (by eye);
   - sky rows unchanged;
   - interiors visibly darker in corners only.
9. **Cost per tier.**
   - high: GPU about 0.5 ms on a dGPU and 1.5-3 ms on an iGPU at 1080p; memory 2 x half-res `r16f`
     (about 2 MB at 1080p); download about 5 KB in `openmw.data`.
   - mid and low: off.
   - It needs an engine rebake (`openmw.data`) and the WG5 bake; no peer rebuild.

### H2 (P2) `cas.omwfx`, every tier where the render scale is below 1

1. One pass, `main`, at full resolution, last in the chain (after AA once `post-antialiasing.md`
   lands). It is AMD FidelityFX CAS (MIT): 5-tap min/max, an adaptive weight, `uniform_float uSharpness { default = 0.4; }`.
   Keep the MIT notice in the file header and in `THIRD-PARTY-LICENSES.md`.
2. Check the reserved words, then run the WG5 bake and the tests as in H1 step 6.
3. **Default.** `adjustments,cas` where the player runs `internal render scale` below 1, set with
   `?rs=` (`index.html:3019`) or the Options resolution tier. Otherwise it is opt-in on high.
4. **Harness.**
   - s990: a `TICKETS` entry with views `grazing`, `hill-isles` and `street`, variants `high-base`
     and `high-cas` (`{ ppchain: 'adjustments,cas' }`).
   - s989 `MEASURE_AB_QUERY="&rs=0.75&ppchain=adjustments,cas"` against `"&rs=1"` on mid.
5. **Pass:**
   - at `rs=0.75` with CAS, ssim against native `rs=1` is higher than at `rs=0.75` without it;
   - no ringing on high-contrast edges (the sky line);
   - frame p50 up by 0.3 ms or less.
6. **Cost:** about 0.2 ms at 1080p on any tier and no memory. With `rs=0.75` it saves about 40% of
   the fill on GPU-bound clients. It needs an engine rebake and a WG5 bake.

### H3 (P3) Pass normals on WebGL2

Only if a normals-based effect is wanted:
- In `apps/openmw/mwrender/postprocessor.cpp:227-229` (the guard that `?forcemrt` /
  `OMW_FORCE_NORMALS_RT` skips), enable normals only when a technique in the chain asks for them.
- In `shadervisitor.cpp` and `scenemanager.cpp`, emit the transparent bin's
  `ColorMaski(1, ...)`/`Disablei(GL_BLEND, 1)` decorations only then.
- WebGPU: add a second permutation set with `normals: true` (`permutations.mjs` `fxDefines`) and
  update the `OT3-252 ... normals rule` test (`webgpu-wgsl.test.ts:456`).
- Test: `?forcemrt` reproduces the old black-smoke bug, so run s990 at a smoky view and check that
  no smoke particle turns opaque black.
- Cost: 1-2 weeks and one more RGBA8 full-res target (about 8 MB at 1080p). It needs an engine
  rebake and a WG5 bake.
