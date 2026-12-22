# Grass takes the ground's colour: land vertex colour per groundcover instance (pass 319)

> **Rebuild (pass 328): obsolete, step 3.** The new grass takes the ground's colour from its plant map (`grass-made-on-the-gpu.md`). `?grass=1` stays off until then.

Area: groundcover / looks. Notes only (OT3-1065). Looks-gap item 2 (`looks-gap-vs-modded.md`). Head read: `d7d299633`.
Multiplayer impact: none (client-local; the land data and the procedural seed are the same for every player).

## What we have now

- `groundcover.cpp` InstancingVisitor builds two per-instance arrays: `aOffset` (location 6: chunk-relative position + scale)
  and `aRotation` (7), divisor 1 on the chunk StateSet. Nothing about the ground under the instance.
- The terrain multiplies its albedo by the land's vertex colour (ESM LAND VCLR, the baked shade; `esmterrain/storage.cpp`,
  `archive/terrain-vertex-colour-baked-shade.md`). Grass does not, so on shaded or dark ground (Bitter Coast, the edge of the
  Ashlands, hill shadows painted into VCLR) it is uniformly bright: the "pasted on" look.

## The draft: `~/opentes3-work/gfx-diffs-combined/r6-grass-tint.diff`

Stacked after `hf16-stack-r2` -> r5-50 -> r5-51 -> r5-52 -> `r6-sea-wind.diff`. 12 files:

| file | change |
|---|---|
| `groundcover.hpp/.cpp` | `GroundcoverEntry::mTint` (white by default); `applyLandTint()` after `collectInstances`: one `getLand` per cell (cached per chunk build), bilinear VCLR between the 4 nearest land vertices (storage.cpp layout), ESM4/no-VCLR cells stay white; InstancingVisitor adds a Vec4Array `aTint` at **location 5** and `setUserValue("groundcoverTint", true)`; divisor + bind location only when on |
| `renderingmanager.cpp` | passes the terrain storage as `tintTerrain` when `[Groundcover] web ground tint`; global define `groundcoverTint = 0` (like `simpleLighting`: every other program keeps its key) |
| `shadervisitor.cpp` | `groundcoverTint=1` in the local define map when the node carries the user value |
| `groundcover.vert/.frag` (both trees) | `#if @groundcoverTint`: `attribute vec4 aTint` -> `passTint` -> `gl_FragData[0].rgb *= passTint` after the alpha test, before lighting (same order as terrain) |
| settings (`groundcover.hpp` category, `settings-default.cfg`) | `[Groundcover] web ground tint = true` (read at startup) |
| `wasm-build/webgpu/permutations.mjs` | `GLOBAL_DEFINES.groundcoverTint = '0'` and **one new program**: `groundcover grass (ground tint)` = plain alpha-tested grass + `groundcoverTint: '1'` |
| `wasm-build/webgpu/wgsl-prep.mjs` | `GENERIC_ATTRIBUTES.aTint = 5` (without it the translate fails: "vertex input aTint has no location") |

Why location 5: in the WebGPU input table 8..15 are `osg_MultiTexCoord0..7` (8 would collide with the grass UV); in OSG's
default compact aliasing 5 is texcoord 2 (fog coord when not compact), which groundcover never reads. The WebGPU bridge already
fetches any generic attribute with a divisor per instance (`attribDivisor`, `PerInstanceBuffer`), so no C++ change there.

## The new WebGPU key

One new program: `compatibility/groundcover.{vert,frag}|...|alphaFunc=518|diffuseMap=1|...|groundcoverTint=1|...` (the same
define set as the existing `groundcover grass` key plus `groundcoverTint=1`). It is what vanilla groundcover plugins and the
round 4 procedural grass draw. Caveat: with the setting on, **all** instanced grass gets the define, so a grass mesh with a2c,
a normal map or no alpha test would need its tinted twin (captured-key route, `wgsl/captured-keys.txt`); none of the vanilla
flora meshes the procedural grass uses is one of those. Add the key to the key checker list (W1, `webgpu-plan-after-hf15.md`).

## Cost and risk

- 16 bytes per instance (one Vec4), one VCLR lookup per instance at chunk build (the land is already cached by the terrain);
  one varying + one multiply per fragment. No texture, no download, no asset, no licence.
- Risk: VCLR in some plugin cells is near black at cell seams (rare); clamp is not needed for vanilla. Grass on bright sand
  stays white (VCLR white). Tone: full multiply, exactly as terrain; if it reads too dark, `mix(1, tint, 0.8)` is the knob.

## Checks (scratch copies only, pass 319)

- `git apply --check` + apply in order on a `git archive d7d299633`: hf16-stack-r2, r5-50, r5-51, r5-52, r6-sea-wind, r6-grass-tint all ok.
- syn-hooks (`SYN_CLANG=1 SYN_EXTRA_MODES="-D__EMSCRIPTEN__"`) on groundcover.cpp, renderingmanager.cpp, shadervisitor.cpp: 18/18 ok.
- `r3-perm-check.mjs` (r6-sea-wind top vs r6-grass-tint top): keys 211 -> 213 = **exactly the one new program** (its vert and
  frag stage keys, both groundcoverTint=1), 0 keys gone, 0 failed; scene sources 840 -> 850 (all groundcover; the `#if 0` text
  changes the other groundcover hashes, not their keys). 12 new sources through the bake's translate: 12/12 ok, 0 fxc hits.
- Server via `ci/capped.sh`: proceduralgroundcover, webgfxsettings, shadingpop, webgpu-build, webgpu-wgsl: 74/75; the one
  failure (`webgfxsettings`: "composite-map A/B knobs write nothing by default") fails identically on the r6-sea-wind top
  without this diff (pre-existing in the hf16 stack, not this change).

## Proof when applied

After the rebake: s1280 groundcover poses plus a Bitter Coast and an Ascadian Isles hill-shadow frame, setting on vs off, on
WebGL2 and WebGPU (no `[gpu] wgsl miss` for groundcover in telemetry). Priority: **P2 look** (DECISIONS-PENDING row 62).
