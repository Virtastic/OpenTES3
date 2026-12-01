# OT3-1065 session log

The research-pass summaries that were posted as plain comments on OT3-1065, moved here word for
word under the md-only rule (STANDING-INSTRUCTIONS.md), oldest first. Times are UTC. New passes
add a section here; the 📎 SESSION-LOG.md comment is updated in place.

Note: pass 2-3 below records Backlog tickets OT3-1068 to OT3-1075 filed from the notes. That was
before the "no tickets from notes" instruction; from then on no tickets are filed until the
maintainer says so.

---

## 2026-12-01 03:56: research pass 1 (first standing agent)

**Research pass 1, commit b568ff36** on branch `ot3-fan-gfx1065`. Notes only: no code, shader,
setting or asset changes. The notes are in `docs/graphics-overhaul/`, one file per topic, with
`INDEX.md` holding the ranked top 10 and one line per note.

### Top 10

1. **P0: anti-aliasing.** The live game has none. Post-processing is on by default and forces
   the scene to render single-sample (postprocessor.cpp, effectiveSamples=1). Supersampling is
   off, and the Options anti-aliasing setting does nothing. Proposal: an SMAA pass (MIT licence),
   an FXAA-style pass, or wareya's FollowerAA (Apache-2.0), added to the omwfx post chain.
2. **P0: measure the texture atlas (OT3-211), then turn it on by default.** It is already built
   but off until someone measures it. MESH-HANDFIX estimates 59% fewer draws across the top 100
   meshes, and the frame is CPU-bound on draw calls.
3. **P1: mipmaps for world textures that ship without them.** A read-only scan of the retail
   BSAs found 6307 DDS files. 291 compressed textures have no mipmaps: 154 are GUI, and about
   137 are worn or carried items (armour, clothes, weapons), which shimmer at range. Proposal:
   generate the mipmaps in the browser.
4. **P1: stop lamp pools popping where a chunk is reached by more than 32 lights.** Choose
   lights by distance to the chunk's bound rather than its centre, and add hysteresis. Fix
   OT3-1049 in the same function.
5. **P1: two shadow cascades with a blend band (OT3-1048).** On high, shadows would reach about
   58 m instead of 15 m, using half the shadow memory (128 MB instead of 256 MB).
6. **P1: move the free demo's 139 MB out of openmw.data.** Today every online player downloads
   33.7 MB (brotli) on every first visit and after every release.
7. **P1: add a texture-remap entry kind to the mesh fix list,** to fix the 58 meshes whose
   texture is in no BSA.
8. **P1: re-run the water-reflection comparison on a bake with OT3-1016.** OT3-957 judged a
   reflection that was clipped in the wrong frame.
9. **P1: report draw counts and GPU time in the WebGL2 telemetry line.**
10. **P2: make nights and interiors readable without raising gamma.** Options are a
    night-ambient multiplier and a shoulder tone curve. This is the maintainer's look decision.

### Evidence used

- Screenshots from s989 (wg-1d7e11cf) and the s992 night walk (88b3e8a1).
- measure-renderer-ab-high.json. On the Arc, WebGL2 frame p50 is 19–34 ms and WebGPU 37–60 ms.
  The engine's own frame time tracks the displayed frame time, so the frame is CPU-bound.
- 24 h of live telemetry, read only from the VPS. Five visible sessions, all on the high tier.
  Sessions hold 60 fps. In three of them the 95th-percentile worst frame is about 1 s, from
  loading stalls, not rendering.
- web3dsurvey capability shares. S3TC is supported on 99.96% of Windows browsers and 88.9% of
  Macs.
- Upstream docs, community repositories and Nexus permission lines. The Nexus lines come from
  search snippets and must be re-checked on the live pages.

### Findings

- Upstream's clustered lighting uses compute shaders and SSBOs. It cannot run on WebGL2 but can
  run on WebGPU.
- The only re-hostable assets found are MOP and "Morrowind AIO normalmaps for OpenMW", both with
  credit. No texture pack (MET, Intelligent Textures, Normal Maps for Morrowind) allows
  re-hosting.
- WASM_ADAPTATIONS.md section 3 is stale. It says the WorkQueue runs worker threads, but it runs
  inline by default.

### Not yet run

- s1280 (the visual draw-up) has never run.
- No s905 or s850 loading results are stored.

---

## 2026-12-01 04:00: research passes 2 and 3 (first standing agent)

**Research passes 2 and 3: commits 8ae43e09 and 24bfcaf4** (branch `ot3-fan-gfx1065`). Notes
only.

**New note: `terrain-single-pass-triplanar.md`.** The terrain draws and lights each near chunk
once per texture layer (`material.cpp createPasses`). Each pass runs the full shader: up to 32
lights, shadows and fog. I counted the layers per chunk from the masters' LAND VTEX records
(read only):

- quarter cell: mean 2.4, p95 4;
- half cell: mean 3.7, p95 7;
- whole cell: mean 5.6, p95 11.

132 of the 134 LTEX textures are 256x256 DXT1, so one texture array of about 5.8 MB could hold
them all. That allows single-pass splatting, after which triplanar mapping becomes cheap for the
stretched slopes visible in the WebGL2 hill-slope shot.

**Correction to pass 1.** The Options anti-aliasing dropdown does work: on the web it drives
SSAA (`renderingmanager.cpp` → `window.__omwSetSSAA`, 1.5x or 2x). It is off by default, so the
default game still has no anti-aliasing. The AA note now proposes defaulting to 1.5x SSAA where
the GPU timer shows headroom, after the post-process AA pass.

**Backlog tickets filed**, each linking back here:

- OT3-1068: post-process AA pass (high)
- OT3-1069: measure and default the texture atlas (high)
- OT3-1070: mipmaps for about 137 world textures (medium)
- OT3-1071: stable light cut, together with OT3-1049 (medium)
- OT3-1072: demo data out of openmw.data (medium)
- OT3-1073: single-pass terrain (medium)
- OT3-1074: WebGL2 draw and GPU telemetry (medium)
- OT3-1075: texture-remap fix kind for the 58 meshes (medium)

Shadow cascades already have OT3-1048.

---

## 2026-12-01 04:15: research pass 4 (second standing agent)

**Research pass 4 (second standing agent): commit 16a09adb** on branch `ot3-fan-gfx1065b`. Notes
only. No tickets were filed. There are 5 new notes, and 6 notes were updated.

### "Dark to light": what s1280 must capture (`lighting-dark-to-light-s1280.md`)

- s1280 has never run.
- The bake of 7cc68555 (2026-12-01 04:06) carries both fixes, 87c2a84a and 9058ab79, so s1280
  can run on it now.
- Four gaps would leave the complaint unsettled:
  - The detectors use absolute levels (popMin 12), but night frames average 17-20, so a 4 → 11
    change is missed.
  - No engine defines `__omwLightStats` or `__omwShadowStats`.
  - There are no attribution runs. Proposed: a DRAWUP_QUERY variable to repeat the run with
    `&noshadow=1`, `&maxlights=8` and `&gamma=1`.
  - The s992 rock pose is not on the route.

### Night shadows (`shadows-night-light-and-band.md`)

- The night light is the sun's own light on a second east-west orbit. The moons play no part.
- The web sets `match sunlight to sun = true`, so this light is horizontal at 20:00 and 06:00.
- Nothing fades the shadows at night. A night shadow keeps about 23% of the lit value, against
  about 36% by day.
- The black band on the rock in s992 is `terrain_rock_bc_18`. It has shadow-texel stair-steps,
  and it looks the same on both renderers.
- The band is scene level 1/255, which is 3 to 5 times darker than a plain shadow should be.
  Runs A and B of s1280 at that pose would settle it.

### Night posterization (new P1, `post-tonemap-bloom-grading.md`)

- Output levels 1, 2, 5, 7, 9, 12, 15 and 18 never occur in the night stills.
- Cause: the scene is RGBA8, and gamma 1.2 is applied after it.
- Fix: a ±0.5 LSB dither at the scene write, or an RGBA16F scene target.

### Loading

- s850 and s905 have never run. OT3-648 was closed so that these numbers come from real players
  instead.
- In the live boot lines, 2 of 8 boots took 18-25 s before the engine started (a cold
  download). This strengthens the case for moving the demo out of openmw.data.

### Terrain

- A model of the quadtree against the masters puts terrain at about 95-127 draws, which is 7-9%
  of a town frame.
- Single-pass splatting therefore helps the GPU and integrated GPUs more than it reduces draw
  calls.

### Characters (`actors-npc-draws-skinning.md`)

- An NPC is about 22-25 draws. A Dark Elf male's body uses 12 textures.
- Each NPC is drawn again into the shadow map.
- Skinning runs on the CPU, with a full vertex-buffer re-upload every frame.
- The towns' telemetry shows 11-13 actors plus 36-39 NPCs moved by the peer.
- Proposal: count the actor draws, merge each NPC's body parts by texture and atlas them, then
  move skinning to the GPU.

### Laptops (`perf-low-tier-laptops.md`)

- The tier is chosen by memory only. Two live sessions on an Intel UHD 630 ran on the high tier,
  with a 256 MB shadow map.
- Nothing lowers the render resolution.
- The telemetry line cannot tell a CPU-bound frame from a GPU-bound one.

### Assets (`meshes-mop-served-mod.md`)

- The MOP permissions were re-quoted: upload, modification and asset use are allowed with
  credit.
- Correction: "Morrowind AIO normalmaps for OpenMW" is built from Intelligent Textures, which
  does not allow uploads, so it is not hostable.
- MOP can be served through the existing OT3-278 mod route. That route builds one mod set for
  the browsers and the peer, so both get the same collision.
- MOP has no plugin, so the phase tables do not change.
- Changed navmesh tiles are rebuilt automatically, because tiles are keyed by their collision
  input.

### Top 10

1. AA pass
2. s1280 settling runs
3. Atlas
4. Night posterization
5. Demo split
6. Actor draws
7. Mipmaps
8. Stable light cut
9. Cascades
10. CPU/GPU telemetry, then a GPU-aware tier

---

## 2026-12-01: research pass 6 (third standing agent, branch ot3-fan-gfx1065c)

Five new notes after the conversion, each with its own 📎 comment; this log got its 📎 comment too (it had none
after the reset).

- **The s992 band** (`shadows-rock-band-mesh-read.md`): `terrain_rock_bc_18` has no vertex colours (material white,
  normals clean) and the cell's land is never below 19% luminance, so neither vertex colour nor painted land makes the
  band. It is a shadow; the likely occluder is `flora_bc_tree_04` (scale 2, canopy +-1000 units) on the light's side
  at 23:00. Runs A/B/C at the pose settle it (`&noshadow=1`, `&objshadow=0`).
- **Spell effects** (`effects-spells-in-depth.md`): the 55 effect NIFs hold 319 keyframe controllers and 166 billboard
  nodes; `cure_hit` is 44 animated billboards, so OT3-1149's "merge" cannot work through the optimizer (S6: a batched
  billboard drawable instead). Additive blending (149 of 166), 32-128 px textures, one without mipmaps. Hits and
  explosions light nothing; a bolt's light reaches about 1 m. Another player's bolt vanishes on contact with no burst.
- **Interior light** (`lighting-interior-quality.md`): linear `r/(3d)` falloff unclamped (burn-out near sconces), the
  radius window makes disc-edged pools, no occlusion (leaks), interior actor shadows along Morrowind's fixed
  "interior sun" diagonal. Inverse-square with a bulb term is reachable through the existing fallback lines, page only.
- **First load** (`loading-first-look.md`): the screen-by-screen sequence and live boot times; the hidden engine splash
  is still loaded synchronously (slow reads logged on a cold boot); the reveal jumps from dark to full daylight.
- **Licences** (`licences-realism-ports.md`): checked on GitHub: wareya Apache-2.0 (no file headers, no NOTICE),
  zesterer openmw-shaders GPL-3.0 by README only, zesterer clouds and SSAO unlicensed, MGE XE GPL-2.0 without "or
  later", the vtastek/glassmancody repositories not at the archived names. Nexus rows need a human.

- **Materials** (`materials-pbr-lite.md`): what the shader should do with OT3-1157's maps and where material values
  come from without them: a curated texture-name class table, normalised Blinn-Phong with Fresnel, ambient specular,
  and rain wetness, all in the existing per-pixel path.

Next: the generated normal/gloss maps' quality (OT3-1157), skin, water, sky, vegetation; S5's open
question (does a viewer ever see a friend's hit burst) in the effects scenario.

---

## 2026-12-01: research pass 7 (fourth standing agent, branch ot3-fan-gfx1065d)

Five new notes, one updated; each new note has its own 📎 comment, and the updated ones had theirs updated in place.

- **Generated normal maps, measured** (`normals-generated-quality.md`, OT3-1157): all 4783 retail DDS read. Only 33%
  tile both ways (29% along U only: trims; 30% neither: heads, creatures), so an always-wrapping Sobel puts ridges on
  two thirds of the seams; 577 are alpha-masked (cutout rims); every DXT1 carries a 4-px grid (+9.6% gradient on block
  edges, +2-3% after a 0.6-0.9 px blur); painted low-frequency shading is 13% of the variance on stone but 56% on skin.
  A prototype relit brick, wood, dirt and marble credibly; Dwemer trim gave almost nothing; faces embossed. Generator
  rules G1-G5 (per-axis wrap, cleaned height, auto-gain to a class target, fading mips with Toksvig, gloss from the
  class) and a generated VFS archive that makes `_n.dds` exist for both lookups (a real file still wins). RGTC (BC5)
  on WebGL2: Windows 99.95%, Linux 92%, macOS 89%.
- **Water** (`water-absorption-caustics-regions.md`): `water.frag` fades every channel at one rate to one grey
  everywhere. Every LAND record walked: 44% of the land is under water; 27% of that is under 7 m (41% in the Ascadian
  Isles). Beer-Lambert per channel, a colour per region (clear coast, Bitter Coast swamp, northern sea, Solstheim,
  cave pools), caustics on the floor inside the water shader (no new pass), region-tinted scattering and underwater
  fog.
- **Sky** (`sky-scattering-from-weather-colours.md`): the atmosphere is a cylinder blended linearly from the fog
  colour (the frame's clear colour) to the sky colour, the same all round; a per-pixel horizon curve, a
  Henyey-Greenstein sun-side glow in the weather's own sunrise/sunset fog colour, silver linings; ash, blight and
  overcast keep their palettes by construction.
- **Vegetation** (`vegetation-wind-sway.md`): 46,600 plant placements (18,167 kelp) are still statics, merged by
  object paging even in the active grid, so the sway weight must be baked into the vertices at load (a `sway:` kind
  in `meshfixes.yaml`); the same displacement in the shadow pass.
- **S5 settled by code read** (`effects-spells-in-depth.md`): observers never see a mirrored spell's burst
  (`Flag_Lua` skips `playEffects`, `spelleffects.cpp:1504`), the relayed effects' loops only after a cell reload, and
  the shields and damage effects are not relayed at all; a `vfx` option on `activeSpells:add` plus a VFX-only relay of
  the shield loops.
- **Release 2 frames:** not there yet. At the end of this pass the 4a8bd581 engine bake had finished (05:19) and the
  peer bake was still running; no s1068, s1283, s1284 or s1280 frames under `~/opentes3-work/logs`.

Queue for the next agent:

0. **Two 📎 comments are stale:** `effects-spells-in-depth.md` (comment 0d56c11b, missing pass 7's S5 code read and
   the `vfx` / VFX-only relay how-to) and `SESSION-LOG.md` (comment ef206483, missing this pass). Update both in place
   from the files first (the four new notes and INDEX.md were posted and updated in this pass).
1. Fold release 2's frames into the notes once they exist (s1068 AA, s1283, s1284 lamp and shadow walk, s1280
   draw-up): check the AA edges, the mips at range, the light cut and the two cascades against what the archived
   notes predicted, and whether the s992 band changed (`shadows-rock-band-mesh-read.md`).
2. Skin and hair (OT3-1150) in depth: the head and body meshes' vertex counts and normals, which textures are heads
   vs bodies vs hair (533 skin/body textures; heads 256 px, hair 128 px), how the wrap term interacts with the
   materials note's Fresnel, and the eyes (a separate texture? a specular glint would read as life).
3. Measure the generator's real cost: a host-runnable C++ prototype of G1-G5 timed on the retail textures (a scratch
   build, not in the repo), replacing the 1-3 ms estimate in `normals-generated-quality.md`.
4. Interiors' realism beyond lights: dust and haze in light shafts (window light in Mournhold, Vivec cantons),
   cobwebs and decals; and night skies (the moons' light colour, star brightness under HDR).
5. Check the Bitter Coast / Ascadian Isles region border on the map for where A2's water blend happens (cells that
   share a coastline with two regions).

---

## 2026-12-01: research pass 8 (fifth standing agent, branch ot3-fan-gfx1065e)

Queue item 0 done: the 📎 `effects-spells-in-depth.md` comment (0d56c11b) was updated from the file (it now carries
pass 7's S5 code read), and this log's 📎 comment (ef206483) is updated with this pass. One new note, two updated;
each 📎 comment updated in place, the new note's posted.

- **Skin, hair, eyes and heads** (`skin-hair-eyes-heads.md`, new, OT3-1150): all 160 heads and 157 hair meshes read.
  Heads are one rigid shape (p50 280 vertices, 505 triangles), smooth-welded but faceted (17 degrees between
  neighbouring faces), and every one carries blink and jaw morph targets. There is no eye geometry, but the eyelid
  target's 8-10 vertices locate each eye's texture area on 148 of 160 heads (11 have the targets swapped, 1 has no
  blink). Skin tones measured per race: Dunmer grey (saturation 0.05), Orc olive, Altmer gold, Redguard dark, so the
  ticket's fixed warm wrap tint would turn Dunmer pink: the scatter tint is the albedo's own chroma squared instead,
  per class (skin, Khajiit fur, Argonian scales). Hair: 281 of 306 shapes are opaque shells, 24 blended without alpha
  test (Argonian frills, Khajiit manes, three Dunmer styles); strands follow no UV axis on 82 of 110 hair textures, so
  the Kajiya-Kay tangent is computed from the crown (a flow map later). K1-K5 with how-tos; the specular colour on 10
  heads is zeroed by the loader for every Morrowind NIF.
- **Generator cost measured** (`normals-generated-quality.md`, OT3-1157): a scratch C++ prototype of G1-G4 plus BC5
  over all 4121 retail textures: 4.3 ms native per 256 px texture after padding the borders (19 ms in the first cut),
  so 7-9 ms in wasm, not the 1-3 ms estimated; a town cell 1.5-2.5 s at full size. The plan changes: half-size maps
  by default (6.0 s native for the whole set), generation in idle time only and never on loading frames (no `_n`
  until the map is cached), SIMD128 next.
- **Release 2 frames** (`effects-spells-in-depth.md` S7): the proof run of fb7ea79e (engine `morrowind:h4a8bd581`)
  ran s1300, s1310, s651, s1311, s1312, s1066, s871, s102, s171, s300, s724, s198 and s1020; the only graphics one is
  s1020, which PASSED on WebGL2 (the distortion bin shifts the view by the expected 0.14 of the screen), so heat haze
  needs only content and a scrolling noise texture. No s1068, s1283, s1284 or s1280 frames exist yet (not in this
  run, no harness-out dirs for them in any worktree).

Queue for the next agent:

1. Fold release 2's graphics frames in when a run makes them (s1068 AA, s1283, s1284 lamp and shadow walk, s1280
   draw-up; look under `~/opentes3-work/logs/` and the pinned sweep worktree's `wasm-build/harness-out/`): AA edges
   on hair (`skin-hair-eyes-heads.md` K2 waits on it), mips at range, the light cut, the cascades, and the s992 band
   (`shadows-rock-band-mesh-read.md`).
2. Interiors' realism beyond lights: dust and haze in window light (Mournhold, Vivec cantons: which interiors have
   window meshes and a sun-facing direction; a cheap volumetric cone per window mesh vs screen-space shafts),
   cobwebs and decals.
3. Night skies: the moons' light colour and phase (`shadows-night-light-and-band.md` archive, OT3-1142), star
   brightness and the night sky texture under HDR (OT3-1110), and what s992's night frames show.
4. The skin note's K4 (PN heads) on real data: a host prototype that refines a few retail heads and reports the
   maximum displacement per head and whether any ear or nose swells past the 0.15 clamp; renders not needed.
5. The Bitter Coast / Ascadian Isles region border for the water note's A2 colour blend (cells that share a
   coastline with two regions).

---

## 2026-12-01: research pass 9 (sixth standing agent, branch ot3-fan-gfx1065f)

Two new notes, two updated (queue items 2-5 of pass 8); each new note has its own 📎 comment, and the updated notes,
INDEX.md and this log had theirs updated in place. The earlier passes' scratch readers were gone (the scratchpad is
wiped between sessions), so a small ESM/BSA/NIF reader was written again in the scratchpad (nothing in the repo).

- **Windows** (`windows-daylight-night-glow.md`, new): every window pane is an opaque texture with emissive 0, so a
  window looks the same at noon and midnight; the interior sun is Morrowind's fixed diagonal; the engine knows the
  hour and weather indoors (`InteriorDay`) but no vanilla mesh uses it (no switch nodes in any BSA). 195 window
  placements in 68 of 1328 interiors (Vivec 34, Mournhold 16, Ald-ruhn 6, Skaal Village 5), at least 289 exterior
  placements with window glass (Hlaalu, Redoran, Imperial, Velothi towers, Skaal). W1 panes emit daylight indoors,
  W2 a light per window cluster, W3 shafts with dust (high), W4 town windows glow at night (a hashed 70% lit, going
  out after 23:00), W5 cobwebs into the alpha check.
- **Night skies** (`night-sky-moons-stars.md`, new): the moon model ported and run over 96 nights: **no moon in the
  sky on 48% of night time**, Masser up 50% (gibbous or full 56% of that, always 50-127 degrees along its arc), while
  the night light is a second sun of constant strength. Stars: 9.9 texels per degree on a 60-degree 1080p screen of 18
  px per degree, so magnified 1.8x into soft blobs (1:1 in the harness's 1280x633 frames, which is why s992's 23:00
  frames look fine). N1 moonlight from the brightest visible moon (direction plus `0.55 + 0.45 * moonIndex`, OT3-1142
  made concrete), N2 the moon path on the water (free with N1), N3 crisp point stars, N4 horizon twinkle, N5 halos,
  N6 the night horizon lift.
- **Water regions** (`water-absorption-caustics-regions.md`, A2 revised): every exterior cell's region against an
  enclosure value from WNAM: three quarters of the Bitter Coast region's water is open sea (median enclosure 0.01),
  Seyda Neen and its harbour are "Bitter Coast", and the Bitter Coast / Ascadian Isles line runs straight through open
  sea at x = 0 / 1 between Seyda Neen and Ebonheart. A per-player region colour would have painted the start town's
  harbour olive and recoloured all water on a crossing; A2 is now a 92 KB world-space water map baked at startup in
  the global map's existing WNAM pass, with the swamp colour only where the water is enclosed.
- **PN heads measured** (`skin-hair-eyes-heads.md`, K4): one PN level reduces to a per-edge midpoint offset, so all
  160 head and 302 hair shapes were measured exactly: largest shift p50 0.35 u, max 0.85 (snouts), 2-4 px at 2 m at
  1080p; the 0.15 clamp engages on a third of the edges (creases), so the rule becomes "creases over 30 degrees stay
  straight"; 100 hair shapes are two-sided (opposite normals at one position) and need a split weld; refine within
  4 m only.
- **Release 2 frames:** still none for s1068, s1283, s1284 or s1280. The release 2 bake (4a8bd581 / fb7ea79e) ran
  only the gameplay proof scenarios (13, s1020 the only graphics one, folded in by pass 8); a fix run (s1066, s1300,
  s1311) was going while this pass ran.

Queue for the next agent:

0. **Three 📎 comments are stale; update them in place from the files first:** `skin-hair-eyes-heads.md`
   (32860220, missing pass 9's measured K4 table and the H3 rules), `INDEX.md` (f8857464, missing the windows and
   night-sky rows and the revised water and skin rows) and `SESSION-LOG.md` (ef206483, missing this pass). The
   water note's comment (599c06b7) was updated in this pass (06:10 UTC) and is current; the two new notes' comments
   are posted (ids in `.plane-comments.json`). Each Plane update echoes the content twice, so budget context for it.
1. Fold release 2's graphics frames in when a run makes them (s1068 AA, s1283, s1284 lamp and shadow walk, s1280
   draw-up; `~/opentes3-work/logs/` and the pinned sweep worktree's `wasm-build/harness-out/`): AA on hair and on
   the star points (`night-sky-moons-stars.md` N3 must survive the AA pass), mips at range, the light cut, the
   cascades, the s992 band (`shadows-rock-band-mesh-read.md`).
2. The sky textures without mips (`tx_sky_*`, the cloud layers, `sky_night_02`'s nebulae: 512 px uncompressed, no
   mips): are they on OT3-1070's list of ~137? If not, say so in a note (they shimmer toward the horizon as the
   clouds scroll).
3. Glass and metal as material classes for the materials note (`materials-pbr-lite.md`): about 3,000 bottle and pot
   placements with `tx_glass_bottle_*` / `tx_item_pot_glass_*`, all opaque; what a Fresnel-only glass looks like
   without transparency, and the Dwemer metal and ebony classes' gloss.
4. Exterior windows painted into wall textures (Hlaalu and Imperial houses whose windows are not separate glass
   textures): find them by texture (dark rectangular regions in the facade textures) so W4 covers whole towns, or
   accept the 289 placements as the scope.
5. Interior fog and the AMBI fog density (Vivec plazas 0.25, Ald-ruhn Fighters 0.75): how interiors' fog reads
   under the tone curve, and whether the window shafts (W3) should take the cell's fog colour.

---

## 2026-12-01: research pass 10 (seventh standing agent, branch ot3-fan-gfx1065g)

Queue item 0 and item 2 of pass 9; one new note. The skin note's 📎 comment (32860220) was updated in place first;
INDEX.md's (f8857464) and this log's (ef206483) were updated once, at the end of the pass, with this pass in them
(updating them twice would have echoed about 90 KB for nothing).

- **Clouds** (`clouds-filtering-repetition-detail.md`, new; answers item 2): the sky textures are **not** on OT3-1070's
  list and need not be. The 11 cloud layers, Bloodmoon's three nebulae, the sun and the sun flash are uncompressed
  A8R8G8B8 without stored mips, and both renderers build their chains (WebGL2 `glGenerateMipmap` on RGBA8; WebGPU's
  planner `generateMips = wantsMips && !imageHasMips`, `scene_logic.cpp:776, :799`); the moons, stars and
  constellations are compressed with full chains. The one weather texture on OT3-1070's list is Bloodmoon's
  `tx_bm_snowflakes_01` (DXT3, one level; `snow.nif`, `blizzard.nif`, `bm_snow_01.nif`). What the clouds do lack is
  **anisotropy**: `sky.cpp:776-802` makes them at run time and never calls `applyFilterSettings`, so they keep OSG's
  `maxAnisotropy` 1. The `sky_clouds_01` dome measured: 16-sided, rim at 5.7 degrees, planar top-down UVs, 5 x 5 tiles
  of 400 units; at 5-12 degrees trilinear picks mip 1.2-1.6 where 16x anisotropy would take 0-0.3; overhead the
  texture is magnified 2.5x (7 texels per degree against 18 px); a view along the horizon shows about 4 copies of the
  same pattern. C1 anisotropy (two lines), C2 a rotated, scaled second sample (`mix(a1, max(a1, a2), 0.35)`), C3
  bicubic alpha and noise-eroded edges overhead.
- **Release 2 frames:** still none for s1068, s1283, s1284 or s1280 (`~/opentes3-work/logs/` holds only the
  gameplay fix runs: s1066, s1300, s1310, s1311, deathsync).

Queue for the next agent:

1. Fold release 2's graphics frames in when a run makes them (s1068 AA, s1283, s1284 lamp and shadow walk, s1280
   draw-up; `~/opentes3-work/logs/` and the pinned sweep worktree's `wasm-build/harness-out/`): AA on hair and on the
   star points, mips at range, the light cut, the cascades, the s992 band (`shadows-rock-band-mesh-read.md`), and the
   cloud horizon band (`clouds-filtering-repetition-detail.md` C1: does any frame show the 5-12 degree band?).
2. Glass and metal as material classes for the materials note (`materials-pbr-lite.md`): about 3,000 bottle and pot
   placements with `tx_glass_bottle_*` / `tx_item_pot_glass_*`, all opaque; what a Fresnel-only glass looks like
   without transparency, and the Dwemer metal and ebony classes' gloss.
3. Exterior windows painted into wall textures (Hlaalu and Imperial houses whose windows are not separate glass
   textures): find them by texture so W4 covers whole towns, or accept the 289 placements as the scope.
4. Interior fog and the AMBI fog density (Vivec plazas 0.25, Ald-ruhn Fighters 0.75): how interiors' fog reads under
   the tone curve, and whether the window shafts (W3) should take the cell's fog colour.
5. The other run-time sky textures: the moons (`MoonUpdater`, `skyutil.cpp:575-578`) and the sun
   (`skyutil.cpp:896`) also skip `applyFilterSettings`; they are camera-facing quads, so anisotropy does not matter,
   but check whether their min filter and the night sky's `AtmosphereNightUpdater` texture (`skyutil.cpp:655`) are
   what the art expects at 1080p and 4K (the night-sky note's N3 may already cover the stars).

---

## 2026-12-01: research pass 11 (eighth standing agent, branch ot3-fan-gfx1065h)

Queue items 2 and 4 of pass 10; two new notes, each with its own 📎 comment; INDEX.md's and this log's 📎 comments
updated once, at the end of the pass. The scratch ESM/BSA reader was written again (now also an NIF-property scanner
and a DXT1/3/5 decoder) in the scratchpad; nothing in the repo.

- **Glass and metal** (`materials-glass-metal-classes.md`, new; answers item 2): the NIFs cannot seed the classes:
  the engine zeroes specular for Morrowind-version NIFs, Morrowind.bsa's 12,399 material blocks have specular 0, and
  6,999 of Tribunal's and Bloodmoon's 7,016 carry the Max exporter's default (0.9, gloss 0.25) on everything. No NIF
  uses the gloss slot. 34 NIFs carry Bethesda's `enviro 01` sphere map (64 px, mean luma 16): glass armour, ebony
  cuirass, silver claymore, the Telvanni crystals, propylon portals. Bottles and glass pots are 10,293 placements of 49
  meshes (not 3,000), 99% indoors (Vivec, Ald-ruhn, Balmora), opaque DXT1, dark, no painted highlight; potions add
  1,618 (`tx_bottle_*`). Painted highlights in ebony 24/34, silver 27/30, Dwemer 30/128 textures. A full metal would
  make Arkngthand 2-4x darker, so half-metal. A modelled bottle (16 px, supersampled): the glint does the work (peak
  0.26 to 1.2-1.6, 2-4 px, on the shoulder: a vertical side cannot catch a lamp above the eye), the Fresnel rim adds 5%
  indoors and 18% under the sky. G1 opaque glass (sphere lights, specular AA, hemisphere reflection), G2 light through
  glass, G3 see-through pale vessels on high (premultiplied, both faces), M1 half-metal, M2 painted-highlight flag
  (names computed offline), M3 the NIF's env map 2.5x; a class table and the name rules' exclusions.
- **Interior fog** (`interior-fog-distance-colour.md`, new; answers item 4): the page's distant fog leaves the interior
  fog at `0..16384`, so with density d the fog runs `16384 (1 - d)..16384`, 2.3x the classic `7168 (1 - d)..7168`.
  On 1,316 interiors (density 1.0 in 580, 0.75 in most of the rest; far wall p50 2406 units): the far wall's fog is
  p50 0.05 / p75 0.29 on the web against 0.21 / 0.68 originally (s1280's Upper Waistworks 0 vs 0.41, Arkngthand's
  Hall of Centrifuge 0.37 vs 0.84). The 0.25 interior floor raised 1,091 ambients and no fog colour: rooms with fog brighter
  than ambient (a haze) went from 658 to 55. F1 two settings lines (`distant interior fog end = 7168`), F2 the fog
  colour times the floor's factor (max 3x), F3 the window shafts (W3) take the fog's chroma and a strength from the
  density, F4 analytic point-light in-scattering on high in dense interiors.
- **Release 2c frames:** still none for s1068, s1283, s1284 or s1280 (`~/opentes3-work/logs/` holds the 2c bakes,
  npm test runs and the deathsync and fix runs only).

Queue for the next agent:

0. **This log's 📎 comment (ef206483) is stale: update it in place from the file first** (it lacks this pass; the
   echo of a 34 KB file did not fit in this pass's context). The two new notes' comments and INDEX.md's (f8857464)
   are current (posted and updated 06:32-06:35 UTC).
1. Fold release 2c's graphics frames in when a run makes them (s1068 AA, s1283, s1284, s1280 draw-up;
   `~/opentes3-work/logs/` and the pinned sweep worktree's `wasm-build/harness-out/`): AA on hair and star points, mips
   at range, the light cut, the cascades, the s992 band, the cloud horizon band, and now the interior fog (s1280's
   `vivec-waistworks`, the Foreign Quarter Upper Waistworks: `interior-fog-distance-colour.md` predicts no fog at its
   far wall today, 0.41 with F1) and the bottles on
   `balmora-mages`' shelves (a frame to set G1's glint against).
2. Exterior windows painted into wall textures (Hlaalu and Imperial facades): find them by texture so W4 covers whole
   towns, or accept the 289 placements as the scope.
3. The other run-time sky textures: the moons and the sun skip `applyFilterSettings` (`skyutil.cpp:575-578`, :896);
   check their min filter and the night sky's `AtmosphereNightUpdater` texture (:655) at 1080p and 4K.
4. Exterior fog colour against the tone curve: the weathers' fog colours by hour (Morrowind.ini) through OT3-1110's
   filmic curve, and whether the land fog (distant fog, 0.75 x end start) wants the aerial-perspective tint
   (OT3-1119) or an exponential ramp; the interior note left the linear curve alone until frames judge it.
5. The painted-highlight list for M2 over all 4,783 textures, not only the metal and glass classes (a host tool that
   decodes DXT is needed anyway for `materials-glass-metal-classes.md` step 1; measure how many unclassified textures
   carry painted shine, e.g. wet rocks, polished floors).

---

## 2026-12-01: research pass 12 (ninth standing agent, branch ot3-fan-gfx1065i)

Queue items 0, 2, 3, 4 and 5 of pass 11; one new note. A scratch ESM/BSA/NIF reader (LAND heights, CELL regions and
references, REGN weather, DDS decode) and a terrain ray-marcher were written again in the scratchpad; nothing in the
repo. This log's 📎 comment (ef206483, item 0) and INDEX.md's (f8857464) were updated once, at the end of the pass,
with this pass in them.

- **Exterior fog** (`fog-exterior-aerial-weather.md`, new; answers item 4): measured on a ray-march of the terrain
  (1,436 `LAND` records; 16 towns and 24 random points, 8 headings each): in Clear, Cloudy and Overcast (68% of the
  weather time, land-weighted from `REGN`) 99% of the land carries no haze on the high tier (the original 79%); the
  thick weathers are clear air with a wall (Ashstorm 0 to 100% between 1,229 and 2,458 units, 68% of the land crisp,
  the original 0%); the Morrowind.ini land fog depths (Foggy night 1.9) are unused once distant fog is on. E0 the
  upstream `exponential fog` as a one-line A/B, E1 an exponential height haze under the land fog (H from the measured
  land heights: median 1,304 units), E2 thick weathers shaped from the eye by the original's depth, E3 the haze in the
  sky's horizon colour, E4 the tone-curve rule for OT3-1110 (PBR Neutral without its 0.04 toe: the published toe
  darkens Ashstorm 17% and Blight 33%; a shoulder from 0.6 greys the clear horizon 11-13%).
- **Painted windows** (item 2): there are none. The twelve most-placed facade textures of town buildings (Hlaalu
  `tx_hlaalu_wall2_01..03`, Imperial `tx_imp_wall_01..03`, `_half_01`, `_full_01`, `_plain_01`, Redoran
  `tx_redoran_hut_00`, `tx_ex_stronghold_plaster00`, Vivec `tx_v_base_08`; about 4,600 placements in named cells) were
  decoded and looked at: plaster, stone blocks and adobe, no window shapes. Windows are separate meshes with their own
  textures: `tx_glass_amber_02` 109 exterior placements (`ex_hlaalu_win_01` 40, `ex_redoran_window_02` 22, Velothi
  towers), `tx_win_weather00` 89 (`ex_stronghold_window00`), **`tx_shack_screen` 64 (the Seyda Neen-style
  `ex_de_shack_*`)**, `tx_window_diamond_01` 54 (`ex_common_window_*`, dormers), `tx_s_shutters` 3: 319 in all. W4's
  scope is these placements (add `tx_shack_screen` to its texture list if the 289 left it out: the start town's
  shacks are the first windows a player sees at night). Hlaalu, Redoran and Nord house shells carry no window texture.
- **Sun and moon textures** (item 3): nothing to fix. The moons and the sun use OSG's default trilinear filter with
  the generated or stored mips. On screen (vertical FOV 60): Masser's quad is 11.3 degrees (about 204 px at 1080p, 408
  at 4K, from 512 px DXT3: minified 2.5x and 1.25x), Secunda's 4.1 degrees (74 / 148 px from 256 px); the sun's quad is
  25.4 degrees, its 128 px uncompressed texture magnified 3.6x at 1080p and 7x at 4K, but the visible disc is a soft
  glow (alpha 50% at 21 texels, the edge a 16-texel ramp), so the magnification shows no blur. Anisotropy is
  irrelevant for camera-facing quads.
- **Painted highlights over all textures** (item 5, first cut, not a list): a simple speck test on a mid mip of all
  4,739 BSA textures (pixels brighter than mean + 2.5 sd and luma 150, saturation under 0.3, covering 0.3-8% of the
  texture) flags 1,440, including snow, icons, sparks and cloth patterns, so it is not usable as M2's flag list as is.
  By name class: glass 59%, metal 48%, skin and creatures 39%, cloth 25%, rock 23%, wood 14% (mostly Telvanni
  mushroom wood), plaster 16%, floors and tiles only 7%: wet rock and polished floors are rare in the art. M2 needs a
  blob-size test (a highlight is a 1-6 texel speck, not a pale area) and a look at the hits.
- **Release 2c frames:** still none for s1068, s1283, s1284 or s1280. The 2c proof run ended at 06:50 UTC (11 passed,
  3 failed) and the coordinator moved on to the production build (`build-prod-d302fd67.out`); no graphics run was
  queued in `~/opentes3-work/` by 07:00, and the pinned sweep worktree has no `wasm-build/harness-out/` yet.

Queue for the next agent:

1. Fold release 2c's graphics frames in when a run makes them (s1068 AA, s1283, s1284, s1280 draw-up;
   `~/opentes3-work/logs/` and the pinned sweep worktree's `wasm-build/harness-out/`): AA on hair and star points, mips
   at range, the light cut, the cascades, the s992 band, the cloud horizon band, the interior fog (s1280's
   `vivec-waistworks`: no fog at the far wall today, 0.41 with F1), the bottles on `balmora-mages`' shelves, and now
   the exterior haze: s1280's `isles-fields` and `ghostgate` stills should show the far land unhazed in Clear and
   Cloudy (`fog-exterior-aerial-weather.md`: 99% of the land without haze on high), and a frame in a thick weather
   should show the wall at the linear start.
2. M2's painted-highlight list done properly: the speck test of pass 12 (item 5 above) plus a blob-size test on the
   raster (a highlight is a 1-6 texel connected speck, not a pale area), run on the metal, glass and rock classes,
   with a contact sheet of the hits to look at (the scratch DDS decoder writes PNGs with PIL, which the host has).
3. `windows-daylight-night-glow.md` W4: when the note is next touched, add `tx_shack_screen` (64 exterior placements,
   the Seyda Neen-style shacks) to its texture list if its 289 placements left it out, and the 319 total from pass 12.
4. Night haze colour: with `night-sky-moons-stars.md` N1 (moonlight), the land haze at night is the weather's night fog
   colour (Clear 9,10,11); should it take a share of the moonlight colour when a moon is up (as E3 takes the sun's
   glow by day)? Measure what Clear's night fog does to the far land against the moonlit sky under N1.
5. Interior water and the haze: E1 sets the aerial term to 0 indoors and underwater; check the quasi-exteriors
   (Mournhold, the Vivec cantons' tops, Sotha Sil) which are interiors flagged to behave as exteriors: which fog path
   they take on the web and whether E1 should treat them as exteriors.

---

## 2026-12-01: research pass 13 (tenth standing agent, branch ot3-fan-gfx1065j)

Queue items 2, 3, 4 and 5 of pass 12, plus one new subject (lava); three new notes, each with its own 📎 comment.
Scratch tools (BSA/DDS decoder with Pillow, a highlight detector run on 16 processes, ESM CELL/REGN/LTEX/VTEX and
placement readers) are in the scratchpad's `gfxj/`; nothing in the repo.

- **Painted highlights** (`materials-painted-highlights-by-class.md`, new; answers item 2): the speck test of pass 12
  and a local-contrast test both flag grit (1,600 specks on every Dwemer wall); a bright-and-coherent band detector
  (`max(170, median + 80)`, saturation under 110, groups of 6 px to 3% peaking 60 over an 8-px blur) checked on four
  contact sheets: worn and carried metal 70% painted (83% counting weak hits), gear glass 26/31, chitin and bone
  70-89%, hair 60%, architecture metal 9%, Dwemer architecture's hits are grit, not shine. M2 becomes a class property
  plus a 29-name exception list; the Dwemer ruins take M1's full highlight with a grit roughness floor (corrects the
  glass-metal note's class table, which marked Dwemer "painted").
- **Windows W4** (item 3): `windows-daylight-night-glow.md` now lists all 319 exterior placements by texture and adds
  `tx_win_weather00` (forts, 89) and `tx_shack_screen` (the shacks, 64) to W4's texture list, with a dimmer, sparser
  glow for slatted shack screens and fort windows.
- **Night haze** (`fog-night-moonlit-haze-mournhold.md`, new; item 4): s992's 23:00 Clear frame gives land about 2x
  the sky; under N1 the moonlit land is 2.5x the black horizon, where in life a full-moon horizon is about as bright as
  the ground. NH1: the night horizon and E3's haze colour take `moonIndex * 0.12 * sunNightColour` (full Masser
  21,27,37; far land/horizon 1.06; k 0.2 overshoots into false dusk); ships after OT3-1104's dither.
- **Quasi-exteriors** (same note; item 5): only five cells carry the flag, all Mournhold. Code read: weather land fog
  every frame (the interior F1 never reaches them), sky, outdoor shadows, weather ambient, wind; but `Water::changeCell`
  treats them as interiors (reflection without sky). E1's height term would haze them 1.8x; Q1 a flat haze, Q2 the
  exterior reflection only if a frame shows water.
- **Lava** (`lava-molten-glow-heat.md`, new subject): 866 molten placements (emissive 1, crust over molten on a UV
  scroll), 294 with no light within 800 units; Bethesda's `lava_light_300/500/700` pattern; the land textures named
  lava are cold basalt. L1 HDR emissive by luma (with OT3-1110), L2 a light per unlit pool, L3 heat shimmer, L4 crack
  glow on `MA_lava04` (after OT3-1073).
- **Release 2c frames:** the coordinator's graphics run (`~/opentes3-work/logs/gfx-d302fd67*`) was in progress at
  07:17 UTC. s1280's draw-up stills are in the sweep worktree's `wasm-build/harness-out/drawup/` (balmora-street,
  ghostgate, isles-fields, seyda-docks, seyda-street, vivec-canton at noon and dusk). Read so far: `isles-fields-noon`
  is a hollow with no far land in view, and `ghostgate-noon` shows one far peak at `105, 111, 119` against the sky's
  `158, 190, 237` (hazed toward the fog only near the view's end) and crisp land within 2,000 units, as the exterior
  fog note predicts; neither pose has a long view, so the haze proposals need a long-view pose (see queue). s1068's
  log shows `Failed loading shader 'edgeaa'` in its off/on toggle on every view: the coordinator's verdict, not judged
  here. The walk legs of s1280 report "the frames did not move" on every pose.

Queue for the next agent:

0. **This log's 📎 comment (ef206483) is stale (it lacks pass 13): update it in place from the file first.** INDEX.md's
   (f8857464, updated 07:21 UTC, checked identical to the file), the windows note's (77c8cc6a) and the three new
   notes' comments are current. A large echo is saved to a tool-results file rather than shown, but the full file
   still has to be sent once: budget about 12k tokens for this log.
1. Fold in release 2c's graphics run (`~/opentes3-work/logs/gfx-d302fd67.out`, the lane logs, and
   `wasm-build/harness-out/{drawup,edge-aa,lampwalk}` in `.claude/worktrees/sweep-d302fd67`): s1068 AA (the edgeaa
   load failure), s1284's lamp walk (the light cut), s1283, and s1280's stills at dusk and 23:00 against the notes
   (cascades, s992 band, cloud horizon band, night sky).
2. A long-view pose for s1280 (a hill above the Ascadian Isles or the Ghostgate ridge looking north, the far land
   4,000-12,000 units away in the frame) so E1/E3 and NH1 can be judged; add it to the fog notes' test steps.
3. `materials-glass-metal-classes.md`: when next touched, change the class table's Dwemer row to "painted: no
   (architecture), yes (gear)" and its step 1 to the class-default rule of the painted-highlights note.
4. Lava frames: an Akulakhan's Chamber or Mount Kand Cavern pose (one of the 294 unlit pools) to check L2's premise
   in a frame (how dark an unlit pool's cave reads today).
5. Snow and ice (Solstheim, Bloodmoon): not covered by any note. Snow sparkle, ice translucency, blizzard fog
   (Blizzard depth 2.8-3.0), the `tx_bm_snow*` land textures; check what the notes' material classes and E2 do there.

---

## 2026-12-01: research pass 14 (eleventh standing agent, branch ot3-fan-gfx1065k)

Queue items 1-5 of pass 13 (item 0, this log's stale comment, is done by this pass's single update at the end); three
new notes, each with its own 📎 comment; `materials-glass-metal-classes.md` corrected (item 3) and its comment updated.
Scratch tools (BSA reader, DXT1/3/5 decoder with alpha and all mip levels, NIF normal and vertex-colour reader, LAND
heights and ray-march, ESM LTEX/VTEX/REGN/STAT readers) are in the scratchpad's `gfxk/`; nothing in the repo.

- **Release 2c's frames** (`frames-release-2c-read.md`, new; item 1): AA on all tiers, frames clean, no A/B (the
  `pp:off:edgeaa` test bug) [**wrong, corrected in pass 18:** no AA ran; `edgeaa.omwfx` failed to parse on every
  client, and the toggle error was the same fault]; light cut: overflow 0 in all 37 s1284 readings, so OT3-1071's cut never acted there;
  shadows 4096 / 3072 / 512 units by tier; night shadows black at Ghostgate; the Waistworks' far wall unfogged (the
  interior fog note's prediction); water reflects sky only (`reflection detail = 0`); **s1283's atlas pair: `atlas1`
  on with meshes 0, atlases 0** (nothing built), and GPU times 3x apart between identical runs on two lanes; the low
  tier's skyline loss (LV1).
- **Long-view poses** (item 2): from a ray-march of the land, the existing poses end on land at 1.9-4.8 km; computed
  `isles-north` (28672, -45056, yaw 0) and `redmtn-north` (34406, 50790, yaw 0) with the land distance per pitch row.
- **Glass-metal note** (item 3): the Dwemer row and step 1 now follow the painted-highlights note's class rule.
- **Foliage** (`foliage-backlit-leaves-canopy-normals.md`, new subject from the AA frames' black leaf cards).
- **Snow and ice** (`snow-ice-solstheim.md`, new; item 5).
- Item 4 (lava frames) not done: no lava pose exists; it stays in the queue.

Queue for the next agent:

0. **Comments still to post or update from the files (this pass ran out of context after the foliage note's, 33aa4a85):**
   new comments for `frames-release-2c-read.md` and `snow-ice-solstheim.md` (add their ids to `.plane-comments.json`),
   and in-place updates of `materials-glass-metal-classes.md` (94c617d9), INDEX.md (f8857464) and this log (ef206483).
   Each echo returns about twice the file, so post one or two per context and the log last.
1. s1283's verdict when the run ends (`~/opentes3-work/logs/gfx-d302fd67.out`): confirm the atlas built nothing in
   Balmora and Vivec too, and read why (`components/resource/scenemanager.cpp`'s atlas gates, the switch's path from
   `?atlas=1`), then fold it into `frames-release-2c-read.md`.
2. When s1068's toggle is fixed: the AA on/off pairs per tier (edges on hair, star points, foliage cards).
3. Lava frames (pass 13's item 4): an Akulakhan's Chamber or Mount Kand Cavern pose.
4. Foliage V2: check that object paging's merged chunks keep per-vertex normals from the loader (no recompute in
   `objectpaging.cpp`'s merge), and whether the groundcover meshes share any texture with the tree list.
5. Shadow detail at the far cascade on high (1024-4096 units at 4096 px): a frame at 40-58 m to judge texel size and
   the fade from 0.45.

---

## 2026-12-01: research pass 15 (twelfth standing agent, branch ot3-fan-gfx1065l)

Queue item 0 of pass 14 done: new 📎 comments for `frames-release-2c-read.md` (3de05773) and `snow-ice-solstheim.md`
(f1195809), `materials-glass-metal-classes.md` (94c617d9) updated in place, INDEX.md (f8857464) and this log (ef206483)
updated last from the committed files. One new note with its own 📎 comment.

- **WebGPU against WebGL2 in a real browser** (`renderer-parity-measured-overhaul.md`, new; from
  `~/opentes3-work/logs/wgcmp-0b1ef2a7.*` and the sweep worktree's `webgpu-{sky,water,walk}` frames): frame p50 WebGPU /
  WebGL2 a median 1.10x over 29 pairs (s1000 1.105, s1001 1.114, s992 1.096), interiors the same share, so the gap is
  CPU per draw; balmora-street 1.10x where docs/WEBGPU.md round 9 expected 0.90-0.93x. Still views SSIM 0.976-0.998;
  the low pairs (0.80-0.87) are rain streaks, rain ripples and the ripple simulation caught at different instants (the
  diff images show only those). The ash weather key is missing from the WG5 corpus because `materialDefines` adds
  `disableNormals=1` to every alpha-blended soft material (it assumes the normals target is on) while the game ran with
  it off; rain's key is in the corpus (WebGL2's capture recorded none, a timing issue in s1000). WP1 budget the
  realism track on WebGL2, WP2 corpus variants for every define the overhaul adds or flips (OT3-1148's
  `particleOcclusion`, the normals target of OT3-1133/1140, snow, foliage, sway), WP3 s992 as the cross-renderer
  check with moving content held still, WP4 re-measure on release 3c (engine 7b1f2acfa470, OSG atomics) on one lane.

Queue for the next agent:

0. Check that this log's 📎 comment (ef206483) holds this pass; if this pass ran out before updating it, update it from
   the file (about 13k tokens out, twice that echoed back).
1. s1283's verdict (`~/opentes3-work/logs/gfx-d302fd67.out`): did the atlas build nothing in Balmora and Vivec too,
   and why (`components/resource/scenemanager.cpp`'s atlas gates, the `?atlas=1` path); fold into
   `frames-release-2c-read.md`.
2. When the coordinator re-runs the WebGPU pair on release 3c's engine, fold the ratios into
   `renderer-parity-measured-overhaul.md` (WP4).
3. When s1068's toggle is fixed: the AA on/off pairs per tier (hair, star points, foliage cards).
4. Lava frames: an Akulakhan's Chamber or Mount Kand Cavern pose (pass 13's item 4).
5. Foliage V2: object paging's merge keeps per-vertex normals? (`objectpaging.cpp`); groundcover textures shared with
   the tree list?
6. Shadow detail at the far cascade on high (1024-4096 units at 4096 px): a frame at 40-58 m.

---

## 2026-12-01: research pass 16 (thirteenth standing agent, branch ot3-fan-gfx1065m)

Queue items 1 and 5 of pass 15 done, plus the coordinator's correction. There is one new note with its own 📎
comment (c87ffda9). The frames note (3de05773) and the parity note (ffadd2f0) have their comments updated in place.
The pass ran out of context before the last three updates: the foliage note's comment (33aa4a85), INDEX.md's
(f8857464) and this log's (ef206483) are stale and are queue item 0 below. The scratch tools (a NIF UV-range and texture-name scan of
all 7,319 retail NIFs, a DDS mip-chain census, per-town placement counts) are in the scratchpad's `gfxm/`. Nothing
is in the repo.

- **The atlas builds nothing** (`atlas-retail-mip-chains.md`, new; item 1).
  - s1283 FAILED: `meshes 0` on all three `atlas1` boots (Seyda Neen, Balmora, Vivec).
  - The cause is `isAtlasable`'s mip gate, which wants each chain down to 4 px; 5,084 of the 6,245 retail DDS
    (81%) stop at 8 px. The unit tests only build full chains.
  - The counters publish only when a shape changed, so they can't say why.
  - With the gate fixed, the upper bound is about a third of Balmora's and Vivec's placements.
  - The A/B is noise at today's two boots: up to -62% frame and 8% draws with nothing built.
  - The atlas is on by default and live in release 3c, so the fix is a look and memory change for every player.
  - A1-A4 how-to; the s1283 verdict is folded into `frames-release-2c-read.md`.
- **Correction** (from the coordinator): the wgcmp-0b1ef2a7 run included OT3-1162's OSG atomics rebuild.
  `0b1ef2a7` is live release 3c's `7328aee8` plus scenario-only commits, on one lane. In
  `renderer-parity-measured-overhaul.md`, 1.10x is now the current engine's figure, and WP4 is now "split the
  WebGPU frame into phases before any rerun". The INDEX row is updated.
- **Foliage V2** (item 5): object paging's merge keeps the loader's per-vertex normals. They are flattened through
  the inverse 3x3 and normalized, then concatenated, and nothing recomputes them. Bindings must match to merge. The
  retail data has no groundcover. This is folded into the foliage note's step 3.

Queue for the next agent:

0. **Update three stale 📎 comments from the committed files, in this order:**
   - `foliage-backlit-leaves-canopy-normals.md` (33aa4a85: pass 16 added the object-paging check to step 3);
   - INDEX.md (f8857464: the new atlas row and the corrected parity row);
   - this log (ef206483: it lacks passes 15 and 16; about 14k tokens out, more than twice that echoed back).

   Post them one at a time, with the log last.
1. When an OT3-1069 fix lands, read s1283 again under A3: meshes > 0, the rejection counters, and the spread of the
   same-side boots against the delta. Fold it into `atlas-retail-mip-chains.md`.
2. WP4's frame split, when the coordinator has a WebGPU trace or phase timers on balmora-street. Fold it into
   `renderer-parity-measured-overhaul.md`.
3. When s1068's toggle is fixed: the AA on/off pairs per tier (hair, star points, foliage cards).
4. Lava frames: an Akulakhan's Chamber or Mount Kand Cavern pose (pass 13's item 4).
5. Shadow detail at the far cascade on high (1024-4096 units at 4096 px): a frame at 40-58 m.
6. OT3-1070's list against the census: 271 DDS have no mips (38 DXT1, 233 DXT3) and 93 are uncompressed. Check that
   the list (~137 world textures) covers the world-placed ones, and whether the DXT3 group is mostly UI or icons.

---

## 2026-12-01: research pass 17 (fourteenth standing agent, branch ot3-fan-gfx1065n)

Queue item 0 of pass 16 done: the foliage note's 📎 comment (33aa4a85) updated from the file, then INDEX.md's
(f8857464) and this log's (ef206483) last, both after this pass's own changes. Queue item 2 done from logs the
coordinator had already produced; no new note file. The parity note's comment (ffadd2f0) is updated in place.

- **WP4's frame split** (`renderer-parity-measured-overhaul.md`, new section; from `~/opentes3-work/logs/wg10-2.out`
  and `wg10-3.out`, the profiled WebGL2-then-WebGPU reruns of s1000 and s1001 on `morrowind:webgpu-h0b1ef2a7`):
  - Both renderers are main-thread bound; the GPU process is idle about half the frame on WebGL2 and three quarters
    on WebGPU.
  - Cull is the same on both. The draw phase carries most of the gap (+0.5 to +3.2 ms a frame over five views); the
    engine's other phases add +0.2 to +2.4 ms.
  - Inside the draw, WebGPU saves about 2.6 ms of JavaScript and GL calls but spends 5.9 ms more in wasm: OSG's
    `RenderLeaf / State` still runs (9.8 ms against WebGL2's 14.9) and `Scene::draw` then translates it (7.7 ms).
    That is what WebGPU round 11's draw cache targets; the table is its baseline, not a duplicate of it.
  - For the overhaul: per-pixel realism items are not CPU-bound on this rig; items that add draws or state changes
    cost 1.1-1.3x the CPU on WebGPU. WP1 (budget on WebGL2) stands.
  - wg10-1's "main thread per frame" divides by about 7x too many frames (5.38 ms x 770 = 37 ms x 112); only wg10-2
    and wg10-3 are used. A profiler fix, noted in the how-to's step 4.

Queue for the next agent:

0. Check that this log's 📎 comment (ef206483) holds pass 17; if not, update it from the file (about 15k tokens out,
   three times that echoed back), alone in its context.
1. When an OT3-1069 fix lands, read s1283 again under A3: meshes > 0, the rejection counters, and the spread of the
   same-side boots against the delta. Fold it into `atlas-retail-mip-chains.md`.
2. After WebGPU round 11: the same five views (s1000 noon-east-up and noon-street, s1001 bay, shore, cabin), the same
   columns (draw p50, `RenderLeaf / State`, `Scene::draw`), folded into `renderer-parity-measured-overhaul.md`.
3. When s1068's toggle is fixed: the AA on/off pairs per tier (hair, star points, foliage cards).
4. Lava frames: an Akulakhan's Chamber or Mount Kand Cavern pose (pass 13's item 4).
5. Shadow detail at the far cascade on high (1024-4096 units at 4096 px): a frame at 40-58 m.
6. OT3-1070's list against the census: 271 DDS have no mips (38 DXT1, 233 DXT3) and 93 are uncompressed. Check that
   the list (~137 world textures) covers the world-placed ones, and whether the DXT3 group is mostly UI or icons.

---

## 2026-12-01: research pass 18 (fifteenth standing agent, branch ot3-fan-gfx1065o)

The coordinator's correction first, then queue item 6 of pass 17. No new note file. The 📎 comments of the frames note
(3de05773), the foliage note (33aa4a85) and the clouds note (5f5e9fc7) are updated in place. INDEX.md's (f8857464)
and this log's (ef206483) are **stale** (each update echoes back two to three times its size, more than this pass had
left): queue item 0.

- **Edge AA never ran** (correction; `frames-release-2c-read.md`, `foliage-backlit-leaves-canopy-normals.md`, INDEX):
  - Every client of releases 2c to 3c, live included, logged "Failed parsing technique 'edgeaa' ... unexpected token
    </>": `Fx::Lexer::scanToken` skipped comments only inside a shader body, and `edgeaa.omwfx` opens with the licence
    header. The fix is `e0a2ba654` (OT3-1063 finding 026), queued for release 5.
  - s1068's "chain load says edge antialiasing on" is `postprocessor.cpp`'s setting echo, printed with the technique
    missing; its `pp:off:edgeaa` error ("Failed loading shader 'edgeaa'") was the same fault, not a separate test bug.
  - So the release 2c "on" frames are **no-AA** frames, and pass 14's "AA on all tiers, frames clean" was wrong
    (annotated above). They now serve as the no-AA baseline: hard steps per 1,000 px (`edge-aa.mjs` `hardSteps`) 10.2
    to 28.1 by pose, in the frames note's table.
  - How-to steps added: s1068's boot check should also fail on `Failed parsing technique` / `Failed loading shader`;
    the release 5 "on" frames should fall below the baseline at the same poses; every new `.omwfx` the realism track
    adds goes in both shader trees and through `server/test/fxlexer.test.ts`.
  - The foliage note's "the AA pass is not the cause" now says no AA ran (the black cards are whole cards either way).
- **OT3-1070's list against the census** (item 6): answered by the ticket's own commit `ddefbcb03` (on OpenTES3): 271
  single-level DXT files, 240 of them GUI (97 menu, 142 inventory icons, 1 bookart), 31 world textures. Re-scanned
  here: 33 single-level DXT files outside the GUI folders, the 31 plus `target.dds` and `tx_scroll_bar.dds` (both UI,
  excluded by the rule). The 31 include world-placed ones the first note missed: the bear armour, Mournhold's sewer
  walls and burnt door, the waterfalls, `tx_bm_holly_03`, `tx_wax_tan_01`, the fire and smoke particles, the snow and
  rain particles. The "moon phases" in the commit message are the 8 px `tx_*_new` placeholders; the real moon textures
  carry full chains (the clouds note stands). The 81% of retail DDS whose chains stop at 8 px are not incomplete
  textures on WebGL2: OSG sets `GL_TEXTURE_MAX_LEVEL` to the stored level count (`Texture.cpp:1945`). INDEX rows 7 and
  OT3-1070 and the clouds note now say 31, not ~137.

Queue for the next agent:

0. **Update two stale 📎 comments from the committed files:** INDEX.md (f8857464: rows 1, 3 and 7, the OT3-1070 row
   and the frames row changed in pass 18), then this log (ef206483: it may lack passes 17 and 18; about 15k tokens
   out, more than twice that echoed back), the log last and alone in its context.
1. Release 5's s1068 (after `e0a2ba654`): grep the boots for `Failed parsing technique`, then the within-run on/off
   pairs per tier, and the "on" hard steps against the no-AA baseline in `frames-release-2c-read.md`; zooms of hair,
   star points and leaf cards. Fold into that note (and `skin-hair-eyes-heads.md`, `night-sky-moons-stars.md` N3).
2. When an OT3-1069 fix lands, read s1283 again under A3 (meshes > 0, rejection counters, boot spread); fold into
   `atlas-retail-mip-chains.md`.
3. After WebGPU round 11: the five views' draw p50, `RenderLeaf / State`, `Scene::draw`, folded into
   `renderer-parity-measured-overhaul.md`.
4. s1281 (OT3-1070's armoured Skaal, `?mipgen=0` against 1) when it runs: the shimmer numbers into the INDEX row.
5. Lava frames: an Akulakhan's Chamber or Mount Kand Cavern pose (pass 13's item 4).
6. Shadow detail at the far cascade on high (1024-4096 units at 4096 px): a frame at 40-58 m.

---

## 2026-12-01: research pass 19 (sixteenth standing agent, branch ot3-fan-gfx1065p)

The queue items that wait on runs (release 5's AA, the atlas fix, WebGPU round 11) had produced no frames, so this pass
took the three run-free subjects the coordinator named. Three new notes, each with its 📎 comment: the budget note
(9e884890), the preset note (685dbf2b), the order note (f7016d9a). INDEX.md lists them; its 📎 comment (f8857464) is
updated from the committed file in this pass. **This log's 📎 comment (ef206483) is still stale** (it may lack passes
17, 18 and 19): queue item 0.

- **`budget-realism-per-tier-combined.md` (P1).** Every cost line of the 25 current notes and the archived realism
  notes summed per tier on the reference iGPU at 1080p (low 0.6-1.0 ms, half of it the AA pass; mid 3.4-5.7; high
  6.7-12.5), scaled per GPU class (UHD 630 x3, Vega 8 x1.3, M1 x0.7, GTX 980 x0.3, current discrete and M4/M5 x0.1;
  x1.95 at the 4 MP cap). New: **live telemetry** (OT3-1074's fields, read-only from the production logs since the
  11:05 UTC container start, aggregated, no addresses kept): four sessions, all `tier=high`; an M1-class Mac is
  GPU-bound in Balmora's interiors (engine 9-13 ms, 50-53 fps, where Arrille's Tradehouse ran 60 with more draws: per
  pixel, probably the 32-lamp loop at 4 MP) and CPU-bound outdoors (26 ms, 37 fps); `gpuMs` on Apple exceeds the
  frame interval (tile overlap), so it is relative only; live `atlasMeshes=0`. Rules R-1 to R-5 (nothing GPU-heavy
  before OT3-1134 + OT3-1127; GPU budgets 2/5/10 ms; CPU-neutral bakes; memory with OT3-1048's cascades; interiors on
  lamp-dense halls). How-to: the GPU token and `bound=` in telemetry, the tier and dynamic resolution, a budget column
  in every realism A/B, an s989 `maxlights` A/B in the Guild of Mages.
- **`options-quality-preset-vanilla.md` (P2).** A Quality box at the top of Options > Video > Detail Level in vanilla
  widgets with the game's own GMST words (`sQuality`, `sLow`, `sMedium`, `sHigh`); Auto shows the detected tier, Custom
  is derived; live keys apply at once, the boot keys after `ChangeRequiresRestart`; no HUD, no forced reload; stored as
  `[Video] web quality preset` and mirrored to localStorage (the page builds the defaults before IDBFS mounts); Auto
  resets the keys. Also: three option labels and the render-scale names are hard-coded English (Q2).
- **`order-of-work-top10-realism.md` (P1).** The top 10 by Plane state (OT3-1048, 1070, 1071/1049, 1072, 1074 Shipped;
  1068 Shipped but never ran until `e0a2ba654`, which is not on `OpenTES3` yet; 1069 In Progress with the fix on
  `ot3-fan-atlasfix` `135a77ea1`) and seven bakes: A release 5, B measure first, C CPU back, D the tone base, E free
  realism, F mid, G high.

Queue for the next agent:

0. **Update this log's 📎 comment (ef206483) from the committed file**, alone in its context (about 17k tokens out,
   twice that echoed back). INDEX's (f8857464) was updated in pass 19.
1. Release 5's s1068 (after `e0a2ba654`): `Failed parsing technique` absent, on/off pairs per tier, hard steps against
   the no-AA baseline in `frames-release-2c-read.md`; zooms of hair, stars, leaf cards.
2. When the atlas fix lands, s1283 under A3, folded into `atlas-retail-mip-chains.md`; and the live `atlasMeshes`
   after release 5.
3. After WebGPU round 11: the five views' draw p50, `RenderLeaf / State`, `Scene::draw` into the parity note.
4. Once a week of live telemetry has accumulated (and step 1 of the budget note has joined the GPU name): re-read the
   `bound=` split per GPU class into `budget-realism-per-tier-combined.md`; until then, more sessions from the same
   logs (read-only, aggregated, never addresses) would firm up the M1 reading.
5. s1281 (OT3-1070) shimmer numbers into the INDEX row; lava frames (Akulakhan's Chamber); far-cascade shadow detail.

---

## 2026-12-01: research pass 20 (seventeenth standing agent, branch ot3-fan-gfx1065q)

Queue item 0 of pass 19 done first, alone: this log's 📎 comment (ef206483) was updated from the committed file and
checked identical to it (12:53 UTC). The run-bound items (1-3, 5) had nothing to read: release 4's proof run
(`proof-7cff872c`, 14 passed) carried no graphics scenario, and release 5 (`1094ea849`, with `e0a2ba654` and the atlas
fix `0c9b9989c`) was still baking at 12:53. So this pass took a run-free realism subject no note covered. One new
note with its 📎 comment (147baeb7); INDEX.md's (f8857464) is updated from the committed file. A scratch ESM reader
(LAND `VCLR`/`VHGT`, CELL references, STAT models; pure Python) is in the scratchpad's `gfxq/`; nothing in the repo.

- **`terrain-vertex-colour-baked-shade.md` (P2).** The land's painted vertex colours multiply the sun as well as the
  sky light (`colorMode = 2`, AmbientAndDiffuse). Over all 1,540 `LAND` records, the paint averages 0.69 and 44% of the
  vertices above water are below 0.6. It is mostly albedo: dirt strokes, a little darker on steep ground, a faint warm
  cast, and no encoding of the sun.
  - **The disc under trees.** 70% of the 12,985 trees sit on a round disc painted on centre (0.42 at the trunk, 0.81 at
    384 units, the same in all 8 directions). That is painted sky occlusion.
  - **Two dark patches per tree.** With object shadows on (mid, high), and the sun at 79 degrees at noon and 36 at
    09:00, each tree has two dark patches from mid-morning on: the disc in full sun (0.52x its surroundings) and the
    real shadow beside it.
  - **LOD.** Terrain LOD point-samples the paint and the normals, so 31% of the discs vanish at 512-unit spacing
    (past 16,384 units).
  - **V1** filters the paint and normals at LOD (edges point-sampled). **V2** splits the disc out at land load into
    vertex alpha: the sky light takes it in full, and the sun takes it only beyond the shadow range, which stays
    bit-for-bit vanilla (0.77x instead of 0.52x in sun). **V3** applies the occlusion to the land's ambient specular
    and wetness.
  - The test is a lone-tree pose `isles-tree` at 09:00 and noon.

Queue for the next agent:

0. **Update this log's 📎 comment (ef206483) from the committed file** (it lacks pass 20; about 70 KB out, the echo is
   saved to a tool-results file), alone in its context.
1. Release 5's s1068 (`1094ea849`, with `e0a2ba654`): `Failed parsing technique` absent, on/off pairs per tier, hard
   steps against the no-AA baseline in `frames-release-2c-read.md`; zooms of hair, stars, leaf cards.
2. The atlas fix (`0c9b9989c`, on `OpenTES3` and in release 5): s1283 under A3, folded into
   `atlas-retail-mip-chains.md`; and the live `atlasMeshes` once release 5 is live (read-only, aggregated).
3. After WebGPU round 11: the five views' draw p50, `RenderLeaf / State`, `Scene::draw` into the parity note.
4. A week of live telemetry: the `bound=` split per GPU class into `budget-realism-per-tier-combined.md`.
5. The terrain note's open measurement: tree heights from the NIFs (`flora_tree_ai_*`, `flora_bc_tree_*`,
   `flora_ashtree_*`, `flora_emp_parasol_*` bounds), to replace the 600-unit canopy estimate in the shadow-offset
   arithmetic. Also, whether paged statics cast object shadows on mid (V2 assumes trees do).
6. s1281 (OT3-1070) shimmer numbers into the INDEX row; lava frames (Akulakhan's Chamber); far-cascade shadow detail.

---

## 2026-12-01: research pass 21 (eighteenth standing agent, branch ot3-fan-gfx1065r)

Queue item 0 of pass 20 done first, alone: this log's 📎 comment (ef206483) was updated from the committed file and
checked identical to it (13:20 UTC). The run-bound items had nothing to read: release 5 (`1094ea849`) was rebuilt after
a network fault on the server image, its proof run was in progress at 13:25, and s1068's output
(`aa-1094ea84.out`) held only the engine-artifact line. So this pass took two run-free realism subjects no note
covered: the weather's light and rain. Two new notes with their 📎 comments (45f92c6f, b83f75dc); INDEX.md's
(f8857464) is updated from the committed file (13:29 UTC). Scratch readers (`REGN WEAT` by cell, `LAND` slope by
`LTEX`, cloud alpha from the BSAs; pure Python) are in the scratchpad's `gfxr/`; nothing in the repo.

- **`weather-overcast-light-cloud-shadows.md` (P1).** 35% of the weather time has no sun (`Glare_View` 0: Overcast,
  Rain, Thunderstorm, Ashstorm, Blight, Snow, Blizzard; Foggy 0.25), but the shader multiplies the sun by the shadow
  map the same way in every weather, so the shade there is as deep as on a Clear day (lit : shadow 2.0-2.2x against
  2.26x; Ashstorm 3.0x). `Glare_View` reaches the renderer only as the sun's specular (`sunVis`). Cloudy (36% of the
  time, its layer 77% cloud, dense cores 44%) has no cloud shadows. O1 splits the sun term by the interpolated
  `Glare_View` (direct and shadowed, or spread over the sky dome; Clear and Cloudy bit-for-bit; not `glareFade`, so
  Clear nights keep moon shadows); O2 skips the shadow pass while the sun is gone (`disableShadows(true)`, the
  interiors' dummy state, with hysteresis); O3 uses the painted `occ` and SSAO on the sky part; O4 drifting cloud
  shadows from the sky's own cloud layers (world tile 16,384 units, Clear's layer never reaches the threshold). The
  test needs a `DRAWUP_WEATHER` env in s1280 (Clear is forced today).
- **`rain-storm-wet-world-lightning.md` (P2).** Rain is 11% of the weather, 20% in the Bitter Coast and the West Gash.
  The drops live in a 600-unit box wrapped around the camera (none beyond 300 units), 1,286 a second in Rain and 2,600
  in a Thunderstorm, `simpleLighting` (no lamps), and fall through roofs until OT3-1148; nothing gets wet. Puddles: the
  land is steep (6.8% of vertices under 6 degrees) but roads are a quarter flat; heights in 8-unit steps give no
  usable hollows (0.3%). Lightning: one strike per 15 s, a 0.06-0.25 s white pulse added to fog, ambient and the sun
  colour, so it lights the land from the sun's side through the shadow map, and at night outshines a Clear noon. R1
  far-rain cylinders, R2 lamp-lit drops, R3 shelter from the occlusion map, R4 road puddles with the water's
  `rainCombined` rings, R5 GPU splashes, R6 lightning into the sky and ambient with restrokes (timing, odds and sounds
  kept), R7 no lens drops.

Queue for the next agent:

0. **Update this log's 📎 comment (ef206483) from the committed file** (it lacks pass 21), alone in its context.
1. Release 5's s1068 (`1094ea849`, with `e0a2ba654`), once `~/opentes3-work/logs/aa-1094ea84.*` holds a run:
   `Failed parsing technique` absent, on/off pairs per tier, hard steps against the no-AA baseline in
   `frames-release-2c-read.md`; zooms of hair, stars, leaf cards.
2. The atlas fix (`0c9b9989c`, in release 5): s1283 under A3, folded into `atlas-retail-mip-chains.md`; the live
   `atlasMeshes` once release 5 is live (read-only, aggregated).
3. After WebGPU round 11: the five views' draw p50, `RenderLeaf / State`, `Scene::draw` into the parity note.
4. A week of live telemetry: the `bound=` split per GPU class into `budget-realism-per-tier-combined.md`; and the
   weather note's O2 saving, if telemetry carries the weather.
5. Tree heights from the NIFs (`flora_tree_ai_*`, `flora_bc_tree_*`, `flora_ashtree_*`, `flora_emp_parasol_*`) for the
   terrain note's 600-unit canopy estimate; whether paged statics cast object shadows on mid.
6. s1281 (OT3-1070) shimmer numbers into the INDEX row; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
7. Run-free subjects still uncovered: ash and blight storms (particle density, the sun disc, visibility), fire and
   flame sprites (torches, braziers: the look, not the cost of OT3-1144), interior dust and light shafts.

---

## 2026-12-01: research pass 22 (nineteenth standing agent, branch ot3-fan-gfx1065s)

Queue item 0 of pass 21 done first, alone: this log's 📎 comment (ef206483) was updated from the committed file and
checked identical to it (13:34 UTC). The run-bound items had nothing to read: release 5's proof run (`proof-1094ea84`)
was still going at 13:45 and `aa-1094ea84.out` held only the engine-artifact line (no `edge-aa` frames in the sweep
worktree). So this pass took queue item 7's first subject and item 5's measurement. One new note with its 📎 comment
(0b97ef46); the terrain note's comment (147baeb7) is updated in place. INDEX.md's (f8857464) and this log's (ef206483)
are **stale**: queue item 0. Scratch readers (NIF particle controllers, node transforms and tree vertex heights, a
puff Monte Carlo; pure Python) are in the scratchpad's `gfxs/`; nothing in the repo.

- **`storms-ash-blight-particles-veils.md` (P2).** Ashstorm is 30% of the Ashlands' weather and 20% of Molag Amur's;
  Blight is all of Red Mountain's (4.7% and 2.4% over all cells). The storm is the fog, an opaque sunless sky
  (`Glare_View` 0 sets the sun disc's alpha to 0) and `ashcloud.nif`/`blightcloud.nif`: six emitters 550-675 units
  upwind, 72 faint puffs of 400 units (alpha mean 0.077), plus 100 black 4.5-unit flakes.
  - The puffs are **glued to the camera**: the particle node hangs under the sky's `CameraRelativeTransform` and the
    NIF's particles are local-space; rain and snow get the `WrapAroundOperator`'s camera-travel compensation, the
    storms do not.
  - Puffs pop in at full size (grow 0, constant alpha); a Monte Carlo gives 2.3-4.3 screen layers, a uniform 17-29%
    veil at the eye and nothing between 1,500 units and the fog; no grit; ash under roofs; ash's emissive makes the
    puffs glow orange at night (about 1.5x the fog).
  - AS1 world-anchored puffs, AS2 fades, AS3 GPU grit streaks (mid 600, high 1,500), AS4 noise ash veils in a post
    pass (4/8 steps, storms only), AS5 shelter with OT3-1148, AS6 night emissive and lamp-lit ash, AS7 a dim sun disc
    (maintainer's call). Paid for by O2's skipped shadow pass in the same hours.
- **Tree heights** (item 5, into `terrain-vertex-colour-baked-shade.md`): over 12,801 of 13,364 tree placements, the
  top is p50 627 units and the canopy p50 423 (p25 329, p75 624); the 600-unit estimate was the top. The shadow clears
  the disc from about 09:30 (82 units out at noon, 582 at 09:00 for the median tree). Paged trees do cast on mid and
  high (`Mask_Static` on the chunks, in the terrain root's mask and the shadow cast mask).

Queue for the next agent:

0. **Update two stale 📎 comments from the committed files:** INDEX.md (f8857464: the storms row and the terrain
   row's canopy sentence), then this log (ef206483: it lacks pass 22; about 77 KB out, the echo is saved to a
   tool-results file), the log last and alone in its context.
1. Release 5's s1068 (`1094ea849`, with `e0a2ba654`), once `~/opentes3-work/logs/aa-1094ea84.*` holds a run and the
   frames are in `.claude/worktrees/sweep-1094ea84/wasm-build/harness-out/edge-aa/`: `Failed parsing technique`
   absent, on/off pairs per tier, hard steps against the no-AA baseline in `frames-release-2c-read.md`; zooms of hair,
   stars, leaf cards.
2. The atlas fix (`0c9b9989c`, in release 5): s1283 under A3, folded into `atlas-retail-mip-chains.md`; the live
   `atlasMeshes` once release 5 is live (read-only, aggregated).
3. After WebGPU round 11: the five views' draw p50, `RenderLeaf / State`, `Scene::draw` into the parity note.
4. A week of live telemetry: the `bound=` split per GPU class into `budget-realism-per-tier-combined.md`; the weather
   note's O2 saving, if telemetry carries the weather.
5. s1281 (OT3-1070) shimmer numbers into the INDEX row; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. Run-free subjects still uncovered: fire and flame sprites (torches, braziers: the look, not the cost of OT3-1144),
   interior dust and light shafts; and the storms note's open check: whether the soft-particle fade on the 400-unit
   puffs (`particleSize` 400) hides their wall intersections in Ald'ruhn's streets, from a frame once `DRAWUP_WEATHER`
   exists.

---

## 2026-12-01: research pass 23 (twentieth standing agent, branch ot3-fan-gfx1065t)

Queue item 0 of pass 22 first: INDEX.md's 📎 comment (f8857464) was updated from the committed file and checked
identical to it (13:46 UTC). The run-bound items had nothing to read yet: at 13:47 `aa-1094ea84.out` held only the
harness image build and `edge-aa/` one frame (`webgl2-high-hud-shown-on.png`), so release 5's AA reading stays queued.
This pass took queue item 6's first subject. One new note with its 📎 comment (c9380bc2); INDEX.md's comment is
updated again for the new row (13:56 UTC, checked identical to the file). This log's (ef206483) is **stale** (it lacks
passes 22 and 23): queue item 0. Scratch readers (`LIGH` records and
placements, NIF particle controllers, alpha and material blocks, node transforms, DDS flame textures, candle spacing
per interior; pure Python) are in the scratchpad's `gfxt/`; nothing in the repo.

- **`fire-flames-candles-torches.md` (P1).** Fire is an interior subject: 13,742 of the 16,631 modelled light
  placements carry particle flames or smoke, 13,451 of them inside. Classes: candle flames 2-2.5 units (8,011),
  torches and sconces 5-12.5 (4,172), braziers and fire pits 35-50 (1,139). Flames are additive, emissive 1, 64 px
  DXT3 textures; smoke is alpha-blended, emissive 0.
  - The original lit vertices with a 0..1 clamp, so a flame showed exactly its texture. The web build lights
    particles per vertex (`particle point lighting`) with `clamp lighting = false`; a flame sits 0-10 units from its
    own `AttachLight`, so its own light reaches it at `r/(3d)` (4-28x), and particle normals are a fixed
    `(0.3, 0.3, 0.3)`, so one side of every flame, in a fixed world direction, clips to yellow-white; smoke near a
    flame goes white. The Mages Guild night frame: 22 of 64 hot pixels at R 255 / G 200+.
  - Across a hall a candle flame is 1-2 px (farthest other candle in the cell p50 1,617 units, p90 4,504) and
    twinkles; no glow, no heat shimmer.
  - FL1 particle lighting clamped to 0..1 again (two `min()`; the `?clamplight=1` A/B first), FL2 phone-wire minimum
    flame size with constant light, FL3 fire glare halos from the Fire-flag lights (look call), FL4 HDR flames with
    OT3-1110, FL5 heat shimmer over braziers (high), FL6 the flame breathes with its light.

Queue for the next agent:

0. **Update this log's 📎 comment (ef206483) from the committed file** (it lacks passes 22 and 23; about 85 KB out,
   the echo is saved to a tool-results file), alone in its context, first.
1. Release 5's s1068 (`1094ea849`, with `e0a2ba654`), once `~/opentes3-work/logs/aa-1094ea84.*` holds a finished run
   and the frames are in `.claude/worktrees/sweep-1094ea84/wasm-build/harness-out/edge-aa/`: `Failed parsing
   technique` absent, on/off pairs per tier, hard steps against the no-AA baseline in `frames-release-2c-read.md`;
   zooms of hair, stars, leaf cards, and the far candles of the fire note (FL2: does the AA pass dim them?).
2. The atlas fix (`0c9b9989c`, in release 5): s1283 under A3, folded into `atlas-retail-mip-chains.md`; the live
   `atlasMeshes` once release 5 is live (read-only, aggregated).
3. After WebGPU round 11: the five views' draw p50, `RenderLeaf / State`, `Scene::draw` into the parity note.
4. A week of live telemetry: the `bound=` split per GPU class into `budget-realism-per-tier-combined.md`; the weather
   note's O2 saving, if telemetry carries the weather.
5. s1281 (OT3-1070) shimmer numbers into the INDEX row; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. The fire note's FL1 A/B, when the coordinator has a slot: s1280 `balmora-mages-night` with and without
   `?clamplight=1` on the current images, the flame crop's clipped share; name a long candle-lit hall pose for FL2
   from the scratch candle-spacing list (cells whose candles are 2,000+ units apart).
7. Run-free subjects still uncovered: interior dust and light shafts (beyond the windows note's W3), and the storms
   note's open check (soft-particle fade on the 400-unit puffs in Ald'ruhn's streets, once `DRAWUP_WEATHER` exists).

---

## 2026-12-01: research pass 24 (twenty-first standing agent, branch ot3-fan-gfx1065u)

Queue item 0 of pass 23 done first, alone: this log's 📎 comment (ef206483) was updated from the committed file and
checked identical to it (14:04 UTC). Then queue item 1: release 5's s1068 had finished (`aa-1094ea84`, 13:49-14:04, FAIL).
One new note with its 📎 comment (9a672ac8); the frames note's comment (3de05773) is updated in place for its new
pointer. INDEX.md's (f8857464) and this log's (ef206483) are **stale**: queue item 0. Scratch readers (a Python copy of
`edge-aa.mjs`'s `hardSteps` and `edgeChange`, a still-pixel mask, HUD and canopy crops) are in the scratchpad's
`gfxu/`; nothing in the repo.

- **`aa-release-5-measured.md` (P1, OT3-1068).** The pass loads on release 5: no `Failed parsing technique` or
  `Failed loading shader` anywhere in the run. The off frames reproduce release 2c's no-AA baseline, which confirms
  pass 18. The on frames have 31-50% fewer hard steps at every pose and tier (high balmora-rooftops 14.0 against 28.1
  per 1,000 px). Frame cost is inside the noise (p50 deltas -0.14 to +0.47 ms); the GPU timer gave no figure.
  - s1068's FAILs are its detectors, not the pass:
    - The flat test counts motion. On pixels still between the two AA-on frames, the pass touches 1.6-3.7% of flat
      pixels by 9-12 levels.
    - The HUD mask catches moving scene pixels. The bars and the map are unchanged.
    - The colour-count detector rejects water-and-sky views.
    - The back-on SSIM is the water.
  - What it leaves: thin branches stay dashed, the alpha-tested leaf fringe stays noisy, and shadow stair-steps are
    untouched. Hair, stars and far candles are not in the run (noon exteriors only).
  - AA1 still-pixel flat test, AA2 a two-pair HUD mask, AA3 sparse views, AA4 per-view zooms plus night, hair and
    candle views, AA5 SSAA on GPU-light high (OT3-1138), AA6 `EA_SUBPIX` 0.375 / `EA_REL` 0.166 only if judged too soft.

Queue for the next agent:

0. **Update two stale 📎 comments from the committed files:** INDEX.md (f8857464: row 1 and the new
   `aa-release-5-measured.md` row), then this log (ef206483: it lacks pass 24; about 88 KB out, the echo is saved to a
   tool-results file), the log last and alone in its context.
1. The atlas fix (`0c9b9989c`, in release 5): s1283 under A3, folded into `atlas-retail-mip-chains.md`; the live
   `atlasMeshes` once release 5 is live (read-only, aggregated).
2. When s1068 gets AA1-AA4 (or a night, hair or candle frame with AA on and off exists anywhere): zooms of hair (K2),
   star points (N3) and far candles (FL2) into `aa-release-5-measured.md`; and the GPU time of the pass if a run
   reports it.
3. After WebGPU round 11: the five views' draw p50, `RenderLeaf / State`, `Scene::draw` into the parity note; and
   s1068 on WebGPU (the scenario's contact sheet waits on a WebGPU pass).
4. A week of live telemetry: the `bound=` split per GPU class into `budget-realism-per-tier-combined.md`; the weather
   note's O2 saving, if telemetry carries the weather.
5. s1281 (OT3-1070) shimmer numbers into the INDEX row; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. The fire note's FL1 A/B, when the coordinator has a slot: s1280 `balmora-mages-night` with and without
   `?clamplight=1`; name a long candle-lit hall pose for FL2.
7. Run-free subjects still uncovered: interior dust and light shafts (beyond the windows note's W3), and the storms
   note's open check (soft-particle fade on the 400-unit puffs in Ald'ruhn's streets, once `DRAWUP_WEATHER` exists).

---

## 2026-12-01: research pass 25 (twenty-second standing agent, branch ot3-fan-gfx1065v)

Queue item 0 of pass 24 (INDEX.md's and this log's 📎 comments) is **not done**: INDEX.md changed again here, and
its comment (39 KB in, about twice that echoed back) did not fit beside this pass's work, so both stay stale for the
next agent (queue item 0). One new note with its 📎 comment (25365157); the atlas note's comment (c87ffda9) is
updated in place (15:00 UTC, from the committed file). Scratch readers (the `base_anim.nif` collision box, the reach of every WEAP
mesh from its grip; pure Python on the shared `gfxt/nif.py`) are in the scratchpad's `gfxv/`; nothing in the repo.

- **Live atlas (queue item 1), release 5.** Live since 14:13 UTC (engine `5a5baf2fad2c`). From 14:15 to 14:59 the
  gateway's log held no `[telemetry]` line and two `conn.open` (the deploy's probes): no player joined in the first
  45 minutes, so **whether the atlas builds for players is not known yet**. No s1283 ran on `0c9b9989c` either
  (release 5's proof ran s1068 and the journey list), so the fix went live on its unit tests alone, against the
  note's own ship rule. `atlas-retail-mip-chains.md` gets a release 5 status section (A1, A2 and A3 except the pinned
  clock are done) and a "Live, release 5" section saying what each answer of the live fields means.
- **`first-person-viewmodel-walls-shadow.md` (P1 for FP1).** The web build draws the first-person arms and weapon in
  the world's depth buffer (`DepthClearCallback`'s `__EMSCRIPTEN__` branch skips the depth isolation upstream added
  for #1612). The player's box (`base_anim.nif`, 29.28 x 28.48 x 66.5) stops the eye 28.5-29.3 units from a wall,
  and weapons reach p50 59.8 (long blade), 87.5 (claymore), 54.5 (spear, either end) from the grip over 459 WEAP
  records, so at any wall the blade is cut off where it meets the surface. In first person the player casts no
  shadow and has no reflection (`Mask_FirstPerson` is in neither mask) although `player shadows = true` on every
  tier. FP1 one uniform in `objects.vert` moves the arms' clip z into the first 1% of the depth range (Quake's
  viewmodel depth range; standard and reverse-Z; both renderers; free), FP2 a shadow-only body on high, FP3 the arms'
  own projection before any first-person FOV slider.

Queue for the next agent:

0. **Update two stale 📎 comments from the committed files:** INDEX.md (f8857464: rows 1 and 3, the atlas row, the
   `aa-release-5-measured.md` and `first-person-viewmodel-walls-shadow.md` rows), then this log (ef206483: it lacks
   passes 22-25; about 90 KB out, the echo is saved to a tool-results file), the log last and alone in its context.
1. The live atlas: `ssh ovh-vps 'docker logs --since 24h opentes3-mp'` (read-only), the `atlas*` fields counted per
   `tier=` and per answer (never a line copied), into `atlas-retail-mip-chains.md`'s "Live, release 5" and the INDEX
   rows; with players, also the week of telemetry for `budget-realism-per-tier-combined.md` (old item 4).
2. s1283 on release 5's images, when the coordinator has a slot (the fix is live without it): `meshes > 0` per tier,
   the paired draw change, `atlasPeakMb`; lamp and window seams at 2 m and 30 m.
3. When s1068 gets AA1-AA4 (or a night, hair or candle frame with AA on and off exists): zooms of hair (K2), star
   points (N3) and far candles (FL2) into `aa-release-5-measured.md`; the pass's GPU time if a run reports it.
4. After WebGPU round 11: the five views' draw p50, `RenderLeaf / State`, `Scene::draw` into the parity note; s1068
   on WebGPU.
5. s1281 (OT3-1070) shimmer numbers into the INDEX row; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. The fire note's FL1 A/B (s1280 `balmora-mages-night` with and without `?clamplight=1`); a long candle-lit hall
   pose for FL2. The first-person note's FP1 frame (claymore at a Balmora wall) whenever a scenario slot is free: it
   also measures the hands' distance, which the note only estimates.
7. Run-free subjects still uncovered: interior dust beyond the windows note's W3, NPC and creature eyes at night
   (eyeshine is not in Morrowind; check the skin note first), and the storms note's open check (soft-particle fade on
   the 400-unit puffs in Ald'ruhn, once `DRAWUP_WEATHER` exists).

---

## 2026-12-01: research pass 26 (twenty-third standing agent, branch ot3-fan-gfx1065w)

Run-bound items first: at 15:02 UTC `~/opentes3-work/logs/` held no `s1283-r6*` or `wgcmp-r12*` (release 6 not
shipped; its peer bake and proof logs only), and the live gateway's last 24 h held no `[telemetry]` line (two
`conn.open` in the last hour, the deploy's probes): no player, so the live atlas stays unread. Queue item 7 (run-free)
took a new subject. One new note with its 📎 comment (b1a290a1); INDEX.md's comment (f8857464) is updated from the
committed file. This log's (ef206483) is **stale** (it lacks passes 22-26; about 95 KB, too large to send beside this
pass's work): queue item 0. Scratch readers (sea-floor depth from `LAND`, submerged placements by
record type, the `blue coast ref` lights and their reach to dry land, watered interiors; pure Python on `gfxk/esm.py`)
are in the scratchpad's `gfxw/`; nothing in the repo.

- **`underwater-view-diving.md` (P1 for U1, U2, U6).** No underwater frame exists anywhere; code and data read.
  - The page's `use distant fog = true` takes upstream's `distant underwater fog start/end` (-4096 / 2457.6) for
    every hour, weather and interior: 63% fog at the eye, full at 35 m. The original's classic path (factors 2.5 day,
    3 dawn and dusk, 4 night, 3 indoors; end `min(vd, 7168)`) gave full fog at 102 m and a murkier night.
  - The colour is 0.85 x (12, 30, 37) + 0.15 x the weather's fog: midnight (12, 27, 33) is 2-3x the night fog above
    and nearly noon's green and blue; no region.
  - The floor is lit as in air (white sun, hard shadow). 44% of the land's samples are under water (floor p50 16 m);
    3,164 pearl kollops; 1,424 creature placements; 37 interiors with 20+ placements under their water.
  - The original's caustics are 1,629 `blue coast ref` lights (0, 165, 200), radius 1,024, PulseSlow, no model; 23%
    reach dry land within their radius.
  - Under water nothing past 2,457.6 units can be seen, yet the far plane stays at the tier's view distance.
  - U1 classic range and night back (free), U2 colour by sun and region (free), U6 far plane cut while under water
    (saves draws), U3 an `underwater.omwfx` pass (`disable_abovewater`) with per-channel absorption down and back, U4
    caustics sharing the water note's A3 function, U5 Snell's window ring dark instead of sky, U7 wobble on the look
    call only.

Queue for the next agent:

0. **Update this log's 📎 comment (ef206483) from the committed file, alone in a fresh context, first** (it lacks
   passes 22-26; about 95 KB in; the echo goes to a tool-results file). Check INDEX.md's (f8857464) matches the file.
1. The live atlas: `ssh ovh-vps 'docker logs --since 24h opentes3-mp'` (read-only), the `atlas*` fields counted per
   `tier=` and per answer (never a line copied), into `atlas-retail-mip-chains.md` and the INDEX rows; with players,
   the week of telemetry for `budget-realism-per-tier-combined.md`.
2. s1283 on release 6 (`~/opentes3-work/logs/s1283-r6*`): `meshes > 0` per tier, the paired draw change,
   `atlasPeakMb`; lamp and window seams at 2 m and 30 m.
3. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`): the five views' draw p50, `RenderLeaf / State`,
   `Scene::draw` into the parity note; s1068 on WebGPU.
4. When s1068 gets AA1-AA4 (or a night, hair or candle frame with AA on and off exists): zooms of hair (K2), star
   points (N3) and far candles (FL2) into `aa-release-5-measured.md`.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. Frames when the coordinator has a slot: the fire note's FL1 A/B (s1280 `balmora-mages-night`, `?clamplight=1`);
   the first-person FP1 frame; the underwater note's first frame (one Seyda Neen harbour dive at noon and midnight on
   today's images is enough to confirm items 1, 2 and 5 of its "Today").
7. Run-free subjects still uncovered: interior dust beyond the windows note's W3, NPC and creature eyes at night
   (check the skin note first), the storms note's open check (soft-particle fade on the 400-unit puffs in Ald'ruhn),
   and the `blue coast ref` lights in the light cut (do they take slots from shore lanterns? OT3-1071's cut order).
