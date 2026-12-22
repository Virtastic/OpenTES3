# s992 black holes: every texture atlas is named "atlas", so different atlases get shared (OT3-1450)

> **Rebuild (pass 328): obsolete, step 2.** Texture arrays do what the atlas is for. The atlas should not be built for groups on the new path.

Pass 121, 2026-12-04. Research by code read, the retail data and the existing s992 screenshots; no run. Priority
**P1** (a visible regression against 88b3e8a1 on both renderers, live since the atlas started building on retail).
**Merged (pass 122):** the coordinator applied it to OpenTES3 as `281a3556c` (OT3-1450, a bug fix, rides hotfix 10; proof s992 on both renderers, then s1283, after the rebake). Was ready patch: `~/opentes3-work/gfx-diffs-combined/renderer-atlas-shared-state-black.diff` (sha256 `a6a135bbf2a2`),
`git apply --check` clean on OpenTES3 c15bc2b0f alone and on top of the six approval patches.

## What s992 saw
hbada13b8 sweep (`sweep-bada13b8/wasm-build/harness-out/webgpu-walk/`), webgl2 and webgpu alike: `interior` 6.3%,
`interior-watch` 5.4%, `seyda-street`/`region-watch` 0.6%, `region-south` 0.5% pure black above the HUD (OT3-811
check). In Caius Cosades' house the plaster wall panels between the timber posts are solid black; on 88b3e8a1
(`~/opentes3-work/logs/s992early-88b3e8a1-evidence/webgpu-walk/webgl2-interior.png`) they are plaster. The frames,
tapestry, table and candles still draw: the geometry is there, its texture reads black.

## What is in the view
The cell (Morrowind.esm) places `in_hlaalu_room_corner` and `in_hlaalu_room_door2`. Both are one root with 8 sibling
shapes, one material, one DXT1 texture each. In `room_corner`, the shapes whose UVs stay inside [0,1] are
`tx_hlaalu_wall2_01` (256x256, the plaster panel), `topedge_01` (256x64), `sideedge_01` (256x32) and
`wood_weathered_rings_01` (64x64): exactly an atlas bucket since 0c9b9989c (OT3-1069) let the atlas build on retail
chains. Before 0c9b9989c the atlas built nothing on retail, which is why 0b1ef2a7/88b3e8a1 are clean and the black
appears from 4f0d0d2f on.

Ruled out: the OT3-1131 mesh repair (its JS twin `repairPlan` returns no change for either room mesh or the
tapestry), the OT3-964/1131 alpha fixes (no entry for these meshes), MSAA/A2C (s992 runs no AA).

## The cause
`buildDxtAtlas` names every atlas image `"atlas"` (textureatlas.cpp:690). `getTemplate` runs the atlas before the
optimizer, whose SHARE_DUPLICATE_STATE goes through OpenMW's `osgDB::SharedStateManager`; that keeps one global set of
textures ordered by `StateAttribute::compare`. `Texture2D::compare` falls through to `osg::Image::compare`
(osg/src/osg/Image.cpp:273), which only compares data pointers when a file name is **empty**. With a name it compares
size, formats, packing, the mip offsets and the modified count, and then the name, and calls the images equal without
reading the data. Two atlases of the same layout from different meshes (512x512 DXT1 with tiles of the same sizes is
common: every Hlaalu room piece has the same texture set) are therefore "duplicates": the second mesh's state set gets
the first mesh's atlas texture. Its UVs, remapped to its own tile rects, now read another mesh's atlas: a different
tile (wrong texture) or an unused, zero-filled area. A zero DXT1 block decodes to black (c0 = c1 = 0), so the panels
draw pure black. It happens in the scene graph, so both renderers show it, interiors and exteriors (exterior building
pieces atlas the same way), and it depends on load order, not on the renderer.

## The fix (diff in the file named above)
Give each atlas a unique name (`"atlas#<serial>"`, process-wide atomic counter). Different atlases then never compare
equal; the shader visitor's namesake normal-map lookup still misses as it did for `"atlas"`. A gtest
(`twoAtlasesOfOneLayoutNeverCompareEqual`) builds two atlases of one layout from different tiles and checks that
neither the images nor their Texture2Ds compare equal; it fails on the old name. No page or shader change.

- Cost: none per frame. Memory: none (nothing that was correctly shared is lost: identical atlases from one
  template are one object already).
- Risk: low; atlas-only, behind `[Models] texture atlas` (`?atlas=0`).
- Needs: engine rebake. Proof: s992 both renderers (black share back to ~0 in `interior`, night exteriors back to
  the 88b3e8a1 0.06%), s1283 atlas A/B look pass.
- Cheap confirmation without a bake (when a slot frees): one s992 run on the current images with the page's
  `?atlas=0`; the black should vanish. Interim mitigation if the bake slips: default `texture atlas = false`.

## Not explained by this
OT3-1450's second half, s90 glDraw 253 -> 318: the atlas only removes draws, and this bug would not add any. Still
open; the ticket's other suspects (1b7203220, 32744b399 alpha blocks, 2167297cd, 6ee20c692) remain.


## Pass 122: merged
Applied as `281a3556c` on OpenTES3. The six approval patches still `git apply --check` clean in order on a fresh `git archive` of that head, and the atlas diff reverse-applies there (it is in). The s90 draw rise is a separate cause: see `perf-s90-draw-attribution.md` (pass 122).
