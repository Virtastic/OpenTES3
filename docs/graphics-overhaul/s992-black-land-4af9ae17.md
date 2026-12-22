# s992 "black land" on 4af9ae17 (webgl2): night speckle, not land (OT3-811)

**Status:** analysed 2026-12-04, pass 155. Priority: P2 (a harness false positive; no player-visible bug).

## What failed
Hotfix 10 proof (images 4af9ae17, log `~/opentes3-work/logs/proof-4af9ae17.out` l.3624/3899), both tries:
`region-watch: black land (OT3-811): 0.6%` and `region-south: 0.5%`, renderer webgl2 (ANGLE on the Arc),
hour 23, weather Clear, cell -2,-7 (Bitter Coast -> Ascadian Isles border, dense swamp canopy).

## Evidence (frames `sweep-4af9ae17/wasm-build/harness-out/webgpu-walk/webgl2-*.png`, 1280x633, top 78%)

| view | exact (0,0,0) | pixels whose 8 neighbours are also black | pixels with max channel <= 4 |
|---|---|---|---|
| region-watch | 3501 (0.55%) | **0** | 11.0% |
| region-south | 3249 (0.51%) | **0** | 9.9% |
| seyda-street (passed) | 2353 (0.37%) | 0 | 9.0% |
| balmora-street (passed) | 15 (0.00%) | 0 | 0.3% |

- Looking at the frames: the scene is fully drawn. Land, rocks, roads, trees and the night sky are all there.
  The black pixels sit in the tree canopy silhouettes against the sky (64px tiles (7,2), (6,2), (17,2) in
  region-watch; (15,0), (16,0), (9,2) in region-south) and in the deepest shadowed undergrowth.
- Around them, the colours are (2,2,2), (3,3,3), (3,3,0) and (4,4,2). Exact black is just the low tail of the
  8-bit quantisation of a night canopy lit at a few counts. It is isolated speckle: not one black pixel has a
  black 3x3 neighbourhood. OT3-811's original defect (s989 on b7c67860) was a **solid stretch** of land at
  1-3% with lit objects standing on it.
- Seyda Neen, in the same run, gives 0.37%. The Bitter Coast at hour 23 simply has more dark canopy, and the
  0.5% `maxShare` was calibrated on 0ed264dd's views (under 0.2%), which did not include this spot at this hour.

## Cause
- **Not a renderer bug.** It is not the terrain composite maps, the atlas (281a3556c is in this bake and no
  hole shape is visible; compare `renderer-atlas-shared-state-black-holes.md`), the MSAA alpha-test fix
  c15bc2b0f, or fog. Each of those would draw contiguous black patches, and there are none.
- **The cause is the check.** `blackLand()` in `wasm-build/image-diff.mjs` counts every exact-black pixel, so
  night speckle in dense foliage reaches the threshold.

## Fix proposal (genuine harness fix, coordinator applies)
`~/opentes3-work/gfx-diffs-combined/harness-blackland-solid-patch.diff` changes `blackLand()` to count a black
pixel only when its whole 3x3 neighbourhood is black (a solid patch). The real OT3-811 shape (a stretch of
land) is a solid patch and still trips the check. Speckle scores 0: all 8 webgl2 views of 4af9ae17 would pass.
Keep `maxShare` 0.005. No rebake is needed, because it is harness-only. A unit test on a synthetic image
(a 40x40 black block fails; random scattered black at 2% passes) should ride along with the fix.
