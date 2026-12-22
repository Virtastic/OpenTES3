# Terrain composite maps: the look change at the one-cell LOD border (OT3-1065, pass 39)

> **Rebuild (pass 328): obsolete, step 2.** The ground is drawn in one pass with all its layers and the composite maps go (part terrain; 16 MB for 84 cells, computed). WebGL2 keeps them.

**Priority: P2** (CM1), P3 (CM2, CM3). Terrain and realism track, next to `terrain-texture-transitions-height-blend.md`
(HB1-HB4), R5 (OT3-1157, generated normal and gloss maps), OT3-917 (the `?complevel`/`?compres` A/B parameters), OT3-955
(composite maps and vertex LOD, decided: keep) and the archived `meshes-distant-land-objects.md`. Notes only. Worked out
from the engine code and the web tier table; no run.

Answers the queue's terrain follow-up: how blurred the first composite ring is, and whether OT3-917's
`?complevel=1` pays for itself.

## How it works today

- `composite map level = 0` and `composite map resolution = 512` (engine defaults; `play/index.html` writes neither
  unless `?complevel=`/`?compres=` is given). `ChunkManager::createChunk` (`components/terrain/chunkmanager.cpp:306`) uses
  a composite map for any chunk of `2^0` = **one cell or larger**. The map is a 512 x 512 RGBA8 render target
  (`createCompositeMapRTT`, mipmapped by `glGenerateMipmap` in `compositemaprenderer.cpp:556`). It is drawn once by
  `terrain_composite.frag`, one pass per layer, each layer tiled 16 times over the 512 texels. The chunk then draws it
  as one layer. Normal maps are left out of composite chunks (`createPasses(..., forCompositeMap)` skips them, `:225`).
- **Where the one-cell chunks start.** `DefaultLodCallback` (`components/terrain/quadtreeworld.cpp:79-111`) uses a chunk
  of size `s` (in cells) when `log2(s / minSize) <= log2(d / (8192 x minSize x lodFactor))`, where `d` is the distance
  from the camera to the **nearest point** of the chunk's box. With `lod factor = 1`, a one-cell chunk is used from
  `d = 8,192` (117 m) and a two-cell chunk from `d = 16,384`.
- **The terrain reaches past the view distance.** `RenderingManager` gives the terrain the view distance divided by
  `cos(fov / 2)` (`apps/openmw/mwrender/renderingmanager.cpp:1276-1277`, "our fog is not radial yet"): with the 60 degree
  field of view, 1.155 times the camera's. Beyond the camera's own view distance that land shows only towards the sides
  of the screen, where the far plane is further out radially.
- **So the composites sit in one band per tier.** The tier table (`play/index.html:3372-3374`) sets the view distance to
  8,192 (low), 12,288 (mid) and 16,384 (high):

| tier | terrain drawn to | band drawn from composite maps | composite chunks (player at a cell centre / at a cell corner) |
|---|---|---|---|
| low | 9,459 | 8,192-9,459: a sliver at the screen sides | 0 / about 8 |
| mid | 14,189 | 8,192-14,189 | about 12 |
| high | 18,919 | 8,192-18,919 (two-cell chunks from 16,384, at the screen sides) | about 16 / 28 |

## How blurred the first ring is

- **Texel size.** Near chunks draw each 256 x 256 land texture once per 512-unit square: **2 units a texel**. A
  composite map holds a whole cell (8,192 units) in 512 texels: **16 units a texel**, 8 times coarser. Each layer is
  drawn into it at 32 texels a tile, so it holds the land textures at their mip level 3.
- **Pixel size at the border.** At 1080p with the 60 degree vertical field of view (`settings-default.cfg:23`), a pixel
  covers `d x 2 tan(30) / 1080` units on a surface facing the camera: **8.8 units at 8,192**, 13.1 at 12,288 and 17.5
  at 16,384. On a slope facing the player, the composite is therefore magnified **1.8 times** at the border, and it
  only reaches one texel a pixel at about 15,000 units. The layered chunk just inside the border shows detail down to
  the pixel. The step from sharp to soft is a visible line on hillsides that face the player, at 117 m: Red Mountain's
  flanks, the Ashlands ridges, the West Gash valleys.
- **Flat ground at grazing angles** hides it. The footprint along the view direction is hundreds of units a pixel, so
  both sides are minified and anisotropic filtering (16x on the web, `play/index.html:3671`) decides the look.
- **What else changes at the border:** no normal maps beyond it (they matter once R5 generates them for every land
  texture), and the blend shape. The transitions note's HB1/HB2 would make borders crisp and irregular on the near
  side, while the composite keeps today's 256-unit crossfade. That note says the crossfade is 2-4 px at the composite
  border, which holds for flat ground only. **On a facing slope it is 256 / 8.8 = 29 px wide at 8,192 units**, so the
  change in look at the LOD line would be visible there.

## Does `?complevel=1` pay for itself?

`composite map level = 1` makes the composite start at two-cell chunks, which begin at 16,384 units: the high tier's
camera view distance. So **low and mid draw no composite map at all, and high only the two-cell chunks at the screen
sides beyond 16,384**, deep in the fog. The one-cell chunks in the band draw their layers through the grouped path
(OT3-1073) instead.

- **Draws:** one-cell chunks hold 6 layers at the median and 11 at p95 (pass 38's chunk table), so 2-3 grouped passes
  instead of 1: about **+0 to +16 draws on low, +12 to +24 on mid and +16 to +40 on high**. OT3-955 measured
  `complevel=1`, `compres=1024` and `vlod=0` drawing the same frame at the same cost, which fits a band this small.
- **GPU:** 2-3 passes over the band, which is mostly fogged and covers about 10-20% of the screen in open land: an
  estimated +0.1-0.3 ms on the reference iGPU (mid), +0.2-0.4 ms (high).
- **Saved:** the composite render targets (512^2 RGBA8 with mips, 1.4 MB each: **up to 11 MB on low, about 17 MB on
  mid, 22-39 MB on high** less the two-cell maps high keeps, more with the chunk cache), and the load-time composite
  renders (`CompositeMapRenderer`'s per-frame budget, one pass per layer per map, which competes with cell loading while the player moves).
- **Gained:** the land has one look out to the view distance. HB1/HB2, the R5 normal and gloss maps, and any terrain
  detail texture (OT3-1143) reach the horizon with no second implementation for the composite path.

So yes, on every tier, as long as the draw-count budget holds. The gain is largest on mid and high, where the band is
in full view.

## Improvements

- **CM1 (P2): `composite map level = 1` on every tier.** Write it in `play/index.html`'s `[Terrain]` block (today it is
  only the `?complevel=` parameter). Keep `?complevel=0` for the A/B. Revisit if the very-high tier (OT3-1116) pushes
  the view distance past 16,384: two-cell chunks would then come into full view, and CM2 applies to them.
- **CM2 (P3): if composite maps stay anywhere, render them like the near land.** Draw the composite with a grouped
  shader (a `terrain_composite_layers.frag` with `terrain_layers.frag`'s maths and HB1/HB2) instead of one
  `terrain_composite.frag` pass per layer. Use 1024 texels (8 units a texel, one texel a pixel from the border on) for
  chunks of one or two cells on high. The composite is rendered once, so its cost is load time only. HB1 cannot be done
  in the per-layer composite passes, which see one layer at a time.
- **CM3 (P3): fade the normal maps out before any LOD border.** When R5 lands, scale the normal map's strength from 1 at
  6,000 units to 0 at the first composite distance, so relief does not end on a line. With CM1 there is no composite
  on low and mid, and on high only past the camera's view distance, so the fade only needs to match the fog.

## Risks

- **Draw calls:** CM1 adds up to about 40 draws on high in open land. Watch s992's `draws` per tier.
- **Look:** the band gets sharper, not different. The same textures and blend are used.
- **Memory:** CM1 lowers it.
- **Browser and multiplayer:** none. Terrain is client-only. WebGPU already draws the grouped path for near chunks.
- **Licence:** none.

## HOW-TO

1. **CM1.** In `play/index.html`, in the `[Terrain]` writer (next to `vertex lod mod`), write
   `composite map level = 1` by default, keeping `?complevel=N` as the override, and log the value in the boot's
   `[terrain]` line. Nothing else changes: `chunkmanager.cpp:306` then never takes the composite branch for chunks
   below two cells.
2. **Check `?terraindiag=1`** (OT3-811's composite readback). With CM1 it should report 0 composite maps rendered on low and
   mid, and only two-cell ones on high. That is the cheapest proof the band is now layered.
3. **CM2 (only if needed).** Add `files/shaders/compatibility/terrain_composite_layers.frag` (and its twin), with the group
   sum `rgb = sum(w_i t_i) / W`, `alpha = W` and HB1's weights. In `components/terrain/material.cpp`
   (`createPasses(..., forCompositeMap = true)`, around `:409`), build groups of four as `createGroupedPasses` does, and draw
   them with `SRC_ALPHA, ONE` into the render target. Add `[Terrain] web composite resolution high = 1024` in the tier
   block.
4. **CM3.** In `terrain.frag` and `terrain_layers.frag`, under `@normalMap`:
   `normal = normalize(mix(vertexNormal, mappedNormal, 1.0 - smoothstep(6000.0, normalFadeEnd, viewDepth)))`, with
   `normalFadeEnd` a uniform (the first composite distance, or the fog start under CM1).
5. **Tests.** A `server/test` check that `play/index.html` writes `composite map level = 1` by default and honours
   `?complevel=`. If CM2 is done, extend `server/test/terrainpasses.test.ts` so that the composite group maths equals the
   chunk group maths.
6. **Prove it** (CM1 needs no engine rebake: it is a page setting; CM2 and CM3 do). Run s1280 on mid and high with a new
   pose that faces a slope across the 117 m border: Red Mountain's west flank from Ghostgate's road, or the Foyada Mamaea
   walls from the Fields of Kummu. Take it with `?complevel=0` and `?complevel=1` on the same bake. Read: the high-frequency
   energy of the land (a Laplacian sum) on each side of the 8,192-unit line. With CM1 its ratio across the line should go
   from about 0.5 to about 1. Then compare s992's `draws` and frame time with both values per tier (expected:
   +12-24 draws on mid, +16-40 on high, time inside the noise).

**Cost per tier** (1080p, the reference iGPU of `budget-realism-per-tier-combined.md`):

| tier | what | GPU | CPU and memory |
|---|---|---|---|
| low | CM1 (only the screen-side sliver changes) | under 0.05 ms | +0-16 draws; up to -11 MB GPU memory |
| mid | CM1 | +0.1-0.3 ms (2-3 passes over the band) | +12-24 draws; **about -17 MB** GPU memory; no composite renders while moving |
| high | CM1 (+ CM3 with R5) | +0.2-0.4 ms | +16-40 draws; **about -20 to -35 MB**; only the far two-cell composites are rendered |

CM1 is one line in the page and half a day with its test and the A/B. CM2 is 2-3 days, CM3 half a day; both need an
engine rebake.

## Implementation spec (pass 57, OT3-1394): CM1

CM1 is a page default only: no engine change, so its A/B runs **now** on the existing hbada13b8 images
(`?complevel=1` is already honoured, `play/index.html:3442`).

- **Change:** `play/index.html` `[Terrain]` writer (:3437-3443). Today it writes `composite map level` only when
  `?complevel=` is present (engine default 0 on the web build, so chunks of one cell and up draw a composite; the
  engine test is `chunkSize >= mCompositeMapLevel`, `components/terrain/chunkmanager.cpp:306`). New: always write
  `'composite map level = ' + (complevel param || '1')`, and log it on the boot's `[terrain]` line.
- **Rollback switch:** `?complevel=0` (the old behaviour, kept as the A/B).
- **Test:** a `server/test` source check (new or in `webgfxsettings.test.ts`) that the page writes
  `composite map level = 1` with no parameter and `= 0` with `?complevel=0`.
- **Parity check:** the near land (inside one cell) must be identical: s990 `ground` view with `?complevel=0` vs `=1`,
  the difference must stay out of the lower third of the frame (the land within one cell); s990 has no depth readback, so the screen band is the near mask.
- **Measurement target:** `?terraindiag=1` reports 0 composite maps rendered on low and mid, two-cell only on high;
  s992 `draws` +12-24 mid, +16-40 high; s989 frame p50 within +0.3 ms mid / +0.4 high (inside `perf-budget.md`'s mid
  +1.0 and high +2.0); GPU memory down 11-35 MB. The look read: the Laplacian energy ratio across the 8,192-unit
  line (HOW-TO step 6) goes from about 0.5 to about 1.
- **Risks:** draw calls on low (+0-16): if s989 shows low over +0, set `?complevel` default 1 on mid and high only.
  HB1 (OT3-1391, LOOK CALL) then needs no composite twin on low/mid.
- **Harness runs:** batch items 16-18 in `SESSION-LOG.md` (pass 57), runnable now.

**Re-checked at 84a1a3eba (pass 96).** `chunkmanager.cpp:306`, `quadtreeworld.cpp:79-111`, `compositemaprenderer.cpp:556`, `renderingmanager.cpp:1276-1277`, terrain shaders: hold. Page refs were already stale when written and are fixed above: tier table 3372-3374, anisotropy 3671, `?complevel` 3442, `[Terrain]` writer 3437-3443. Tonight's merges: OT3-1548's ?cacheexpiry=N changes how often chunks/meshes reload at crossings; CM1's A/B must keep the default (no cacheexpiry) or carry the same value on both sides, and s1549-cache-crossing's back-and-forth route is a ready path to check CM1's crossing cost. OT3-1546's ?expfog=1 changes how the far composites fade into fog (the first ring look): no expfog in CM1 stills. OT3-1538/1549/1555: none.
