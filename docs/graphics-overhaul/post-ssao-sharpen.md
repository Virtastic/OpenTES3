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
Memory: two half-res R8 targets (~2 MB at 1080p). **Risk:** browser: GPU-bound clients (high-DPI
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
