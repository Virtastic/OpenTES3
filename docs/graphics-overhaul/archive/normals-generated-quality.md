# Generated normal and gloss maps: what Morrowind's textures give, and a generator that holds up

Area: realism track R5 (materials). Priority: **P2**. Goes with OT3-1157 (normal and gloss maps generated in the
browser from the player's own textures) and `materials-pbr-lite.md` (what the shader does with them). This note is
about **the quality of the generated maps**: what goes wrong when luminance is taken as height on these textures,
measured on the retail BSAs, and the generator design that avoids it. Researched 2026-12-01 (fourth standing agent):
a read-only scan of all 4783 DDS files in the three BSAs and a prototype generator with relit previews (scratchpad
Python, nothing in the repo).

## Today (code read)

- The engine looks for a `_n` (normal) or `_nh` (normal + height, parallax) file beside each diffuse texture:
  objects in `components/shader/shadervisitor.cpp:397-445`, terrain layers in `components/esmterrain/storage.cpp:685-701`.
  Retail ships none, so nothing is normal-mapped. The page turns the lookups on (`auto use object normal maps = true`,
  `auto use terrain normal maps = true`, `play/index.html:3249-3251`), so any `_n` file the VFS can see is used at once.
- A normal-mapped object gets tangents generated at load (`osgUtil::TangentSpaceGenerator`, `shadervisitor.cpp:913-920`,
  stored as texcoord 7: 16 bytes per vertex) and skinned meshes then skin the tangents on the CPU as well
  (`components/sceneutil/riggeometry.cpp:82-91, :166-222`).
- An RG normal map (BC5 or RG8) is already handled: it sets `reconstructNormalZ` and turns parallax off
  (`shadervisitor.cpp:449`, `components/terrain/material.cpp:303-315`). OSG's DDS reader reads BC5 as `ATI2`
  (`deps/src/osg/src/osgPlugins/dds/ReaderWriterDDS.cpp:520`).
- BC5 on WebGL2 needs `EXT_texture_compression_rgtc`: web3dsurvey (read 2026-12-01) gives Windows 99.95%, Linux 92.1%,
  macOS 88.7%, ChromeOS 80.9% (Android 24.4%, iOS 54.2%: not our targets).

## What the textures give (measured)

All 4783 DDS files; GUI, menu and book art left out, 69 under 32 px skipped; 4551 measured.

| measure | result | what it means for a generator |
|---|---|---|
| **wrap per axis** (edge-to-edge luminance step vs the texture's own neighbour step, < 1.6 = continuous) | tiles both ways 1508 (33%), U only 1302 (29%), V only 374 (8%), neither 1367 (30%) | a Sobel that always wraps puts a false ridge on the seams of two thirds of the textures: trims tile along one axis only (`tx_dwrv_trim18`'s prototype map has bright lines along its top and bottom rows), heads and creatures are unwrapped atlases |
| **alpha-masked** (alpha min < 128) | 577 | the cutout edge would become a cliff in the height field: leaves and fringes get a dark rim |
| **DXT block grid** (gradient on 4-px block boundaries / elsewhere, stone, ground, wood, Dwemer sample of 79) | median 1.096, p90 1.225; after a 0.6 px blur 1.034, after 0.9 px 1.023 | every DXT1 texture carries a faint 4 x 4 grid; Sobel amplifies it into a visible lattice under grazing light; a sub-pixel pre-blur removes most of it |
| **low-frequency share of luminance variance** (box blur of radius w/16, median per class, 40 per class) | stone 0.13, flora 0.20, Dwemer 0.20, terrain 0.26, wood 0.27, cloth 0.30, metal 0.36, glass 0.44, **skin 0.56** | where most of the variance is broad painted shading or features (faces, eyes, emblems), luminance is not height; stone and ground are mostly fine detail and work well |
| sizes (width) | 32: 254, 64: 940, 128: 1615, 256: 1612, 512: 124, 1024: 6 | 70% are 128 px or smaller: maps are cheap to make; full-resolution BC5 is affordable |
| class shares (name rules of `materials-pbr-lite.md`) | skin/body 533, metal 321 + Dwemer 128, wood 262, stone 218, terrain 194, cloth 131, glass 117, other 2850 | |

Median tilt of the generated normals at one fixed strength (prototype, strength 2): `tx_wall_brick_imp_01` 16 deg,
`tx_wood_hull15` 15 deg, `tx_ai_grass_dirt_01` 7.5 deg, `tx_redoran_marble_white` 6 deg, `tx_dwrv_trim18` 3 deg, a Dark
Elf head 2.6 deg. One strength for all gives bricks that look carved and metal that looks flat: the gain must be set
per texture.

What the relit previews showed (lit from the left and from the right, prototype at full resolution):

- **Brick, stone, wood planks, dirt:** credible relief. Mortar and plank gaps read as recessed, chips and grain catch
  the light. This is where the realism gain is.
- **Marble, plaster:** faint crazing; fine at a low strength, overdone at the brick's.
- **Dwemer trim:** almost nothing (smooth painted gradients) plus the false seam ridges when wrapped. Metal's look comes
  from the specular (the materials note), not from relief.
- **Faces:** an embossed portrait: eyes, brows and the scar read as raised. Off for skin, hair and heads (OT3-1150
  handles skin with wrap lighting instead).

## Proposal: a generator with five rules

**G1. Wrap per axis.** Measure the edge continuity of the decoded diffuse at generation time (the test above: two edge
columns and two edge rows against the interior neighbour steps); wrap the Sobel on an axis that tiles, clamp on one
that does not.

**G2. Clean the height before the slope.** Height = luminance, pre-blurred 0.6-0.8 px (removes the DXT grid), minus a
broad blur (radius w/24, a high-pass that removes painted large-scale shading and stains), alpha-masked: where
alpha < 0.5 the height is replaced by its neighbours' (a dilation), so cutout edges make no cliff.

**G3. Auto-gain per texture to a class target.** Compute the normals at unit strength, take the median tilt, and
scale so it hits the class's target: stone and brick 12 deg, wood 9, terrain ground 6, plaster and marble 4, metal 3,
cloth 3, default 5; off for skin, hair, heads and bodies (`tx_b_*`), creature skins, sky and clouds, water, effects
(the textures used by `meshes/e/`), signs and text, and anything under 32 px. The class comes from the same
texture-name table as the materials note (`materials.yaml`, one `normal:` field per entry), so one curated file drives
both.

**G4. Mips that fade.** Build each mip from the downsampled height (not by averaging normals), multiply the slope by
0.8 per level so distant surfaces flatten instead of sparkling, and, where a gloss map is generated (high tier),
fold the Toksvig factor (`|averaged normal|` before renormalising) into that mip's gloss, so a rough-in-the-distance
surface also loses its highlight. Mipmaps for the diffuse itself are OT3-1070's.

**G5. Gloss from the class, detail from the albedo.** A generated `_spec` map is worth it only on the high tier: rgb =
the class's specular colour (`f0` from the materials note), alpha = gloss = the class roughness, darker for the
crevices (pixels below the high-passed height's 20th percentile get +0.2 roughness), Toksvig per mip. Without it the
shader uses the class uniforms alone (the materials note's path), which is already most of the look.

## Where to hook it: a generated VFS archive

The cleanest hook is not in the lookups but under them: a VFS archive that **makes `<name>_n.dds` exist** for every
diffuse that passes G3's rules. Both lookups (objects and terrain) then find it with no change, a real `_n` file from
an operator mod still wins, and the generator runs only when a texture is actually loaded.

- `VFS::Archive` (`components/vfs/archive.hpp`) has `listResources(FileMap&)` and `contains`; a `VFS::File` has
  `open()` returning a stream (`components/vfs/file.hpp`). The BSA archive writes its entries with `out[path] = ...`
  (`components/vfs/bsaarchive.hpp:90`), so later archives override earlier ones.
- The generated archive is registered **last** (`components/vfs/registerarchives.cpp`, after the BSAs and data dirs),
  walks the `textures/*.dds` already in the map, and adds `_n` (and on high `_spec`) entries with `try_emplace`: it
  never overrides a real file.
- `open()` reads the diffuse through the same manager, decodes it (DXT decode through `osg::Image`, as
  `ImageManager`'s software path does), runs G1-G5, encodes BC5 (`ATI2` DDS) where RGTC exists, else an RG8 DDS at half
  resolution, and returns it from memory.
- Cache: the output keyed by (diffuse path, its size, generator version) in an IndexedDB store or an IDBFS mount
  beside `/userdata` (the page already mounts IDBFS there, `play/index.html:3332`). The maps are made from the
  player's own files and never leave the machine: licence-clean, nothing hosted.

## Costs and risks

- **Load time: measured (fifth standing agent, 2026-12-01), and 3-7x the old estimate (1-3 ms).** A host prototype of
  G1-G4 plus BC5 (scratch C++, `g++ -O2`, single thread, SSE2 baseline; DXT decode, wrap test, 0.7 px pre-blur, a
  three-pass box high-pass of radius w/24, alpha dilation, Sobel with per-axis wrap, median-tilt auto-gain, per-mip
  heights with the 0.8 fade, a min/max BC5 encoder) ran over **all 4121 retail DDS textures** of 32 px and up outside
  the G3 exclusions (`tx_b_*`, menus), read straight from the three BSAs:

  | variant | all 4121 | 128 px | 256 px | 512 px | output |
  |---|---|---|---|---|---|
  | first cut (modulo in every tap) | 54.4 s | 4.5 ms | 19.0 ms | 60 ms | 190 MB |
  | padded borders (same output, checked) | **14.2 s** | 1.1 ms | **4.3 ms** | 19.8 ms | 190 MB BC5 |
  | padded, RG8 instead of BC5 | 10.7 s | 0.8 ms | 3.1 ms | 16.2 ms | 381 MB |
  | padded, 256 px and up generated at half size | **6.0 s** | 1.3 ms (incl. halved 256s) | 3.4 ms (halved 512s) | 14.6 ms (the 1024s) | 78 MB BC5 |

  By stage (means over all 4121 textures, padded, full size; 3.4 ms in all): decode 0.2, wrap test 0.1, G2 clean 1.1, G3 gain 0.5,
  normals 0.7, BC5 0.9 ms. The pre-blur and high-pass are the biggest single cost; BC5 is a
  fifth. **In wasm** (MEMORY64, no SIMD) expect 1.5-2x native, so about **7-9 ms per 256 px texture** at full size,
  2-3 ms at half size. A town cell's few hundred textures (mostly 128 and 256 px) is then about **1.5-2.5 s** of
  generation on a cold first visit at full size, about 0.5-0.8 s at half size; the whole retail set about 20-28 s at
  full size, 9-12 s at half. That is too much for the loading frames (the work queue runs inline on the web,
  OT3-1124), so the plan changes: (1) **half size by default** (a 256 px diffuse gets a 128 px normal map: the relief
  is broad after G2 anyway, and the high tier can ask for full size); (2) **never on the loading frames**: until a
  map exists the archive reports no `_n` for that texture (the object renders as today), and the generator runs in
  idle time, one texture per frame at most and only on frames with headroom (frame time under the tier's
  target), nearest cells first; a full-size 256 px map (7-9 ms) is split into its stages across frames; a cell's maps appear on the
  next load of it, and from the cache on every visit after; (3) wasm SIMD128 for the blur and Sobel loops (all four
  are separable float loops) is the next 2x, measured before it is relied on.
- **Tangents.** Every normal-mapped geometry gets 16 bytes per vertex more and a tangent pass at load; skinned meshes
  skin the tangents on the CPU too. Skin and body textures are excluded by G3, which keeps the CPU skinning cost
  unchanged (`actors-npc-draws-skinning.md`).
- **GPU memory.** BC5 at full resolution: 1 byte per texel (+200% over a DXT1 diffuse, +100% over DXT3/5); RG8 at half
  resolution 0.5 byte per texel. Only textures in view are resident; s742 is the check per tier.
- **Look risk.** A generated map is a guess. The rules above are exactly where the guess goes wrong in this data;
  the remaining risk is a texture the table misclassifies (an emblem painted on stone gets carved). The curated
  table's `normal: off` entry fixes one texture without a rebake (the YAML is data).
- **Both renderers.** The WebGPU side needs the `normalMap=1` and `reconstructNormalZ=1` object and terrain
  permutations in its corpus (`wasm-build/webgpu/permutations.mjs`).

## How-to

Files: new `components/vfs/generatedarchive.{hpp,cpp}` and `components/resource/normalgen.{hpp,cpp}` (the pure
generator: image in, mip chain out), `components/vfs/registerarchives.cpp` (register it last, behind a setting),
`components/settings/categories/shaders.hpp` and `files/settings-default.cfg` (`[Shaders] web generated normal maps`
0/1/2), `files/data/materials/materials.yaml` (the `normal:` field per class, shared with `materials-pbr-lite.md`),
`play/index.html` (the TIER table and the `?gennormals=` override), `wasm-build/webgpu/permutations.mjs`.

1. **Generator, host-testable first.** `normalgen` takes an RGBA8 image and the class entry and returns the BC5 or RG8
   mip chain: G1 wrap test, G2 pre-blur / high-pass / alpha dilation, G3 auto-gain, G4 per-mip height, slope fade and
   Toksvig, G5 gloss. A host runner like `wasm-build/nif-hosttest` with gtests: a flat image gives (0.5, 0.5); a ramp
   gives one constant tilt; a texture that tiles only in U gives no ridge on its top and bottom rows; an alpha cutout
   gives no rim; the median tilt of `tx_wall_brick_imp_01` (from `play/mwdata`, skip when absent) lands within 1 deg of
   the class target; timing printed for a 256 px DXT1, which must stay within the measured 4.3 ms native (padded borders: no modulo in
   an inner loop).
2. **Archive.** `GeneratedArchive::listResources` adds `textures/<x>_n.dds` (and `_spec.dds` at level 2) for each
   `textures/<x>.dds` in the map whose class allows it, with `try_emplace`; `open()` generates or reads the cache.
   Registered last in `registerArchives` when the setting is above 0. gtest: a real `_n` in a data dir wins; a skin
   texture gets no entry.
3. **Cache.** An IDBFS mount (`/gencache`) synced like `/userdata`, file name = hash of (path, size, generator
   version); a version bump abandons the old entries. Generation happens only in idle time: a low-priority loop generates
   the textures of the current and neighbouring cells, one per frame at most, only on frames with headroom (a full-size map split by stage across frames); until a texture's map is
   cached, `listResources`/`contains` do not report its `_n` (the archive re-lists on the next cell load).
4. **Settings per tier.** Low 0 (off, today); mid 1 (normals at half size, BC5 where RGTC, else RG8, no gloss);
   high 2 (normals at full size + gloss). `?gennormals=0|1|2` for the A/B. Integrated GPUs stay on low (`perf-low-tier-laptops.md`).
5. **WebGPU.** Add the normal-mapped object and terrain permutations (or capture them with `?shaderlog=1` and
   `node wasm-build/webgpu/permutations.mjs --add-capture <it>`), regenerate the WGSL, run
   `server/test/webgpu-wgsl.test.ts`.
6. **Frames.** s990 views `street`, `ground` and `hill-isles` at hour 8 and 17 (low sun shows relief), plus a Balmora
   interior with a lamp, `?gennormals=0` against 1 and 2; s1280's route for shimmer at range (G4's fade); s989
   `HARNESS_RENDERER=both` for parity and frame cost; s742 mid and high for memory; a cold-cache and a warm-cache
   boot timed from the engine's own cell-load lines. The look is the maintainer's call on the sheet; the scenarios
   fail only on broken shots, shader errors and budgets.

**Cost per tier:** low: nothing. Mid: GPU memory +0.5 to +2 bytes per resident texel of the textured set, one extra
texture fetch and the TBN per lit pixel (about 0.1-0.3 ms at 1080p), 16 bytes per vertex on normal-mapped meshes,
generation in idle time only (measured: about 0.5-0.8 s of wasm per new town cell at half size, spread one
texture per frame; nothing once cached). High: + the gloss map (another 1 byte
per texel as BC4/BC5 or 4 as RGBA8; the materials note's class uniforms already cover most of it, so gloss can wait).
Download: 0. **Needs:** engine rebake (C++ and the WGSL corpus); no peer rebuild (the peer renders nothing and
excludes the archive: register it only when the renderer is on).
